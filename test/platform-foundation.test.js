import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlatform } from '../src/server/app.js';
import { FAIR_PLAY_VERSION, TERMS_VERSION } from '../src/server/auth.js';

/** @param {string} url @param {RequestInit} [options] */
async function api(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  return { response, body: text ? JSON.parse(text) : null };
}

class RealtimeTestClient {
  /** @param {import('node:net').Socket} socket @param {Buffer} head */
  constructor(socket, head) {
    this.socket = socket;
    this.buffer = head;
    /** @type {Array<Record<string, unknown>>} */
    this.events = [];
    /** @type {Array<(event: Record<string, unknown>) => void>} */
    this.waiters = [];
    socket.on('data', (chunk) => { this.buffer = Buffer.concat([this.buffer, chunk]); this.consume(); });
    socket.on('error', () => {});
    if (head.length) this.consume();
  }

  consume() {
    while (this.buffer.length >= 2) {
      const lengthMarker = this.buffer[1] & 0x7f;
      if ((this.buffer[1] & 0x80) !== 0x00 || lengthMarker === 127) return;
      const headerLength = lengthMarker === 126 ? 4 : 2;
      if (this.buffer.length < headerLength) return;
      const payloadLength = lengthMarker === 126 ? this.buffer.readUInt16BE(2) : lengthMarker;
      if (this.buffer.length < payloadLength + headerLength) return;
      const opcode = this.buffer[0] & 0x0f;
      const payload = this.buffer.subarray(headerLength, payloadLength + headerLength);
      this.buffer = this.buffer.subarray(payloadLength + headerLength);
      if (opcode === 0x1) {
        const event = JSON.parse(payload.toString('utf8'));
        const waiter = this.waiters.shift();
        if (waiter) waiter(event); else this.events.push(event);
      }
    }
  }

  /** @param {Record<string, unknown>} event */
  send(event) {
    const payload = Buffer.from(JSON.stringify(event));
    assert.ok(payload.length < 126, 'test websocket payload must use short frame encoding');
    const mask = randomBytes(4);
    const frame = Buffer.alloc(payload.length + 6);
    frame[0] = 0x81;
    frame[1] = 0x80 | payload.length;
    mask.copy(frame, 2);
    for (let index = 0; index < payload.length; index += 1) frame[index + 6] = payload[index] ^ mask[index % 4];
    this.socket.write(frame);
  }

  nextEvent() {
    const queued = this.events.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolveEvent) => this.waiters.push(resolveEvent));
  }

  async nextEventType(type) {
    while (true) {
      const event = await this.nextEvent();
      if (event.type === type) return event;
    }
  }

  close() { this.socket.end(Buffer.from([0x88, 0x80, 0, 0, 0, 0])); }
}

/** @param {string} baseUrl @param {string} cookie */
function connectRealtime(baseUrl, cookie) {
  const url = new URL('/realtime', baseUrl);
  return new Promise((resolveConnection, rejectConnection) => {
    const upgrade = request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      headers: {
        Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'), Cookie: cookie,
      },
    });
    upgrade.once('upgrade', (_response, socket, head) => resolveConnection(new RealtimeTestClient(socket, head)));
    upgrade.once('response', (response) => rejectConnection(new Error(`Websocket upgrade rejected with HTTP ${response.statusCode}`)));
    upgrade.once('error', rejectConnection);
    upgrade.end();
  });
}

async function startIsolatedPlatform() {
  const directory = await mkdtemp(join(tmpdir(), 'chess-platform-test-'));
  const platform = await createPlatform({
    dataFile: join(directory, 'platform.json'), publicDirectory: join(process.cwd(), 'public'),
    invitationCodes: ['ALICE-INVITE', 'BOB-INVITE', 'RESERVED-INVITE'],
  });
  const url = await platform.listen(0);
  return { directory, platform, url };
}

/** @param {string} baseUrl @param {{ invitationCode: string, username: string, password?: string, acceptTerms?: boolean, acceptFairPlay?: boolean }} details */
function register(baseUrl, details) {
  return api(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    body: JSON.stringify({ password: 'correct-horse-battery-staple', acceptTerms: true, acceptFairPlay: true, ...details }),
  });
}

test('Art Deco entry page and health endpoint are reachable', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });
  const health = await api(`${fixture.url}/health`);
  assert.equal(health.response.status, 200);
  assert.equal(health.body.status, 'ok');
  const page = await fetch(fixture.url).then((response) => response.text());
  assert.match(page, /XCHESS · 無限進步/);
  assert.match(page, /注册、登录、个人主页、自动匹配与实时对局均使用独立页面/);
});

test('only a valid unused invitation plus both rules acceptances can create a unique registered account', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });

  const noAcceptance = await register(fixture.url, { invitationCode: 'ALICE-INVITE', username: 'Alice_01', acceptTerms: false });
  assert.equal(noAcceptance.response.status, 422);
  assert.equal(noAcceptance.body.error, 'rules_acceptance_required');
  const invalidInvitation = await register(fixture.url, { invitationCode: 'NOT-AN-INVITE', username: 'Alice_01' });
  assert.equal(invalidInvitation.response.status, 403);
  assert.equal(invalidInvitation.body.error, 'invalid_invitation');

  const created = await register(fixture.url, { invitationCode: 'ALICE-INVITE', username: 'Alice_01' });
  assert.equal(created.response.status, 201);
  assert.equal(created.body.user.username, 'Alice_01');
  assert.ok(created.body.user.rulesAcceptedAt);
  assert.equal(created.body.user.passwordHash, undefined);
  const cookie = created.response.headers.get('set-cookie');
  assert.ok(cookie);

  const duplicate = await register(fixture.url, { invitationCode: 'BOB-INVITE', username: 'alice_01' });
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.body.error, 'username_taken');
  const session = await api(`${fixture.url}/api/session`, { headers: { Cookie: cookie } });
  assert.equal(session.response.status, 200);
  assert.equal(session.body.user.username, 'Alice_01');

  const persisted = JSON.parse(await readFile(join(fixture.directory, 'platform.json'), 'utf8'));
  assert.equal(Object.keys(persisted.users).length, 1);
  assert.equal(Object.values(persisted.invitations).filter((invite) => invite.usedByUserId).length, 1);
  assert.doesNotMatch(JSON.stringify(persisted), /correct-horse-battery-staple/);
});

test('registered users retain sessions across refresh, can log in on another device, and can log out', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });
  const created = await register(fixture.url, { invitationCode: 'ALICE-INVITE', username: 'Alice_01' });
  const firstCookie = created.response.headers.get('set-cookie');
  assert.ok(firstCookie);

  const refreshed = await api(`${fixture.url}/api/session`, { headers: { Cookie: firstCookie } });
  assert.equal(refreshed.response.status, 200);
  assert.equal(refreshed.body.user.username, 'Alice_01');
  const rejected = await api(`${fixture.url}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'Alice_01', password: 'incorrect-password' }) });
  assert.equal(rejected.response.status, 401);
  assert.equal(rejected.body.error, 'invalid_credentials');
  const unknown = await api(`${fixture.url}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'Nobody', password: 'incorrect-password' }) });
  assert.equal(unknown.response.status, 401);
  assert.equal(unknown.body.error, 'invalid_credentials');

  const secondDevice = await api(`${fixture.url}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'alice_01', password: 'correct-horse-battery-staple' }) });
  assert.equal(secondDevice.response.status, 200);
  assert.equal(secondDevice.body.user.id, created.body.user.id);
  const secondCookie = secondDevice.response.headers.get('set-cookie');
  assert.ok(secondCookie);
  assert.notEqual(secondCookie, firstCookie);

  const logout = await api(`${fixture.url}/api/auth/logout`, { method: 'POST', headers: { Cookie: firstCookie }, body: '{}' });
  assert.equal(logout.response.status, 204);
  assert.match(logout.response.headers.get('set-cookie') ?? '', /Max-Age=0/);
  const loggedOut = await api(`${fixture.url}/api/session`, { headers: { Cookie: firstCookie } });
  assert.equal(loggedOut.response.status, 401);
  const stillLoggedInElsewhere = await api(`${fixture.url}/api/session`, { headers: { Cookie: secondCookie } });
  assert.equal(stillLoggedInElsewhere.response.status, 200);
});

test('only connected registered users can queue, cancel, receive a shared ready room, and avoid stale or duplicate assignments', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });
  const anonymousMatchmaking = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', body: '{}' });
  assert.equal(anonymousMatchmaking.response.status, 401);
  await assert.rejects(connectRealtime(fixture.url, ''), /HTTP 401/);

  const alice = await register(fixture.url, { invitationCode: 'ALICE-INVITE', username: 'Alice_01' });
  const bob = await register(fixture.url, { invitationCode: 'BOB-INVITE', username: 'Bob_02' });
  const aliceCookie = alice.response.headers.get('set-cookie');
  const bobCookie = bob.response.headers.get('set-cookie');
  assert.ok(aliceCookie);
  assert.ok(bobCookie);
  const disconnectedQueue = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  assert.equal(disconnectedQueue.response.status, 409);
  assert.equal(disconnectedQueue.body.error, 'realtime_connection_required');

  const firstRealtime = await connectRealtime(fixture.url, aliceCookie);
  let secondRealtime = await connectRealtime(fixture.url, bobCookie);
  context.after(() => { firstRealtime.close(); secondRealtime.close(); });
  await firstRealtime.nextEvent();
  await secondRealtime.nextEvent();
  const invalidTimeControl = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '1+0' }) });
  assert.equal(invalidTimeControl.response.status, 422);

  const aliceQueued = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  assert.equal(aliceQueued.body.matchmaking.state, 'queued'); assert.equal(aliceQueued.body.matchmaking.timeControl, '3+2'); assert.equal(aliceQueued.body.matchmaking.ratingRange, 100); assert.equal(aliceQueued.body.matchmaking.waitSeconds, 0);
  assert.equal((await firstRealtime.nextEvent()).type, 'matchmaking.queued');
  const duplicateQueue = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  assert.equal(duplicateQueue.body.matchmaking.state, 'queued'); assert.equal(duplicateQueue.body.matchmaking.timeControl, '3+2');
  const cancelled = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'DELETE', headers: { Cookie: aliceCookie }, body: '{}' });
  assert.deepEqual(cancelled.body.matchmaking, { state: 'idle' });
  assert.equal((await firstRealtime.nextEvent()).type, 'matchmaking.cancelled');

  const bobQueued = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: bobCookie }, body: JSON.stringify({ timeControl: '5+0' }) });
  assert.equal(bobQueued.body.matchmaking.state, 'queued'); assert.equal(bobQueued.body.matchmaking.ratingRange, 100);
  await secondRealtime.nextEvent();
  secondRealtime.close();
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 30));
  const staleStatus = await api(`${fixture.url}/api/matchmaking`, { headers: { Cookie: bobCookie } });
  assert.deepEqual(staleStatus.body.matchmaking, { state: 'idle' });
  const noStaleMatch = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '5+0' }) });
  assert.equal(noStaleMatch.body.matchmaking.state, 'queued');
  await firstRealtime.nextEvent();
  await api(`${fixture.url}/api/matchmaking/queue`, { method: 'DELETE', headers: { Cookie: aliceCookie }, body: '{}' });
  await firstRealtime.nextEvent();

  secondRealtime = await connectRealtime(fixture.url, bobCookie);
  await secondRealtime.nextEvent();
  const waiting = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  assert.equal(waiting.body.matchmaking.state, 'queued');
  await firstRealtime.nextEvent();
  const matched = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: bobCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  assert.equal(matched.body.matchmaking.state, 'matched');
  const aliceReady = await firstRealtime.nextEvent();
  const bobReady = await secondRealtime.nextEvent();
  assert.equal(aliceReady.type, 'match.ready');
  assert.equal(bobReady.type, 'match.ready');
  assert.equal(aliceReady.readyRoom.id, bobReady.readyRoom.id);
  assert.equal(aliceReady.readyRoom.timeControl, '3+2');
  assert.equal(aliceReady.readyRoom.firstTurn, 'white');
  assert.notEqual(aliceReady.readyRoom.yourColor, bobReady.readyRoom.yourColor);
  assert.equal(aliceReady.readyRoom.opponent.username, 'Bob_02');
  assert.equal(bobReady.readyRoom.opponent.username, 'Alice_01');
  assert.deepEqual(aliceReady.readyRoom.opponent.rating, { value: 1200, status: 'provisional', label: '临时等级分' });

  const repeatedJoin = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  assert.equal(repeatedJoin.body.matchmaking.readyRoom.id, aliceReady.readyRoom.id);
  const postMatchCancel = await api(`${fixture.url}/api/matchmaking/queue`, { method: 'DELETE', headers: { Cookie: aliceCookie }, body: '{}' });
  assert.equal(postMatchCancel.response.status, 409);
  assert.equal(postMatchCancel.body.error, 'match_already_created');
});
test('players can save a preset avatar and privacy setting while opponents retain only the minimum match card', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });
  const alice = await register(fixture.url, { invitationCode: 'ALICE-INVITE', username: 'Alice_01' });
  const bob = await register(fixture.url, { invitationCode: 'BOB-INVITE', username: 'Bob_02' });
  const aliceCookie = alice.response.headers.get('set-cookie');
  const bobCookie = bob.response.headers.get('set-cookie');
  assert.ok(aliceCookie);
  assert.ok(bobCookie);

  const initial = await api(`${fixture.url}/api/profile`, { headers: { Cookie: aliceCookie } });
  assert.equal(initial.response.status, 200);
  assert.equal(initial.body.profile.avatar.id, 'knight-gold');
  assert.equal(initial.body.profile.visibility, 'public');
  assert.deepEqual(initial.body.profile.rating, { value: 1200, status: 'provisional', label: '临时等级分' });
  assert.equal(initial.body.availableAvatars.length, 4);

  const invalidAvatar = await api(`${fixture.url}/api/profile`, { method: 'PUT', headers: { Cookie: aliceCookie }, body: JSON.stringify({ avatarId: 'upload://custom.png' }) });
  assert.equal(invalidAvatar.response.status, 422);
  assert.equal(invalidAvatar.body.error, 'invalid_avatar');
  const saved = await api(`${fixture.url}/api/profile`, { method: 'PUT', headers: { Cookie: aliceCookie }, body: JSON.stringify({ avatarId: 'rook-ivory', visibility: 'private' }) });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.profile.avatar.id, 'rook-ivory');
  assert.equal(saved.body.profile.visibility, 'private');

  const privateProfile = await api(`${fixture.url}/api/profiles/Alice_01`);
  assert.equal(privateProfile.response.status, 404);
  assert.equal(privateProfile.body.error, 'profile_not_found');
  const anonymousOpponent = await api(`${fixture.url}/api/opponents/Alice_01`);
  assert.equal(anonymousOpponent.response.status, 401);
  const opponent = await api(`${fixture.url}/api/opponents/Alice_01`, { headers: { Cookie: bobCookie } });
  assert.equal(opponent.response.status, 200);
  assert.deepEqual(opponent.body.player, {
    username: 'Alice_01', avatar: { id: 'rook-ivory', label: '象牙城堡', symbol: '♜' },
    rating: { value: 1200, status: 'provisional', label: '临时等级分' },
  });
  assert.equal(opponent.body.player.visibility, undefined);
  assert.equal(opponent.body.player.record, undefined);

  const relogin = await api(`${fixture.url}/api/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'Alice_01', password: 'correct-horse-battery-staple' }) });
  assert.equal(relogin.response.status, 200);
  const reloginCookie = relogin.response.headers.get('set-cookie');
  assert.ok(reloginCookie);
  const reloaded = await api(`${fixture.url}/api/profile`, { headers: { Cookie: reloginCookie } });
  assert.equal(reloaded.body.profile.visibility, 'private');
  assert.equal(reloaded.body.profile.avatar.id, 'rook-ivory');
  const publicized = await api(`${fixture.url}/api/profile`, { method: 'PUT', headers: { Cookie: reloginCookie }, body: JSON.stringify({ visibility: 'public' }) });
  assert.equal(publicized.response.status, 200);
  const publicProfile = await api(`${fixture.url}/api/profiles/alice_01`);
  assert.equal(publicProfile.response.status, 200);
  assert.equal(publicProfile.body.profile.username, 'Alice_01');
  assert.equal(publicProfile.body.profile.avatar.id, 'rook-ivory');
  assert.deepEqual(publicProfile.body.profile.record, { wins: 0, losses: 0, draws: 0, games: 0 });
  assert.equal(publicProfile.body.profile.visibility, undefined);
});

test('server-authoritative games synchronize legal moves and reject stale, wrong-turn, and non-player intents', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });
  const alice = await register(fixture.url, { invitationCode: 'ALICE-INVITE', username: 'Alice_01' });
  const bob = await register(fixture.url, { invitationCode: 'BOB-INVITE', username: 'Bob_02' });
  const charlie = await register(fixture.url, { invitationCode: 'RESERVED-INVITE', username: 'Charlie_03' });
  const aliceCookie = alice.response.headers.get('set-cookie'); const bobCookie = bob.response.headers.get('set-cookie'); const charlieCookie = charlie.response.headers.get('set-cookie');
  assert.ok(aliceCookie); assert.ok(bobCookie); assert.ok(charlieCookie);
  const aliceRealtime = await connectRealtime(fixture.url, aliceCookie); const bobRealtime = await connectRealtime(fixture.url, bobCookie); const charlieRealtime = await connectRealtime(fixture.url, charlieCookie);
  context.after(() => { aliceRealtime.close(); bobRealtime.close(); charlieRealtime.close(); });
  await aliceRealtime.nextEvent(); await bobRealtime.nextEvent(); await charlieRealtime.nextEvent();
  await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  await aliceRealtime.nextEvent();
  await api(`${fixture.url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: bobCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  const aliceReady = await aliceRealtime.nextEvent(); const bobReady = await bobRealtime.nextEvent();
  const aliceGameState = await aliceRealtime.nextEvent(); const bobGameState = await bobRealtime.nextEvent();
  assert.equal(aliceReady.type, 'match.ready'); assert.equal(bobReady.type, 'match.ready'); assert.equal(aliceGameState.type, 'game.state'); assert.equal(bobGameState.type, 'game.state');
  const gameId = aliceGameState.game.id; assert.equal(gameId, bobGameState.game.id); assert.deepEqual(aliceGameState.game.squares, bobGameState.game.squares);
  const white = aliceGameState.game.yourColor === 'white' ? { client: aliceRealtime, other: bobRealtime, state: aliceGameState } : { client: bobRealtime, other: aliceRealtime, state: bobGameState };
  const black = white.client === aliceRealtime ? { client: bobRealtime, state: bobGameState } : { client: aliceRealtime, state: aliceGameState };
  white.client.send({ type: 'game.legalMoves', gameId, from: 'e2' });
  const legalTargets = await white.client.nextEvent();
  assert.equal(legalTargets.type, 'game.legal-moves'); assert.deepEqual(legalTargets.targets, ['e3', 'e4']);
  white.client.send({ type: 'game.move', gameId, from: 'e2', to: 'e4', version: 0 });
  const whiteAfter = await white.client.nextEvent(); const blackAfter = await white.other.nextEvent();
  assert.equal(whiteAfter.type, 'game.state'); assert.equal(blackAfter.type, 'game.state'); assert.equal(whiteAfter.game.version, 1); assert.equal(whiteAfter.game.squares.e4, 'wp'); assert.equal(blackAfter.game.turn, 'black'); assert.deepEqual(whiteAfter.game.moves, ['e4']);

  white.client.send({ type: 'game.move', gameId, from: 'e2', to: 'e4', version: 0 });
  const wrongTurn = await white.client.nextEventType('game.rejected'); assert.equal(wrongTurn.type, 'game.rejected'); assert.equal(wrongTurn.code, 'not_your_turn');
  black.client.send({ type: 'game.move', gameId, from: 'e7', to: 'e5', version: 0 });
  const stale = await black.client.nextEventType('game.rejected'); assert.equal(stale.type, 'game.rejected'); assert.equal(stale.code, 'stale_game_state');
  charlieRealtime.send({ type: 'game.move', gameId, from: 'e7', to: 'e5', version: 1 });
  const denied = await charlieRealtime.nextEventType('game.rejected'); assert.equal(denied.type, 'game.rejected'); assert.equal(denied.code, 'game_access_denied');

  black.client.send({ type: 'game.move', gameId, from: 'e7', to: 'e5', version: 1 });
  const whiteFinal = await white.client.nextEvent(); const blackFinal = await black.client.nextEvent();
  assert.equal(whiteFinal.game.version, 2); assert.equal(whiteFinal.game.squares.e5, 'bp'); assert.deepEqual(blackFinal.game.moves, ['e4', 'e5']);
  white.client.send({ type: 'game.move', gameId, from: 'e4', to: 'e5', version: 2 });
  const illegal = await white.client.nextEventType('game.rejected'); assert.equal(illegal.type, 'game.rejected'); assert.equal(illegal.code, 'illegal_move');

  const loaded = await api(`${fixture.url}/api/games/${gameId}`, { headers: { Cookie: aliceCookie } });
  assert.equal(loaded.response.status, 200); assert.equal(loaded.body.game.version, 2);
  const privateGame = await api(`${fixture.url}/api/games/${gameId}`, { headers: { Cookie: charlieCookie } });
  assert.equal(privateGame.response.status, 404);
});

test('a restored game is served from persisted state even when the runtime game map has not preloaded it', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-game-lazy-restore-'));
  context.after(async () => { await rm(directory, { recursive: true, force: true }); });
  const database = new (await import('../src/server/database.js')).JsonDatabase(join(directory, 'platform.json'));
  await database.open();
  const fixtureUser = { id: 'lazy-user', username: 'LazyUser', usernameKey: 'lazyuser', passwordHash: 'test', rulesAcceptance: { termsVersion: TERMS_VERSION, fairPlayVersion: FAIR_PLAY_VERSION, acceptedAt: new Date(0).toISOString() }, avatarId: 'knight-gold', profileVisibility: 'public', rating: 1200, record: { wins: 0, losses: 0, draws: 0, games: 0 }, openingExitEvents: [], matchmakingBlockedUntil: null, createdAt: new Date(0).toISOString() };
  await database.transact((state) => {
    state.users[fixtureUser.id] = fixtureUser;
    state.usernameIndex[fixtureUser.usernameKey] = fixtureUser.id;
    state.sessions.lazy = { id: 'lazy', userId: fixtureUser.id, createdAt: new Date(0).toISOString(), lastSeenAt: new Date(0).toISOString() };
    state.games['lazy-game'] = { id: 'lazy-game', readyRoomId: 'lazy-game', whiteUserId: fixtureUser.id, blackUserId: 'opponent', timeControl: '3+2', chess: { board: { e2: 'wp' }, turn: 'w', castling: { K: false, Q: false, k: false, q: false }, enPassant: null, halfmove: 0, fullmove: 1, history: [], version: 0, lastMove: null }, phase: 'standard-play', opening: { firstMoves: { white: true, black: true }, deadlines: { white: null, black: null }, formalStartedAt: new Date(0).toISOString() }, createdAt: new Date(0).toISOString() };
  });
  const platform = await createPlatform({ dataFile: join(directory, 'platform.json'), publicDirectory: join(process.cwd(), 'public') });
  const url = await platform.listen(0);
  context.after(async () => { await platform.close(); });
  const restored = await api(`${url}/api/games/lazy-game`, { headers: { Cookie: 'chess_platform_session=lazy' } });
  assert.equal(restored.response.status, 200);
  assert.equal(restored.body.game.id, 'lazy-game');
  assert.equal(restored.body.game.squares.e2, 'wp');
});
test('workflow routes serve dedicated registration, login, profile, matchmaking, and game pages', async (context) => {
  const fixture = await startIsolatedPlatform();
  context.after(async () => { await fixture.platform.close(); await rm(fixture.directory, { recursive: true, force: true }); });
  const expectedPages = { '/register': 'register', '/login': 'login', '/profile': 'profile', '/matchmaking': 'matchmaking', '/game/example-game': 'game' };
  for (const [route, page] of Object.entries(expectedPages)) {
    const response = await fetch(`${fixture.url}${route}`);
    assert.equal(response.status, 200, `${route} should be independently addressable`);
    const html = await response.text();
    assert.match(html, new RegExp(`data-page="${page}"`));
    if (page === 'game') {
      assert.match(html, /class="live-board reference-board"/);
      assert.match(html, /class="game-info-card"/);
      assert.match(html, /id="result-panel"/);
      assert.match(html, /id="pgn-output"/);
      assert.match(html, /id="copy-pgn"/);
      assert.match(html, /class="reference-player-row reference-opponent-row"/);
      assert.match(html, /class="reference-player-row reference-self-row"/);
    }
  }
});

test('an active game remains loadable from its game URL after the platform process restarts', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'xchess-game-restart-'));
  let platform = await createPlatform({ dataFile: join(directory, 'platform.json'), publicDirectory: join(process.cwd(), 'public'), invitationCodes: ['RESTART-ALICE', 'RESTART-BOB'] });
  let url = await platform.listen(0);
  context.after(async () => { await platform.close().catch(() => undefined); await rm(directory, { recursive: true, force: true }); });
  const alice = await register(url, { invitationCode: 'RESTART-ALICE', username: 'RestartAlice' });
  const bob = await register(url, { invitationCode: 'RESTART-BOB', username: 'RestartBob' });
  const aliceCookie = alice.response.headers.get('set-cookie'); const bobCookie = bob.response.headers.get('set-cookie');
  assert.ok(aliceCookie); assert.ok(bobCookie);
  const aliceRealtime = await connectRealtime(url, aliceCookie); const bobRealtime = await connectRealtime(url, bobCookie);
  await aliceRealtime.nextEvent(); await bobRealtime.nextEvent();
  await api(`${url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: aliceCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  await aliceRealtime.nextEvent();
  await api(`${url}/api/matchmaking/queue`, { method: 'POST', headers: { Cookie: bobCookie }, body: JSON.stringify({ timeControl: '3+2' }) });
  await aliceRealtime.nextEvent(); await bobRealtime.nextEvent();
  const initialGame = await aliceRealtime.nextEvent(); await bobRealtime.nextEvent();
  const gameId = initialGame.game.id;
  aliceRealtime.close(); bobRealtime.close(); await platform.close();

  platform = await createPlatform({ dataFile: join(directory, 'platform.json'), publicDirectory: join(process.cwd(), 'public') });
  url = await platform.listen(0);
  const restored = await api(`${url}/api/games/${gameId}`, { headers: { Cookie: aliceCookie } });
  assert.equal(restored.response.status, 200);
  assert.equal(restored.body.game.id, gameId);
  assert.equal(restored.body.game.version, 0);
  assert.equal(restored.body.game.squares.e2, 'wp');
});
