import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MatchmakingService } from '../src/server/matchmaking.js';

function player(id, username, rating) { return { id, username, usernameKey: username.toLowerCase(), rating, record: { wins: 0, losses: 0, draws: 0, games: 0 }, avatarId: 'knight-gold', profileVisibility: 'public' }; }

test('rating-aware matchmaking expands from 100 to a maximum of 500 without crossing time controls', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-rating-match-test-')); context.after(() => rm(directory, { recursive: true, force: true }));
  const database = { state: { users: {} }, getState() { return this.state; }, appendEvent: async () => {} };
  const connected = new Set(); const events = []; const realtime = { isUserConnected: (userId) => connected.has(userId), sendToUser: (userId, event) => events.push({ userId, event }) };
  let now = Date.parse('2026-08-29T00:00:00Z'); const activeGames = new Map();
  const games = { matchmakingRestriction: () => null, activeFormalGameForUser: (userId) => activeGames.get(userId) ?? null, hasActiveFormalGame: (userId) => activeGames.has(userId), onOpeningCancelled: () => () => {}, createFromMatch: async (room) => ({ ...room, gameId: room.id }), publish: () => {} };
  const matchmaking = new MatchmakingService({ database, realtime, games, now: () => now });
  const early = player('early', 'Early', 1200); const wide = player('wide', 'Wide', 1350); const otherControl = player('other', 'Other', 1350); const lonely = player('lonely', 'Lonely', 2200);
  database.state.users = { early, wide, other: otherControl, lonely }; connected.add('early'); connected.add('wide'); connected.add('other'); connected.add('lonely');
  const first = await matchmaking.join(early, '3+2'); assert.equal(first.status.ratingRange, 100);
  const tooFar = await matchmaking.join(wide, '3+2'); assert.equal(tooFar.status.state, 'queued');
  now += 9_999; await matchmaking.tick(); assert.equal(matchmaking.status(early).ratingRange, 100);
  now += 1; assert.equal(await matchmaking.tick(), 1); assert.equal(matchmaking.status(early).state, 'matched');
  const isolated = await matchmaking.join(otherControl, '5+0'); assert.equal(isolated.status.state, 'queued'); assert.equal(isolated.status.ratingRange, 100);
  const lonelyQueue = await matchmaking.join(lonely, '3+2'); assert.equal(lonelyQueue.status.ratingRange, 100); now += 100_000; assert.equal(matchmaking.status(lonely).ratingRange, 500);
  assert.equal(matchmaking.status(wide).state, 'matched');
});
test('an account with an active formal game cannot enter a second matchmaking queue from another device', async () => {
  const database = { state: { users: {} }, getState() { return this.state; }, appendEvent: async () => {} };
  const user = player('single', 'Single', 1200); database.state.users.single = user;
  const realtime = { isUserConnected: () => true, sendToUser: () => {} };
  const existing = { id: 'existing-game', timeControl: '3+2' };
  const games = { matchmakingRestriction: () => null, activeFormalGameForUser: () => existing, hasActiveFormalGame: () => true, onOpeningCancelled: () => () => {} };
  const matchmaking = new MatchmakingService({ database, realtime, games });
  const status = matchmaking.status(user); assert.deepEqual(status, { state: 'in-game', gameId: 'existing-game', timeControl: '3+2' });
  const secondQueue = await matchmaking.join(user, '5+0'); assert.equal(secondQueue.ok, false); assert.equal(secondQueue.error, 'formal_game_in_progress'); assert.equal(secondQueue.gameId, 'existing-game');
});