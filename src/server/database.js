/**
 * @typedef {{ id: string, userId: string, createdAt: string, lastSeenAt: string }} Session
 * @typedef {{ termsVersion: string, fairPlayVersion: string, acceptedAt: string }} RulesAcceptance
 * @typedef {{ id: string, username: string, usernameKey: string, passwordHash: string, rulesAcceptance: RulesAcceptance, avatarId: string, profileVisibility: 'public' | 'private', rating: number, record: { wins: number, losses: number, draws: number, games: number }, ratedGames: number, openingExitEvents: number[], matchmakingBlockedUntil: string | null, createdAt: string }} User
 * @typedef {{ codeHash: string, createdAt: string, usedAt: string | null, usedByUserId: string | null }} Invitation
 * @typedef {{ whiteMs: number, blackMs: number, activeColor: 'white' | 'black' | null, turnStartedAt: string | null }} PersistedClock
 * @typedef {{ id: string, userId: string, opponentUserId: string, opponentUsername: string, color: 'white' | 'black', result: 'win' | 'loss' | 'draw', resultToken: string, reason: string, timeControl: string, moves: Array<Record<string, unknown>>, ratingBefore: number, ratingAfter: number, ratingDelta: number, kFactor: number, playedAt: string, pgn: string }} HistoryRecord
 * @typedef {{ id: string, readyRoomId: string, whiteUserId: string, blackUserId: string, timeControl: string, chess: object, createdAt: string, phase: 'opening-preparation' | 'standard-play' | 'finished', opening: { firstMoves: { white: boolean, black: boolean }, deadlines: { white: string | null, black: string | null }, formalStartedAt: string | null }, clock: PersistedClock, result: { winner: 'white' | 'black' | null, reason: string } | null, drawOffer: { fromUserId: string, version: number } | null, disconnect: { userId: string, disconnectedAt: string, graceDeadline: string, adjudicationDeadline: string | null } | null }} PersistedGame
 * @typedef {{ version: 10, sessions: Record<string, Session>, users: Record<string, User>, usernameIndex: Record<string, string>, invitations: Record<string, Invitation>, games: Record<string, PersistedGame>, histories: Record<string, Array<HistoryRecord>>, events: Array<Record<string, unknown>> }} PlatformState
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** @returns {PlatformState} */
function emptyState() { return { version: 10, sessions: {}, users: {}, usernameIndex: {}, invitations: {}, games: {}, histories: {}, events: [] }; }
/** @param {Record<string, unknown>} user */
function withUserDefaults(user) { return { ...user, avatarId: typeof user.avatarId === 'string' ? user.avatarId : 'knight-gold', profileVisibility: user.profileVisibility === 'private' ? 'private' : 'public', rating: typeof user.rating === 'number' ? user.rating : 1200, record: typeof user.record === 'object' && user.record ? user.record : { wins: 0, losses: 0, draws: 0, games: 0 }, ratedGames: typeof user.ratedGames === 'number' ? user.ratedGames : (typeof user.record?.games === 'number' ? user.record.games : 0), openingExitEvents: Array.isArray(user.openingExitEvents) ? user.openingExitEvents.filter((value) => typeof value === 'number') : [], matchmakingBlockedUntil: typeof user.matchmakingBlockedUntil === 'string' ? user.matchmakingBlockedUntil : null }; }
/** @param {Record<string, unknown>} game */
function withGameDefaults(game) {
  const createdAt = typeof game.createdAt === 'string' ? game.createdAt : new Date(0).toISOString();
  const phase = game.phase === 'opening-preparation' || game.phase === 'finished' ? game.phase : 'standard-play';
  return { ...game, phase, opening: game.opening && typeof game.opening === 'object' ? game.opening : { firstMoves: { white: true, black: true }, deadlines: { white: null, black: null }, formalStartedAt: createdAt }, clock: game.clock && typeof game.clock === 'object' ? game.clock : { whiteMs: 0, blackMs: 0, activeColor: phase === 'standard-play' ? 'white' : null, turnStartedAt: phase === 'standard-play' ? createdAt : null }, result: game.result && typeof game.result === 'object' ? game.result : null, disconnect: game.disconnect && typeof game.disconnect === 'object' ? game.disconnect : null, drawOffer: game.drawOffer && typeof game.drawOffer === 'object' ? game.drawOffer : null };
}
/** @param {unknown} persisted @returns {PlatformState} */
function migrate(persisted) {
  if (!persisted || typeof persisted !== 'object') throw new Error('Invalid platform database format.');
  if (persisted.version === 10 && typeof persisted.sessions === 'object' && typeof persisted.users === 'object' && typeof persisted.usernameIndex === 'object' && typeof persisted.invitations === 'object' && typeof persisted.games === 'object' && Array.isArray(persisted.events)) return /** @type {PlatformState} */ (persisted);
  if ((persisted.version === 9 || persisted.version === 8 || persisted.version === 7 || persisted.version === 6 || persisted.version === 5 || persisted.version === 4 || persisted.version === 3 || persisted.version === 2 || persisted.version === 1) && typeof persisted.sessions === 'object' && Array.isArray(persisted.events)) {
    const base = persisted.version === 1 ? { ...emptyState(), sessions: persisted.sessions, events: persisted.events } : persisted;
    const users = Object.fromEntries(Object.entries(base.users ?? {}).map(([id, user]) => [id, withUserDefaults(/** @type {Record<string, unknown>} */ (user))]));
    const games = Object.fromEntries(Object.entries(base.games ?? {}).map(([id, game]) => [id, withGameDefaults(/** @type {Record<string, unknown>} */ (game))]));
    return { ...emptyState(), ...base, version: 10, users, games, histories: base.histories ?? {} };
  }
  throw new Error('Unsupported platform database format.');
}

export class JsonDatabase {
  /** @param {string} filePath */
  constructor(filePath) { this.filePath = filePath; /** @type {PlatformState | null} */ this.state = null; this.writeChain = Promise.resolve(); }
  async open() { await mkdir(dirname(this.filePath), { recursive: true }); try { this.state = migrate(JSON.parse(await readFile(this.filePath, 'utf8'))); await this.flush(); } catch (error) { if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') throw error; this.state = emptyState(); await this.flush(); } }
  /** @returns {PlatformState} */
  getState() { if (!this.state) throw new Error('Database must be opened before use.'); return this.state; }
  /** @template T @param {(state: PlatformState) => T | Promise<T>} mutate @returns {Promise<T>} */
  async transact(mutate) { /** @type {T | undefined} */ let result; this.writeChain = this.writeChain.then(async () => { result = await mutate(this.getState()); const temporaryFile = `${this.filePath}.tmp`; await writeFile(temporaryFile, `${JSON.stringify(this.getState(), null, 2)}\n`, 'utf8'); await rename(temporaryFile, this.filePath); }); await this.writeChain; return /** @type {T} */ (result); }
  /** @param {Session} session */ saveSession(session) { return this.transact((state) => { state.sessions[session.id] = session; }); }
  /** @param {string} sessionId */ getSession(sessionId) { return this.getState().sessions[sessionId] ?? null; }
  /** @param {string} sessionId */ removeSession(sessionId) { return this.transact((state) => { delete state.sessions[sessionId]; }); }
  /** @param {Record<string, unknown>} event */ appendEvent(event) { return this.transact((state) => { state.events.push(event); if (state.events.length > 500) state.events.splice(0, state.events.length - 500); }); }
  async flush() { return this.transact(() => undefined); }
}