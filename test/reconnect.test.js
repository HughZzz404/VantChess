import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FAIR_PLAY_VERSION, TERMS_VERSION } from '../src/server/auth.js';
import { JsonDatabase } from '../src/server/database.js';
import { GameService } from '../src/server/games.js';

function user(id, username) { return { id, username, usernameKey: username.toLowerCase(), passwordHash: 'test', rulesAcceptance: { termsVersion: TERMS_VERSION, fairPlayVersion: FAIR_PLAY_VERSION, acceptedAt: new Date(0).toISOString() }, avatarId: 'knight-gold', profileVisibility: 'public', rating: 1200, record: { wins: 0, losses: 0, draws: 0, games: 0 }, ratedGames: 0, openingExitEvents: [], matchmakingBlockedUntil: null, createdAt: new Date(0).toISOString() }; }

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-reconnect-test-')); const database = new JsonDatabase(join(directory, 'platform.json')); await database.open(); const white = user('white', 'White'); const black = user('black', 'Black'); await database.transact((state) => { state.users.white = white; state.users.black = black; }); let now = Date.parse('2026-08-29T00:00:00Z'); const events = []; const realtime = { sendToUser: (userId, event) => events.push({ userId, event }) }; const games = new GameService({ database, realtime, now: () => now }); return { directory, database, white, black, events, games, now: () => now, advance: (ms) => { now += ms; } };
}

test('formal disconnects have a 60-second grace period, then adjudication or automatic loss', async (context) => {
  const f = await fixture(); context.after(() => rm(f.directory, { recursive: true, force: true }));
  await f.games.createFromMatch({ id: 'disconnect-game', timeControl: '5+0', whiteUserId: f.white.id, blackUserId: f.black.id, createdAt: new Date(f.now()).toISOString() }); const game = f.games.games.get('disconnect-game'); game.phase = 'standard-play'; game.opening.firstMoves = { white: true, black: true }; game.opening.formalStartedAt = new Date(f.now()).toISOString(); game.clock.activeColor = 'white'; game.clock.turnStartedAt = new Date(f.now()).toISOString(); await f.games.persist(game);
  await f.games.handleUserOffline(f.black.id); let view = f.games.view(game.id, f.white).game; assert.ok(view.disconnect); assert.equal(view.disconnect.isYou, false); f.advance(59_999); await f.games.tick(); assert.equal(f.games.view(game.id, f.white).game.disconnect.adjudicationDeadline, null); await f.games.handleUserOnline(f.black.id); assert.equal(f.games.view(game.id, f.white).game.disconnect, null);
  await f.games.handleUserOffline(f.black.id); f.advance(60_000); await f.games.tick(); view = f.games.view(game.id, f.white).game; assert.ok(view.disconnect.adjudicationDeadline); assert.ok(f.events.some(({ event }) => event.type === 'game.disconnection-adjudication-available'));
  const adjudicated = await f.games.adjudicateDisconnection({ user: f.white }, { type: 'game.disconnection.adjudicate', gameId: game.id, decision: 'draw' }); assert.equal(adjudicated, true); view = f.games.view(game.id, f.white).game; assert.equal(view.phase, 'finished'); assert.deepEqual({ winner: view.result.winner, reason: view.result.reason }, { winner: null, reason: 'disconnection-draw' }); assert.equal(f.database.getState().histories.white.length, 1);

  await f.games.createFromMatch({ id: 'auto-disconnect', timeControl: '5+0', whiteUserId: f.white.id, blackUserId: f.black.id, createdAt: new Date(f.now()).toISOString() }); const auto = f.games.games.get('auto-disconnect'); auto.phase = 'standard-play'; auto.opening.firstMoves = { white: true, black: true }; auto.opening.formalStartedAt = new Date(f.now()).toISOString(); auto.clock.activeColor = 'white'; auto.clock.turnStartedAt = new Date(f.now()).toISOString(); await f.games.persist(auto); await f.games.handleUserOffline(f.black.id); f.advance(60_000); await f.games.tick(); assert.equal(f.games.view(auto.id, f.white).game.disconnect.adjudicationDeadline !== null, true); f.advance(30_001); await f.games.tick(); assert.equal(f.games.view(auto.id, f.white).game.result.reason, 'disconnection-timeout');
});

test('system interruption ends a game without Elo or ordinary history impact', async (context) => {
  const f = await fixture(); context.after(() => rm(f.directory, { recursive: true, force: true }));
  await f.games.createFromMatch({ id: 'system-game', timeControl: '3+2', whiteUserId: f.white.id, blackUserId: f.black.id, createdAt: new Date(f.now()).toISOString() }); const game = f.games.games.get('system-game'); game.phase = 'standard-play'; game.opening.firstMoves = { white: true, black: true }; game.opening.formalStartedAt = new Date(f.now()).toISOString(); game.clock.activeColor = 'white'; game.clock.turnStartedAt = new Date(f.now()).toISOString(); await f.games.persist(game);
  assert.equal(await f.games.interruptSystem(game.id), true); const view = f.games.view(game.id, f.white).game; assert.deepEqual({ phase: view.phase, winner: view.result.winner, reason: view.result.reason }, { phase: 'finished', winner: null, reason: 'system-interruption' }); assert.equal(f.database.getState().histories.white?.length ?? 0, 0); assert.equal(f.database.getState().users.white.rating, 1200); assert.equal(f.database.getState().users.black.rating, 1200);
});