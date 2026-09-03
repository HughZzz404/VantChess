import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { JsonDatabase } from './database.js';
import { authenticateUser, hasAcceptedRules, publicUser, registerUser, seedInvitationCodes, validateRegistration } from './auth.js';
import { opponentCard, PRESET_AVATARS, publicProfile, selfProfile, updateProfile } from './profiles.js';
import { MatchmakingService, TIME_CONTROLS } from './matchmaking.js';
import { GameService } from './games.js';
import { RealtimeHub } from './realtime.js';
import { clearedSessionCookie, createSession, readSessionId, resolveSession, sessionCookie } from './sessions.js';

const contentTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };
/** @param {import('node:http').ServerResponse} response @param {number} status @param {Record<string, unknown>} body @param {Record<string, string>} [headers] */
function json(response, status, body, headers = {}) { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); response.end(`${JSON.stringify(body)}\n`); }
/** @param {import('node:http').ServerResponse} response @param {number} status @param {Record<string, string>} [headers] */
function empty(response, status, headers = {}) { response.writeHead(status, { 'cache-control': 'no-store', ...headers }); response.end(); }
/** @param {import('node:http').IncomingMessage} request */
async function readJson(request) {
  const chunks = []; let length = 0;
  for await (const chunk of request) { chunks.push(chunk); length += chunk.length; if (length > 16 * 1024) throw new Error('Request body too large.'); }
  if (!chunks.length) return {}; return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
/** @param {import('node:http').ServerResponse} response @param {string} filePath */
async function sendFile(response, filePath) {
  try { const info = await stat(filePath); if (!info.isFile()) throw new Error('Not a file'); response.writeHead(200, { 'content-type': contentTypes[extname(filePath)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); response.end(await readFile(filePath)); }
  catch { json(response, 404, { error: 'not_found' }); }
}
/** @param {import('./database.js').JsonDatabase} database @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
async function requireRegisteredUser(database, request, response) {
  const identity = await resolveSession(database, readSessionId(request.headers.cookie));
  if (!identity) { json(response, 401, { error: 'authentication_required' }); return null; }
  if (!hasAcceptedRules(identity.user)) { json(response, 403, { error: 'rules_acceptance_required' }); return null; }
  return identity;
}
/** @param {import('./database.js').JsonDatabase} database @param {string} username */
function findUser(database, username) { const userId = database.getState().usernameIndex[username.trim().toLowerCase()]; return userId ? database.getState().users[userId] : null; }
/**
 * @typedef {{ dataFile: string, publicDirectory: string, invitationCodes?: string[], now?: () => Date }} PlatformOptions
 * @param {PlatformOptions} options
 */
export async function createPlatform(options) {
  const database = new JsonDatabase(options.dataFile); await database.open(); await seedInvitationCodes(database, options.invitationCodes ?? []);
  const nowDate = options.now ?? (() => new Date()); const nowMs = () => nowDate().getTime();
  const realtime = new RealtimeHub(database); const games = new GameService({ database, realtime, now: nowMs }); realtime.onEvent((identity, event) => games.handleRealtimeEvent(identity, event)); const matchmaking = new MatchmakingService({ database, realtime, games }); realtime.onUserOffline((userId) => { void matchmaking.handleUserOffline(userId); void games.handleUserOffline(userId); }); realtime.onUserOnline((userId) => { void games.handleUserOnline(userId); }); const openingTimer = setInterval(() => { void games.tick(); void matchmaking.tick(); }, 250); openingTimer.unref(); const publicDirectory = resolve(options.publicDirectory); const startedAt = nowDate();
  const server = createServer(async (request, response) => {
    const method = request.method ?? 'GET'; const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (method === 'GET' && url.pathname === '/health') { json(response, 200, { status: 'ok', service: 'xchess', startedAt: startedAt.toISOString() }); return; }
      if (method === 'POST' && url.pathname === '/api/auth/register') {
        const registration = validateRegistration(await readJson(request));
        if (!registration.ok) { json(response, registration.error === 'invalid_invitation' ? 403 : 422, { error: registration.error }); return; }
        const result = await registerUser(database, registration);
        if (!result.ok) { json(response, result.error === 'username_taken' ? 409 : 403, { error: result.error }); return; }
        const session = await createSession(database, result.user.id); await database.appendEvent({ type: 'account.registered', userId: result.user.id, at: new Date().toISOString() }); json(response, 201, { user: publicUser(result.user) }, { 'set-cookie': sessionCookie(session.id) }); return;
      }
      if (method === 'POST' && url.pathname === '/api/auth/login') {
        const user = await authenticateUser(database, await readJson(request));
        if (!user) { json(response, 401, { error: 'invalid_credentials' }); return; }
        const session = await createSession(database, user.id); await database.appendEvent({ type: 'account.logged_in', userId: user.id, at: new Date().toISOString() }); json(response, 200, { user: publicUser(user) }, { 'set-cookie': sessionCookie(session.id) }); return;
      }
      if (method === 'POST' && url.pathname === '/api/auth/logout') { const sessionId = readSessionId(request.headers.cookie); if (sessionId) await database.removeSession(sessionId); empty(response, 204, { 'set-cookie': clearedSessionCookie() }); return; }
      if (method === 'GET' && url.pathname === '/api/session') { const identity = await requireRegisteredUser(database, request, response); if (!identity) return; json(response, 200, { user: publicUser(identity.user) }); return; }
      if (method === 'GET' && url.pathname === '/api/history') {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        const history = [...(database.getState().histories[identity.user.id] ?? [])].sort((left, right) => right.playedAt.localeCompare(left.playedAt));
        json(response, 200, { history }); return;
      }
      if (method === 'GET' && url.pathname === '/api/profile') { const identity = await requireRegisteredUser(database, request, response); if (!identity) return; json(response, 200, { profile: selfProfile(identity.user), availableAvatars: PRESET_AVATARS }); return; }
      if (method === 'PUT' && url.pathname === '/api/profile') {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        const result = await updateProfile(database, identity.user.id, await readJson(request));
        if (!result.ok) { json(response, 422, { error: result.error }); return; }
        await database.appendEvent({ type: 'profile.updated', userId: result.user.id, at: new Date().toISOString() }); json(response, 200, { profile: selfProfile(result.user), availableAvatars: PRESET_AVATARS }); return;
      }
      if (method === 'GET' && url.pathname.startsWith('/api/profiles/')) {
        const username = decodeURIComponent(url.pathname.slice('/api/profiles/'.length)); const user = findUser(database, username);
        if (!user || user.profileVisibility !== 'public') { json(response, 404, { error: 'profile_not_found' }); return; }
        json(response, 200, { profile: publicProfile(user) }); return;
      }
      if (method === 'GET' && url.pathname.startsWith('/api/opponents/')) {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        const username = decodeURIComponent(url.pathname.slice('/api/opponents/'.length)); const user = findUser(database, username);
        if (!user) { json(response, 404, { error: 'player_not_found' }); return; }
        json(response, 200, { player: opponentCard(user) }); return;
      }
      if (method === 'POST' && url.pathname.startsWith('/api/games/') && url.pathname.endsWith('/opening-cancel')) {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        const gameId = decodeURIComponent(url.pathname.slice('/api/games/'.length, -'/opening-cancel'.length));
        const result = await games.cancelOpening(gameId, identity.user);
        if (!result.ok) { json(response, result.error === 'game_not_found' ? 404 : 409, { error: result.error }); return; }
        json(response, 200, { status: 'opening_cancelled' }); return;
      }      if (method === 'GET' && url.pathname.startsWith('/api/games/')) {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        const gameId = decodeURIComponent(url.pathname.slice('/api/games/'.length)); const game = games.view(gameId, identity.user);
        if (!game) { json(response, 404, { error: 'game_not_found' }); return; }
        json(response, 200, game); return;
      }      if (method === 'GET' && url.pathname === '/api/matchmaking') {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        json(response, 200, { matchmaking: matchmaking.status(identity.user), timeControls: TIME_CONTROLS }); return;
      }
      if (method === 'POST' && url.pathname === '/api/matchmaking/queue') {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        if (!realtime.isUserConnected(identity.user.id)) { json(response, 409, { error: 'realtime_connection_required' }); return; }
        const result = await matchmaking.join(identity.user, (await readJson(request)).timeControl);
        if (!result.ok) { json(response, result.error === 'opening_exit_cooldown' ? 403 : 422, { error: result.error, blockedUntil: result.blockedUntil ?? null }); return; }
        json(response, 200, { matchmaking: result.status }); return;
      }
      if (method === 'DELETE' && url.pathname === '/api/matchmaking/queue') {
        const identity = await requireRegisteredUser(database, request, response); if (!identity) return;
        const result = await matchmaking.cancel(identity.user);
        if (!result.ok) { json(response, 409, { error: result.error }); return; }
        json(response, 200, { matchmaking: result.status }); return;
      }
      if (method === 'GET') {
        const pageRoutes = { '/': '/index.html', '/register': '/register.html', '/login': '/login.html', '/profile': '/profile.html', '/matchmaking': '/matchmaking.html' };
        const requested = url.pathname.startsWith('/game/') ? '/game.html' : (pageRoutes[url.pathname] ?? url.pathname); const filePath = normalize(join(publicDirectory, requested));
        if (!filePath.startsWith(publicDirectory)) { json(response, 400, { error: 'invalid_path' }); return; }
        await sendFile(response, filePath); return;
      }
      json(response, 405, { error: 'method_not_allowed' });
    } catch (error) { json(response, error instanceof SyntaxError ? 400 : 500, { error: error instanceof SyntaxError ? 'invalid_json' : 'internal_error' }); }
  });
  server.on('upgrade', async (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost'); if (url.pathname !== '/realtime') { socket.destroy(); return; }
    try { const identity = await resolveSession(database, readSessionId(request.headers.cookie)); if (!identity || !hasAcceptedRules(identity.user)) { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return; } await realtime.accept(request, socket, head, identity); } catch { socket.destroy(); }
  });
  return { database, server, tick: async () => { await games.tick(); await matchmaking.tick(); }, async listen(port = 3000, host = '127.0.0.1') { await new Promise((resolveListen, rejectListen) => { server.once('error', rejectListen); server.listen(port, host, () => { server.off('error', rejectListen); resolveListen(undefined); }); }); const address = server.address(); if (!address || typeof address === 'string') throw new Error('Expected TCP server address.'); return `http://${address.address}:${address.port}`; }, async close() { clearInterval(openingTimer); realtime.close(); await new Promise((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose(undefined))); } };
}