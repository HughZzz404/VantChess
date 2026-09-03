import { randomInt, randomUUID } from 'node:crypto';
import { opponentCard } from './profiles.js';

export const TIME_CONTROLS = { '3+2': { label: '3 + 2', initialSeconds: 180, incrementSeconds: 2 }, '5+0': { label: '5 + 0', initialSeconds: 300, incrementSeconds: 0 }, '10+0': { label: '10 + 0', initialSeconds: 600, incrementSeconds: 0 } };
const initialRatingRange = 100; const rangeExpansionIntervalMs = 10_000; const rangeExpansionStep = 50; const maximumRatingRange = 500;
function allowedRange(joinedAt, now) { return Math.min(maximumRatingRange, initialRatingRange + Math.floor(Math.max(0, now - joinedAt) / rangeExpansionIntervalMs) * rangeExpansionStep); }
/** @param {import('./database.js').User} user @param {string} timeControl @param {number} joinedAt @param {number} now */
function queueView(user, timeControl, joinedAt, now) { return { state: 'queued', timeControl, timeControlLabel: TIME_CONTROLS[timeControl].label, ratingRange: allowedRange(joinedAt, now), waitSeconds: Math.floor(Math.max(0, now - joinedAt) / 1_000) }; }

export class MatchmakingService {
  /** @param {{ database: import('./database.js').JsonDatabase, realtime: import('./realtime.js').RealtimeHub, games: import('./games.js').GameService, now?: () => number }} dependencies */
  constructor({ database, realtime, games, now = () => Date.now() }) { this.database = database; this.realtime = realtime; this.games = games; this.now = now; this.queues = new Map(); this.readyRooms = new Map(); this.roomsByUser = new Map(); this.games.onOpeningCancelled((game) => this.releaseCancelledGame(game.id)); }
  /** @param {import('./database.js').User} user */
  status(user) { const active = this.games.activeFormalGameForUser(user.id); if (active) return { state: 'in-game', gameId: active.id, timeControl: active.timeControl }; const roomId = this.roomsByUser.get(user.id); if (roomId) return this.roomView(this.readyRooms.get(roomId), user); const entry = this.queues.get(user.id); return entry ? queueView(user, entry.timeControl, entry.joinedAt, this.now()) : { state: 'idle' }; }
  /** @param {import('./database.js').User} user @param {unknown} rawTimeControl */
  async join(user, rawTimeControl) {
    const restriction = this.games.matchmakingRestriction(user.id); if (restriction) return { ok: false, error: 'opening_exit_cooldown', ...restriction };
    const active = this.games.activeFormalGameForUser(user.id); if (active) return { ok: false, error: 'formal_game_in_progress', gameId: active.id };
    if (typeof rawTimeControl !== 'string' || !TIME_CONTROLS[rawTimeControl]) return { ok: false, error: 'invalid_time_control' };
    const existingRoom = this.roomsByUser.get(user.id); if (existingRoom) return { ok: true, status: this.roomView(this.readyRooms.get(existingRoom), user) };
    const existing = this.queues.get(user.id); let shouldNotifyQueued = false; if (!existing) { const joinedAt = this.now(); this.queues.set(user.id, { userId: user.id, timeControl: rawTimeControl, queuedAt: new Date(joinedAt).toISOString(), joinedAt }); shouldNotifyQueued = true; await this.database.appendEvent({ type: 'matchmaking.queued', userId: user.id, timeControl: rawTimeControl, rating: user.rating, ratingRange: allowedRange(joinedAt, this.now()), at: new Date(joinedAt).toISOString() }); }
    else if (existing.timeControl !== rawTimeControl) { this.queues.delete(user.id); const joinedAt = this.now(); this.queues.set(user.id, { userId: user.id, timeControl: rawTimeControl, queuedAt: new Date(joinedAt).toISOString(), joinedAt }); shouldNotifyQueued = true; }
    await this.tick();
    const status = this.status(user); if (status.state === 'queued' && shouldNotifyQueued) this.realtime.sendToUser(user.id, { type: 'matchmaking.queued', ...status }); return { ok: true, status };
  }
  async tick() {
    let matched = 0;
    for (const [userId, entry] of [...this.queues]) {
      if (!this.queues.has(userId)) continue;
      const user = this.database.getState().users[userId]; if (!user || !this.realtime.isUserConnected(userId) || this.games.hasActiveFormalGame(userId)) { this.queues.delete(userId); continue; }
      const candidate = [...this.queues.values()].filter((other) => other.userId !== userId && other.timeControl === entry.timeControl && this.realtime.isUserConnected(other.userId) && !this.games.hasActiveFormalGame(other.userId)).map((other) => ({ entry: other, user: this.database.getState().users[other.userId] })).filter((other) => other.user && Math.abs(user.rating - other.user.rating) <= Math.min(allowedRange(entry.joinedAt, this.now()), allowedRange(other.entry.joinedAt, this.now()))).sort((left, right) => Math.abs(user.rating - right.user.rating) - Math.abs(user.rating - left.user.rating) || left.entry.queuedAt.localeCompare(right.entry.queuedAt))[0];
      if (!candidate) continue;
      await this.pair(user, entry, candidate.user, candidate.entry); matched += 1;
    }
    return matched;
  }
  /** @param {import('./database.js').User} user @param {{ userId: string }} userEntry @param {import('./database.js').User} opponent @param {{ userId: string }} opponentEntry */
  async pair(user, userEntry, opponent, opponentEntry) {
    this.queues.delete(userEntry.userId); this.queues.delete(opponentEntry.userId); const whiteIsUser = randomInt(2) === 0; const room = { id: randomUUID(), gameId: '', timeControl: userEntry.timeControl, whiteUserId: whiteIsUser ? user.id : opponent.id, blackUserId: whiteIsUser ? opponent.id : user.id, createdAt: new Date().toISOString() }; const game = await this.games.createFromMatch(room); room.gameId = game.id; this.readyRooms.set(room.id, room); this.roomsByUser.set(user.id, room.id); this.roomsByUser.set(opponent.id, room.id); this.realtime.sendToUser(user.id, { type: 'match.ready', ...this.roomView(room, user) }); this.realtime.sendToUser(opponent.id, { type: 'match.ready', ...this.roomView(room, opponent) }); this.games.publish(game); await this.database.appendEvent({ type: 'matchmaking.matched', roomId: room.id, gameId: game.id, timeControl: room.timeControl, whiteUserId: room.whiteUserId, blackUserId: room.blackUserId, ratingDifference: Math.abs(user.rating - opponent.rating), at: room.createdAt });
  }
  /** @param {import('./database.js').User} user */
  async cancel(user) { if (this.games.activeFormalGameForUser(user.id)) return { ok: false, error: 'formal_game_in_progress' }; if (this.roomsByUser.has(user.id)) return { ok: false, error: 'match_already_created' }; if (!this.queues.delete(user.id)) return { ok: true, status: { state: 'idle' } }; this.realtime.sendToUser(user.id, { type: 'matchmaking.cancelled', state: 'idle' }); await this.database.appendEvent({ type: 'matchmaking.cancelled', userId: user.id, at: new Date().toISOString() }); return { ok: true, status: { state: 'idle' } }; }
  /** @param {string} gameId */ releaseCancelledGame(gameId) { const room = this.readyRooms.get(gameId); if (!room) return; this.readyRooms.delete(gameId); this.roomsByUser.delete(room.whiteUserId); this.roomsByUser.delete(room.blackUserId); }
  /** @param {string} userId */ async handleUserOffline(userId) { if (this.queues.delete(userId)) await this.database.appendEvent({ type: 'matchmaking.expired_connection', userId, at: new Date().toISOString() }); }
  /** @param {{ id: string, gameId: string, timeControl: string, whiteUserId: string, blackUserId: string, createdAt: string } | undefined} room @param {import('./database.js').User} viewer */
  roomView(room, viewer) { if (!room) return { state: 'idle' }; const color = room.whiteUserId === viewer.id ? 'white' : 'black'; const opponentId = color === 'white' ? room.blackUserId : room.whiteUserId; const opponent = this.database.getState().users[opponentId]; if (!opponent) throw new Error('Ready room opponent is unavailable.'); return { state: 'matched', readyRoom: { id: room.id, gameId: room.gameId, timeControl: room.timeControl, timeControlLabel: TIME_CONTROLS[room.timeControl].label, phase: 'waiting-for-opening', firstTurn: 'white', yourColor: color, opponent: opponentCard(opponent), createdAt: room.createdAt } }; }
}