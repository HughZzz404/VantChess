import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FAIR_PLAY_VERSION, TERMS_VERSION } from '../src/server/auth.js';
import { JsonDatabase } from '../src/server/database.js';
import { GameService } from '../src/server/games.js';

function user(id, username) { return { id, username, usernameKey: username.toLowerCase(), passwordHash: 'test', rulesAcceptance: { termsVersion: TERMS_VERSION, fairPlayVersion: FAIR_PLAY_VERSION, acceptedAt: new Date(0).toISOString() }, avatarId: 'knight-gold', profileVisibility: 'public', rating: 1200, record: { wins: 0, losses: 0, draws: 0, games: 0 }, openingExitEvents: [], matchmakingBlockedUntil: null, createdAt: new Date(0).toISOString() }; }

test('formal clocks start after both opening moves, apply 3+2 increment, and finish on server timeout', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-clock-test-')); context.after(() => rm(directory, { recursive: true, force: true }));
  const database = new JsonDatabase(join(directory, 'platform.json')); await database.open();
  const white = user('white', 'White'); const black = user('black', 'Black'); await database.transact((state) => { state.users.white = white; state.users.black = black; });
  let now = Date.parse('2026-08-29T00:00:00.000Z'); const events = [];
  const realtime = { sendToUser: (userId, event) => events.push({ userId, event }) };
  const games = new GameService({ database, realtime, now: () => now });
  await games.createFromMatch({ id: 'clock-game', timeControl: '3+2', whiteUserId: white.id, blackUserId: black.id, createdAt: new Date(now).toISOString() });
  await games.handleRealtimeEvent({ user: white }, { type: 'game.move', gameId: 'clock-game', from: 'e2', to: 'e4', version: 0 });
  now += 19_500;
  await games.handleRealtimeEvent({ user: black }, { type: 'game.move', gameId: 'clock-game', from: 'e7', to: 'e5', version: 1 });
  let view = games.view('clock-game', white).game;
  assert.equal(view.phase, 'standard-play'); assert.equal(view.clock.whiteMs, 180_000); assert.equal(view.clock.blackMs, 180_000); assert.equal(view.clock.activeColor, 'white');
  now += 5_000;
  await games.handleRealtimeEvent({ user: white }, { type: 'game.move', gameId: 'clock-game', from: 'g1', to: 'f3', version: 2 });
  view = games.view('clock-game', white).game;
  assert.equal(view.clock.whiteMs, 177_000); assert.equal(view.clock.activeColor, 'black');
  now += 180_001;
  await games.tick();
  view = games.view('clock-game', white).game;
  assert.equal(view.phase, 'finished'); assert.equal(view.result.winner, 'white'); assert.equal(view.result.reason, 'timeout'); assert.equal(view.result.ratingChanges.white.delta, 20); assert.equal(view.clock.activeColor, null);
  assert.ok(events.some(({ event }) => event.type === 'game.timeout' && event.loser === 'black'));
});
test('resignation and draw offer acceptance produce one server result', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-results-test-')); context.after(async () => { await rm(directory, { recursive: true, force: true }); });
  const database = new JsonDatabase(join(directory, 'platform.json')); await database.open();
  const white = user('white', 'White'); const black = user('black', 'Black'); await database.transact((state) => { state.users.white = white; state.users.black = black; });
  const events = []; const realtime = { sendToUser: (userId, event) => events.push({ userId, event }) }; let now = Date.parse('2026-08-29T00:00:00Z');
  const games = new GameService({ database, realtime, now: () => now });
  await games.createFromMatch({ id: 'result-game', timeControl: '5+0', whiteUserId: white.id, blackUserId: black.id, createdAt: new Date(now).toISOString() });
  await games.handleRealtimeEvent({ user: white }, { type: 'game.move', gameId: 'result-game', from: 'e2', to: 'e4', version: 0 });
  await games.handleRealtimeEvent({ user: black }, { type: 'game.move', gameId: 'result-game', from: 'e7', to: 'e5', version: 1 });
  await games.handleRealtimeEvent({ user: white }, { type: 'draw.offer', gameId: 'result-game' });
  await games.handleRealtimeEvent({ user: white }, { type: 'draw.offer', gameId: 'result-game' });
  assert.equal(events.at(-1).event.type, 'game.rejected'); assert.equal(events.at(-1).event.code, 'draw_offer_pending');
  await games.handleRealtimeEvent({ user: black }, { type: 'draw.accept', gameId: 'result-game' });
  assert.equal(games.view('result-game', white).game.phase, 'finished'); assert.equal(games.view('result-game', white).game.result.winner, null); assert.equal(games.view('result-game', white).game.result.reason, 'draw_agreement'); assert.ok(games.view('result-game', white).game.result.ratingChanges);
  assert.equal(database.getState().histories.white.length, 1); assert.equal(database.getState().histories.black.length, 1); assert.equal(database.getState().histories.white[0].result, 'draw'); assert.equal(database.getState().histories.white[0].opponentUsername, 'Black'); assert.match(database.getState().histories.white[0].pgn, /Result "1\/2-1\/2"/);
  await games.handleRealtimeEvent({ user: white }, { type: 'game.resign', gameId: 'result-game' });
  assert.equal(events.at(-1).event.code, 'game_finished');

});

test('a finished resignation freezes the authoritative active clock', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-finished-clock-test-')); context.after(async () => { await rm(directory, { recursive: true, force: true }); });
  const database = new JsonDatabase(join(directory, 'platform.json')); await database.open();
  const white = user('white', 'White'); const black = user('black', 'Black'); await database.transact((state) => { state.users.white = white; state.users.black = black; });
  let now = Date.parse('2026-08-29T00:00:00.000Z'); const realtime = { sendToUser: () => {} }; const games = new GameService({ database, realtime, now: () => now });
  await games.createFromMatch({ id: 'freeze-game', timeControl: '5+0', whiteUserId: white.id, blackUserId: black.id, createdAt: new Date(now).toISOString() });
  const game = games.games.get('freeze-game'); game.phase = 'standard-play'; game.opening.firstMoves = { white: true, black: true }; game.opening.formalStartedAt = new Date(now).toISOString(); game.clock.activeColor = 'white'; game.clock.turnStartedAt = new Date(now).toISOString();
  now += 4_000; await games.handleRealtimeEvent({ user: white }, { type: 'game.resign', gameId: 'freeze-game' });
  const finished = games.view('freeze-game', white).game; assert.equal(finished.phase, 'finished'); assert.equal(finished.clock.activeColor, null); assert.equal(finished.clock.whiteMs, 296_000);
  now += 60_000; const later = games.view('freeze-game', white).game; assert.equal(later.clock.whiteMs, 296_000);
});
