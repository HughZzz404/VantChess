import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JsonDatabase } from '../src/server/database.js';
import { GameService } from '../src/server/games.js';
import { MatchmakingService } from '../src/server/matchmaking.js';

function user(id, username) {
  return { id, username, usernameKey: username.toLowerCase(), passwordHash: 'test', rulesAcceptance: { termsVersion: 'test', fairPlayVersion: 'test', acceptedAt: new Date(0).toISOString() }, avatarId: 'knight-gold', profileVisibility: 'public', rating: 1200, record: { wins: 0, losses: 0, draws: 0, games: 0 }, openingExitEvents: [], matchmakingBlockedUntil: null, createdAt: new Date(0).toISOString() };
}

test('opening preparation gives White and Black independent first-move windows and starts formal play only after both moves', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-opening-test-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const database = new JsonDatabase(join(directory, 'platform.json'));
  await database.open();
  const white = user('white', 'White'); const black = user('black', 'Black');
  await database.transact((state) => { state.users[white.id] = white; state.users[black.id] = black; });
  let now = Date.parse('2026-08-29T00:00:00.000Z');
  const events = [];
  const games = new GameService({ database, realtime: { sendToUser: (userId, event) => events.push({ userId, event }) }, now: () => now });
  const room = { id: 'opening-formal', timeControl: '3+2', whiteUserId: white.id, blackUserId: black.id, createdAt: new Date(now).toISOString() };
  await games.createFromMatch(room);
  let viewed = games.view(room.id, white).game;
  assert.equal(viewed.phase, 'opening-preparation');
  assert.equal(viewed.opening.youHaveMoved, false);
  assert.equal(viewed.opening.deadlineAt, '2026-08-29T00:00:20.000Z');

  await games.handleRealtimeEvent({ user: white }, { type: 'game.move', gameId: room.id, from: 'e2', to: 'e4', version: 0 });
  viewed = games.view(room.id, black).game;
  assert.equal(viewed.phase, 'opening-preparation');
  assert.equal(viewed.opening.youHaveMoved, false);
  assert.equal(viewed.opening.opponentHasMoved, true);
  assert.equal(viewed.opening.deadlineAt, '2026-08-29T00:00:20.000Z');
  const forbiddenCancel = await games.cancelOpening(room.id, white);
  assert.equal(forbiddenCancel.ok, false);
  assert.equal(forbiddenCancel.error, 'opening_move_already_made');
  now += 19_999;
  assert.equal(await games.expireOpeningPreparations(), 0);
  assert.ok(games.view(room.id, black));

  await games.handleRealtimeEvent({ user: black }, { type: 'game.move', gameId: room.id, from: 'e7', to: 'e5', version: 1 });
  viewed = games.view(room.id, white).game;
  assert.equal(viewed.phase, 'standard-play');
  assert.ok(viewed.opening.formalStartedAt);
  assert.equal(viewed.opening.deadlineAt, null);

  const timeoutRoom = { ...room, id: 'opening-timeout', createdAt: new Date(now).toISOString() };
  await games.createFromMatch(timeoutRoom);
  await games.handleRealtimeEvent({ user: white }, { type: 'game.move', gameId: timeoutRoom.id, from: 'e2', to: 'e4', version: 0 });
  now += 20_000;
  assert.equal(await games.expireOpeningPreparations(), 1);
  assert.equal(games.view(timeoutRoom.id, black), null);
  assert.equal(database.getState().users.black.openingExitEvents.length, 1);
  assert.equal(events.find(({ event }) => event.type === 'game.opening-cancelled' && event.gameId === timeoutRoom.id)?.event.reason, 'first_move_timeout');
});

test('three opening exits in ten minutes warn and restrict matchmaking for twenty minutes', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-opening-governance-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const database = new JsonDatabase(join(directory, 'platform.json'));
  await database.open();
  const white = user('white', 'White'); const black = user('black', 'Black');
  await database.transact((state) => { state.users[white.id] = white; state.users[black.id] = black; });
  let now = Date.parse('2026-08-29T00:00:00.000Z');
  const events = [];
  const games = new GameService({ database, realtime: { sendToUser: (userId, event) => events.push({ userId, event }) }, now: () => now });
  for (let count = 0; count < 3; count += 1) {
    const room = { id: `opening-exit-${count}`, timeControl: '3+2', whiteUserId: white.id, blackUserId: black.id, createdAt: new Date(now).toISOString() };
    await games.createFromMatch(room);
    const result = await games.cancelOpening(room.id, white);
    assert.equal(result.ok, true);
    now += 60_000;
  }
  const restriction = games.matchmakingRestriction(white.id);
  assert.ok(restriction?.blockedUntil);
  assert.equal(new Date(restriction.blockedUntil).getTime(), Date.parse('2026-08-29T00:22:00.000Z'));
  assert.equal(events.filter(({ userId, event }) => userId === white.id && event.type === 'opening.warning').length, 1);
  const matchmaking = new MatchmakingService({ database, games, realtime: { isUserConnected: () => true, sendToUser: () => {} } });
  const blockedJoin = await matchmaking.join(white, '3+2');
  assert.equal(blockedJoin.ok, false);
  assert.equal(blockedJoin.error, 'opening_exit_cooldown');
});