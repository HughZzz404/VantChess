import { applyMoveIntent, createInitialChessState, legalTargets, publicBoard, terminalStatus } from './chess.js';
import { opponentCard } from './profiles.js';
import { TIME_CONTROLS } from './matchmaking.js';
import { applyRatingResult, ratingStatus } from './ratings.js';

const openingWindowMs = 20_000;
const openingExitWindowMs = 10 * 60 * 1_000;
const openingCooldownMs = 20 * 60 * 1_000;
const disconnectGraceMs = 60 * 1_000;
const disconnectAdjudicationMs = 30 * 1_000;

function resultToken(result) { if (!result) return '*'; if (result.winner === 'white') return '1-0'; if (result.winner === 'black') return '0-1'; return '1/2-1/2'; }
function resultLabel(result, viewerColor) { if (!result) return null; if (!result.winner) return '和棋'; return result.winner === viewerColor ? '你获胜' : '你负'; }

export class GameService {
  /** @param {{ database: import('./database.js').JsonDatabase, realtime: import('./realtime.js').RealtimeHub, now?: () => number }} dependencies */
  constructor({ database, realtime, now = () => Date.now() }) {
    this.database = database; this.realtime = realtime; this.now = now;
    /** @type {Map<string, import('./database.js').PersistedGame>} */ this.games = new Map(Object.entries(database.getState().games));
    /** @type {Set<(game: import('./database.js').PersistedGame, reason: string) => void | Promise<void>>} */ this.openingCancellationListeners = new Set();
  }
  /** @param {(game: import('./database.js').PersistedGame, reason: string) => void | Promise<void>} listener */ onOpeningCancelled(listener) { this.openingCancellationListeners.add(listener); return () => this.openingCancellationListeners.delete(listener); }
  nowIso() { return new Date(this.now()).toISOString(); }
  /** @param {string} userId */
  activeFormalGameForUser(userId) { return [...this.games.values()].find((game) => game.phase === 'standard-play' && (game.whiteUserId === userId || game.blackUserId === userId)) ?? null; }
  /** @param {string} userId */
  hasActiveFormalGame(userId) { return Boolean(this.activeFormalGameForUser(userId)); }
  /** @param {string} userId */
  async handleUserOnline(userId) {
    for (const game of this.games.values()) {
      if (!game.disconnect || game.disconnect.userId !== userId) continue;
      game.disconnect = null;
      await this.persist(game);
      await this.database.appendEvent({ type: 'game.reconnected', gameId: game.id, userId, at: this.nowIso() });
      this.publish(game);
      this.realtime.sendToUser(userId, { type: 'game.reconnected', gameId: game.id });
    }
  }

  /** @param {string} userId */
  async handleUserOffline(userId) {
    for (const game of this.games.values()) {
      if (game.phase === 'finished' || (game.whiteUserId !== userId && game.blackUserId !== userId)) continue;
      if (game.disconnect?.userId === userId) continue;
      game.disconnect = { userId, disconnectedAt: this.nowIso(), graceDeadline: new Date(this.now() + disconnectGraceMs).toISOString(), adjudicationDeadline: null };
      await this.persist(game);
      await this.database.appendEvent({ type: 'game.disconnected', gameId: game.id, userId, graceDeadline: game.disconnect.graceDeadline, at: this.nowIso() });
      this.publish(game);
      const opponentId = game.whiteUserId === userId ? game.blackUserId : game.whiteUserId;
      this.realtime.sendToUser(opponentId, { type: 'game.opponent-disconnected', gameId: game.id, graceDeadline: game.disconnect.graceDeadline });
    }
  }
  /** @param {string} userId */ matchmakingRestriction(userId) { const blockedUntil = this.database.getState().users[userId]?.matchmakingBlockedUntil; return blockedUntil && Date.parse(blockedUntil) > this.now() ? { blockedUntil } : null; }
  /** @param {{ id: string, timeControl: string, whiteUserId: string, blackUserId: string, createdAt: string }} room */
  async createFromMatch(room) {
    const control = TIME_CONTROLS[room.timeControl]; const game = { id: room.id, readyRoomId: room.id, whiteUserId: room.whiteUserId, blackUserId: room.blackUserId, timeControl: room.timeControl, chess: createInitialChessState(), createdAt: room.createdAt, phase: 'opening-preparation', opening: { firstMoves: { white: false, black: false }, deadlines: { white: new Date(this.now() + openingWindowMs).toISOString(), black: null }, formalStartedAt: null }, clock: { whiteMs: control.initialSeconds * 1_000, blackMs: control.initialSeconds * 1_000, activeColor: null, turnStartedAt: null }, result: null, drawOffer: null };
    this.games.set(game.id, game); await this.persist(game); await this.database.appendEvent({ type: 'game.opening_preparation_started', gameId: game.id, whiteUserId: game.whiteUserId, blackUserId: game.blackUserId, deadlineAt: game.opening.deadlines.white, at: this.nowIso() }); return game;
  }
  /** @param {import('./database.js').PersistedGame} game */ persist(game) { return this.database.transact((state) => { state.games[game.id] = game; }); }
  /** @param {import('./database.js').PersistedGame} game */ currentClock(game) { const clock = { ...game.clock }; if (clock.activeColor && clock.turnStartedAt) { const elapsed = Math.max(0, this.now() - Date.parse(clock.turnStartedAt)); const key = clock.activeColor === 'white' ? 'whiteMs' : 'blackMs'; clock[key] = Math.max(0, clock[key] - elapsed); } return clock; }
  /** @param {import('./database.js').PersistedGame} game */ clockView(game) { const clock = this.currentClock(game); return { whiteMs: clock.whiteMs, blackMs: clock.blackMs, activeColor: clock.activeColor, serverNow: new Date(this.now()).toISOString() }; }
  /** @param {import('./database.js').PersistedGame} game */
  async expireClock(game) { if (game.phase !== 'standard-play' || !game.clock.activeColor) return false; const clock = this.currentClock(game); const loser = game.clock.activeColor; const remaining = clock[loser === 'white' ? 'whiteMs' : 'blackMs']; if (remaining > 0) return false; game.clock = { ...clock, activeColor: null, turnStartedAt: null }; return this.finishGame(game, { winner: loser === 'white' ? 'black' : 'white', reason: 'timeout' }); }
  async tick() { await this.expireOpeningPreparations(); for (const game of this.games.values()) { await this.expireDisconnections(game); const expired = await this.expireClock(game); if (!expired && game.phase === 'standard-play') this.publishClock(game); } }

  /** @param {import('./database.js').PersistedGame} game */
  async expireDisconnections(game) {
    if (!game.disconnect || game.phase === 'finished') return false;
    const now = this.now();
    if (!game.disconnect.adjudicationDeadline && Date.parse(game.disconnect.graceDeadline) <= now) {
      game.disconnect.adjudicationDeadline = new Date(now + disconnectAdjudicationMs).toISOString();
      await this.persist(game);
      const opponentId = game.disconnect.userId === game.whiteUserId ? game.blackUserId : game.whiteUserId;
      this.realtime.sendToUser(opponentId, { type: 'game.disconnection-adjudication-available', gameId: game.id, adjudicationDeadline: game.disconnect.adjudicationDeadline });
      return false;
    }
    if (game.disconnect.adjudicationDeadline && Date.parse(game.disconnect.adjudicationDeadline) <= now) {
      const disconnected = game.disconnect.userId; const winner = disconnected === game.whiteUserId ? 'black' : 'white';
      if (game.phase === 'opening-preparation') { await this.cancelPreparedGame(game, disconnected, 'disconnection-timeout'); return true; }
      await this.finishGame(game, { winner, reason: 'disconnection-timeout' }); return true;
    }
    return false;
  }
  /** @param {string} gameId @param {import('./database.js').User} viewer */
  view(gameId, viewer) { const persisted = this.database.getState().games[gameId]; if (!this.games.has(gameId) && persisted) this.games.set(gameId, persisted); const game = this.games.get(gameId); if (!game || (game.whiteUserId !== viewer.id && game.blackUserId !== viewer.id)) return null; return this.gameView(game, viewer); }
  /** @param {import('./database.js').PersistedGame} game @param {import('./database.js').User} viewer */
  gameView(game, viewer) { const yourColor = game.whiteUserId === viewer.id ? 'white' : 'black'; const opponentId = yourColor === 'white' ? game.blackUserId : game.whiteUserId; const opponent = this.database.getState().users[opponentId]; const deadlineAt = game.phase === 'opening-preparation' && !game.opening.firstMoves[yourColor] ? game.opening.deadlines[yourColor] : null; return { game: { id: game.id, timeControl: game.timeControl, phase: game.phase, result: game.result, resultLabel: resultLabel(game.result, yourColor), disconnect: game.disconnect ? { graceDeadline: game.disconnect.graceDeadline, adjudicationDeadline: game.disconnect.adjudicationDeadline, isYou: game.disconnect.userId === viewer.id } : null, yourColor, opponent: opponent ? opponentCard(opponent) : null, rating: ratingStatus(viewer), ratingChange: game.result?.ratingChanges?.[yourColor] ?? null, drawOffer: game.drawOffer ? { from: game.drawOffer.fromUserId === viewer.id ? 'you' : 'opponent' } : null, opening: { youHaveMoved: game.opening.firstMoves[yourColor], opponentHasMoved: game.opening.firstMoves[yourColor === 'white' ? 'black' : 'white'], deadlineAt, formalStartedAt: game.opening.formalStartedAt }, clock: this.clockView(game), ...publicBoard(game.chess), pgn: this.pgn(game), createdAt: game.createdAt } }; }
  /** @param {import('./database.js').PersistedGame} game */
  pgn(game) { const white = this.database.getState().users[game.whiteUserId]?.username ?? 'White'; const black = this.database.getState().users[game.blackUserId]?.username ?? 'Black'; const moves = []; for (let i = 0; i < game.chess.history.length; i += 2) moves.push(`${Math.floor(i / 2) + 1}. ${game.chess.history[i]?.san ?? ''}${game.chess.history[i + 1] ? ` ${game.chess.history[i + 1].san}` : ''}`); return `[Event "XCHESS Rated Game"]\n[White "${white}"]\n[Black "${black}"]\n[TimeControl "${game.timeControl}"]\n[Result "${resultToken(game.result)}"]\n\n${moves.join(' ')} ${resultToken(game.result)}`; }

  /** @param {{ user: import('./database.js').User }} identity @param {Record<string, unknown>} event */
  async handleRealtimeEvent(identity, event) {
    await this.tick();
    if (event.type === 'game.disconnection.adjudicate') return this.adjudicateDisconnection(identity, event);
    if (event.type === 'game.legalMoves') { const game = this.games.get(event.gameId); if (!game || (game.whiteUserId !== identity.user.id && game.blackUserId !== identity.user.id) || game.phase === 'finished') return true; const targets = typeof event.from === 'string' ? legalTargets(game.chess, event.from).map((target) => target.to) : []; this.realtime.sendToUser(identity.user.id, { type: 'game.legal-moves', gameId: game.id, from: event.from ?? null, targets }); return true; }
    if (event.type === 'game.resign') { const game = this.games.get(event.gameId); if (!game || (game.whiteUserId !== identity.user.id && game.blackUserId !== identity.user.id)) { this.reject(identity.user.id, event.gameId, 'game_access_denied'); return true; } if (game.phase === 'finished') { this.reject(identity.user.id, game.id, 'game_finished'); return true; } if (game.phase !== 'standard-play') { this.reject(identity.user.id, game.id, 'game_not_formal'); return true; } const loser = game.whiteUserId === identity.user.id ? 'white' : 'black'; await this.finishGame(game, { winner: loser === 'white' ? 'black' : 'white', reason: 'resignation' }); return true; }
    if (event.type === 'draw.offer' || event.type === 'draw.accept' || event.type === 'draw.claim') return this.handleDrawEvent(identity, event);
    if (event.type !== 'game.move') return false;
    const game = this.games.get(event.gameId); if (!game || (game.whiteUserId !== identity.user.id && game.blackUserId !== identity.user.id)) { this.reject(identity.user.id, event.gameId, 'game_access_denied'); return true; }
    if (game.phase === 'finished') { this.reject(identity.user.id, game.id, 'game_finished'); return true; }
    if (game.disconnect) { this.reject(identity.user.id, game.id, game.disconnect.userId === identity.user.id ? 'disconnected' : 'opponent_disconnected'); return true; }
    const expectedColor = game.whiteUserId === identity.user.id ? 'white' : 'black'; if (game.chess.turn !== (expectedColor === 'white' ? 'w' : 'b')) { this.reject(identity.user.id, game.id, 'not_your_turn'); return true; }
    if (typeof event.version !== 'number' || event.version !== game.chess.version) { this.reject(identity.user.id, game.id, 'stale_game_state'); return true; }
    if (game.phase === 'standard-play' && await this.expireClock(game)) { this.reject(identity.user.id, game.id, 'clock_expired'); return true; }
    const applied = applyMoveIntent(game.chess, event); if (!applied.ok) { this.reject(identity.user.id, game.id, applied.error); return true; }
    game.chess = applied.state;
    if (game.phase === 'opening-preparation') { game.opening.firstMoves[expectedColor] = true; if (expectedColor === 'white') game.opening.deadlines.black = new Date(this.now() + openingWindowMs).toISOString(); else { game.phase = 'standard-play'; game.opening.formalStartedAt = this.nowIso(); game.clock.activeColor = 'white'; game.clock.turnStartedAt = this.nowIso(); await this.database.appendEvent({ type: 'game.formal_started', gameId: game.id, at: game.opening.formalStartedAt }); } }
    else { const control = TIME_CONTROLS[game.timeControl]; const clock = this.currentClock(game); clock[expectedColor === 'white' ? 'whiteMs' : 'blackMs'] += control.incrementSeconds * 1_000; clock.activeColor = expectedColor === 'white' ? 'black' : 'white'; clock.turnStartedAt = this.nowIso(); game.clock = clock; }
    applied.state.history.at(-1).remainingMs = game.phase === 'opening-preparation' ? null : game.clock[expectedColor === 'white' ? 'whiteMs' : 'blackMs'];
    game.drawOffer = null;
    if (game.phase === 'standard-play') { const status = terminalStatus(game.chess); if (['checkmate', 'stalemate', 'insufficient-material', 'fivefold-repetition', 'seventy-five-move'].includes(status.kind)) { game.clock = { ...this.currentClock(game), activeColor: null, turnStartedAt: null }; await this.persist(game); await this.database.appendEvent({ type: 'game.move_accepted', gameId: game.id, byUserId: identity.user.id, san: applied.move.san, version: game.chess.version, phase: game.phase, clocks: this.clockView(game), at: this.nowIso() }); await this.finishGame(game, { winner: status.winner ?? null, reason: status.kind }); return true; } }
    await this.persist(game); await this.database.appendEvent({ type: 'game.move_accepted', gameId: game.id, byUserId: identity.user.id, san: applied.move.san, version: game.chess.version, phase: game.phase, clocks: this.clockView(game), at: this.nowIso() }); this.publish(game); return true;
  }

  /** @param {{ user: import('./database.js').User }} identity @param {Record<string, unknown>} event */
  async handleDrawEvent(identity, event) { const game = this.games.get(event.gameId); if (!game || (game.whiteUserId !== identity.user.id && game.blackUserId !== identity.user.id)) { this.reject(identity.user.id, event.gameId, 'game_access_denied'); return true; } if (game.phase === 'finished') { this.reject(identity.user.id, game.id, 'game_finished'); return true; } if (game.phase !== 'standard-play') { this.reject(identity.user.id, game.id, 'game_not_formal'); return true; }
    if (event.type === 'draw.offer') { if (game.drawOffer) { this.reject(identity.user.id, game.id, 'draw_offer_pending'); return true; } game.drawOffer = { fromUserId: identity.user.id, version: game.chess.version }; await this.persist(game); await this.database.appendEvent({ type: 'game.draw_offered', gameId: game.id, byUserId: identity.user.id, version: game.chess.version, at: this.nowIso() }); this.realtime.sendToUser(game.whiteUserId, { type: 'draw.offered', gameId: game.id, from: identity.user.id === game.whiteUserId ? 'white' : 'black' }); this.realtime.sendToUser(game.blackUserId, { type: 'draw.offered', gameId: game.id, from: identity.user.id === game.whiteUserId ? 'white' : 'black' }); return true; }
    if (event.type === 'draw.accept') { if (!game.drawOffer || game.drawOffer.fromUserId === identity.user.id) { this.reject(identity.user.id, game.id, 'draw_offer_missing'); return true; } await this.finishGame(game, { winner: null, reason: 'draw_agreement' }); return true; }
    const claim = terminalStatus(game.chess).claimable; if (!claim || (!claim.threefold && !claim.fiftyMove)) { this.reject(identity.user.id, game.id, 'draw_claim_not_available'); return true; } await this.finishGame(game, { winner: null, reason: claim.threefold ? 'threefold-repetition-claim' : 'fifty-move-claim' }); return true;
  }

  /** @param {{ user: import('./database.js').User }} identity @param {Record<string, unknown>} event */
  async adjudicateDisconnection(identity, event) {
    const game = this.games.get(event.gameId);
    if (!game || (game.whiteUserId !== identity.user.id && game.blackUserId !== identity.user.id)) { this.reject(identity.user.id, event.gameId, 'game_access_denied'); return true; }
    if (game.phase === 'finished') { this.reject(identity.user.id, game.id, 'game_finished'); return true; }
    if (!game.disconnect || game.disconnect.userId === identity.user.id) { this.reject(identity.user.id, game.id, 'disconnection_adjudication_unavailable'); return true; }
    if (Date.parse(game.disconnect.graceDeadline) > this.now()) { this.reject(identity.user.id, game.id, 'disconnection_grace_active'); return true; }
    if (event.decision !== 'loss' && event.decision !== 'draw') { this.reject(identity.user.id, game.id, 'invalid_disconnection_decision'); return true; }
    const winner = event.decision === 'loss' ? (identity.user.id === game.whiteUserId ? 'white' : 'black') : null;
    if (game.phase === 'opening-preparation') { await this.cancelPreparedGame(game, game.disconnect.userId, 'disconnection-adjudicated'); return true; }
    await this.finishGame(game, { winner, reason: event.decision === 'loss' ? 'disconnection-adjudication' : 'disconnection-draw' });
    return true;
  }
  /** @param {string} gameId @param {import('./database.js').User} user */
  async cancelOpening(gameId, user) { await this.expireOpeningPreparations(); const game = this.games.get(gameId); if (!game || (game.whiteUserId !== user.id && game.blackUserId !== user.id)) return { ok: false, error: 'game_not_found' }; if (game.phase !== 'opening-preparation') return { ok: false, error: 'opening_preparation_complete' }; const color = game.whiteUserId === user.id ? 'white' : 'black'; if (game.opening.firstMoves[color]) return { ok: false, error: 'opening_move_already_made' }; await this.cancelPreparedGame(game, user.id, 'player_cancelled'); return { ok: true }; }
  async expireOpeningPreparations() { const now = this.now(); const expired = [...this.games.values()].filter((game) => { if (game.phase !== 'opening-preparation') return false; const waitingColor = !game.opening.firstMoves.white ? 'white' : (!game.opening.firstMoves.black ? 'black' : null); const deadline = waitingColor ? game.opening.deadlines[waitingColor] : null; return Boolean(deadline && Date.parse(deadline) <= now); }); for (const game of expired) { const timedOutUserId = !game.opening.firstMoves.white ? game.whiteUserId : game.blackUserId; await this.cancelPreparedGame(game, timedOutUserId, 'first_move_timeout'); } return expired.length; }
  /** @param {import('./database.js').PersistedGame} game @param {string} offenderId @param {'player_cancelled' | 'first_move_timeout'} reason */
  async cancelPreparedGame(game, offenderId, reason) { const occurredAt = this.now(); const result = await this.database.transact((state) => { const user = state.users[offenderId]; let warning = null; if (user) { user.openingExitEvents = [...user.openingExitEvents.filter((timestamp) => timestamp >= occurredAt - openingExitWindowMs), occurredAt]; if (user.openingExitEvents.length >= 3) { user.matchmakingBlockedUntil = new Date(occurredAt + openingCooldownMs).toISOString(); warning = { count: user.openingExitEvents.length, blockedUntil: user.matchmakingBlockedUntil }; } } delete state.games[game.id]; return { warning }; }); this.games.delete(game.id); await this.database.appendEvent({ type: 'game.opening_cancelled', gameId: game.id, offenderId, reason, at: new Date(occurredAt).toISOString(), noRatingImpact: true, noHistoryImpact: true }); this.realtime.sendToUser(game.whiteUserId, { type: 'game.opening-cancelled', gameId: game.id, reason, offenderId }); this.realtime.sendToUser(game.blackUserId, { type: 'game.opening-cancelled', gameId: game.id, reason, offenderId }); if (result.warning) this.realtime.sendToUser(offenderId, { type: 'opening.warning', reason, ...result.warning }); for (const listener of this.openingCancellationListeners) await listener(game, reason); }
  /** @param {string} gameId */
  async interruptSystem(gameId) {
    const game = this.games.get(gameId); if (!game || game.phase === 'finished') return false;
    await this.finishGame(game, { winner: null, reason: 'system-interruption' });
    return true;
  }
  /** @param {import('./database.js').PersistedGame} game @param {{ winner: 'white' | 'black' | null, reason: string }} result */
  async finishGame(game, result) { if (game.phase === 'finished') return false; game.clock = { ...this.currentClock(game), activeColor: null, turnStartedAt: null }; game.phase = 'finished'; game.result = result; game.drawOffer = null; game.disconnect = null;
    const settled = await this.database.transact((state) => {
      if (result.reason === 'system-interruption') { state.games[game.id] = game; return { ratingChanges: null }; }
      const white = state.users[game.whiteUserId]; const black = state.users[game.blackUserId];
      if (!white || !black) return { ratingChanges: null };
      const whiteRating = white.rating; const blackRating = black.rating;
      const whiteScore = result.winner === 'white' ? 1 : result.winner === 'black' ? 0 : 0.5;
      const blackScore = 1 - whiteScore;
      const whiteChange = applyRatingResult(white, whiteScore, blackRating);
      const blackChange = applyRatingResult(black, blackScore, whiteRating);
      const ratingChanges = { white: { ...whiteChange, userId: white.id }, black: { ...blackChange, userId: black.id } };
      game.result = { ...result, ratingChanges };
      const playedAt = this.nowIso();
      const base = { gameId: game.id, timeControl: game.timeControl, reason: result.reason, resultToken: resultToken(result), moves: game.chess.history, pgn: this.pgn(game), playedAt };
      const whiteHistory = { id: game.id + ':white', userId: white.id, opponentUserId: black.id, opponentUsername: black.username, color: 'white', result: result.winner === 'white' ? 'win' : result.winner === 'black' ? 'loss' : 'draw', ratingBefore: whiteRating, ratingAfter: white.rating, ratingDelta: whiteChange.delta, kFactor: whiteChange.k, ...base };
      const blackHistory = { id: game.id + ':black', userId: black.id, opponentUserId: white.id, opponentUsername: white.username, color: 'black', result: result.winner === 'black' ? 'win' : result.winner === 'white' ? 'loss' : 'draw', ratingBefore: blackRating, ratingAfter: black.rating, ratingDelta: blackChange.delta, kFactor: blackChange.k, ...base };
      state.histories[white.id] = [...(state.histories[white.id] ?? []), whiteHistory]; state.histories[black.id] = [...(state.histories[black.id] ?? []), blackHistory]; state.games[game.id] = game;
      return { ratingChanges };
    });
    await this.database.appendEvent({ type: 'game.finished', gameId: game.id, result: game.result, at: this.nowIso(), ratingChanges: settled.ratingChanges }); this.publish(game); const finishedEvent = { type: 'game.finished', gameId: game.id, result: game.result }; this.realtime.sendToUser(game.whiteUserId, finishedEvent); this.realtime.sendToUser(game.blackUserId, finishedEvent); if (result.reason === 'timeout') { const loser = result.winner === 'white' ? 'black' : 'white'; const timeoutEvent = { type: 'game.timeout', gameId: game.id, loser, winner: result.winner }; this.realtime.sendToUser(game.whiteUserId, timeoutEvent); this.realtime.sendToUser(game.blackUserId, timeoutEvent); } return true; }
  /** @param {import('./database.js').PersistedGame} game */ publishClock(game) { const white = this.database.getState().users[game.whiteUserId]; const black = this.database.getState().users[game.blackUserId]; const clock = this.clockView(game); if (white) this.realtime.sendToUser(white.id, { type: 'game.clock', gameId: game.id, clock }); if (black) this.realtime.sendToUser(black.id, { type: 'game.clock', gameId: game.id, clock }); }
  /** @param {import('./database.js').PersistedGame} game */ publish(game) { const white = this.database.getState().users[game.whiteUserId]; const black = this.database.getState().users[game.blackUserId]; if (white) this.realtime.sendToUser(white.id, { type: 'game.state', ...this.gameView(game, white) }); if (black) this.realtime.sendToUser(black.id, { type: 'game.state', ...this.gameView(game, black) }); }
  /** @param {string} userId @param {unknown} gameId @param {string} code */ reject(userId, gameId, code) { this.realtime.sendToUser(userId, { type: 'game.rejected', gameId: typeof gameId === 'string' ? gameId : null, code }); }
}