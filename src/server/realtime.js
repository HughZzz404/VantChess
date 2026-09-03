import { createHash, randomUUID } from 'node:crypto';
const websocketGuid = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const maxPayloadBytes = 16 * 1024;
/** @param {string} value */
function acceptKey(value) { return createHash('sha1').update(`${value}${websocketGuid}`).digest('base64'); }
/** @param {import('node:net').Socket} socket @param {string} text */
function sendText(socket, text) {
  const payload = Buffer.from(text); if (payload.length > maxPayloadBytes) throw new Error('Outbound websocket event exceeds foundation limit.');
  const headerLength = payload.length < 126 ? 2 : 4; const frame = Buffer.alloc(headerLength + payload.length); frame[0] = 0x81;
  if (payload.length < 126) frame[1] = payload.length; else { frame[1] = 126; frame.writeUInt16BE(payload.length, 2); }
  payload.copy(frame, headerLength); socket.write(frame);
}
/** @param {Buffer} buffer */
function decodeFrames(buffer) {
  /** @type {Array<{ opcode: number, payload: Buffer }>} */ const frames = []; let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset]; const second = buffer[offset + 1]; const payloadLength = second & 0x7f; const masked = (second & 0x80) === 0x80;
    if ((first & 0x80) === 0 || !masked || payloadLength === 126 || payloadLength === 127) break;
    const frameLength = 2 + 4 + payloadLength; if (offset + frameLength > buffer.length) break;
    if (payloadLength > maxPayloadBytes) throw new Error('Websocket payload too large.');
    const mask = buffer.subarray(offset + 2, offset + 6); const payload = Buffer.alloc(payloadLength);
    for (let index = 0; index < payloadLength; index += 1) payload[index] = buffer[offset + 6 + index] ^ mask[index % 4];
    frames.push({ opcode: first & 0x0f, payload }); offset += frameLength;
  }
  return { frames, remaining: buffer.subarray(offset) };
}
export class RealtimeHub {
  /** @param {import('./database.js').JsonDatabase} database */
  constructor(database) { this.database = database; /** @type {Map<string, { socket: import('node:net').Socket, userId: string }>} */ this.connections = new Map(); /** @type {Set<(userId: string) => void | Promise<void>>} */ this.offlineListeners = new Set(); /** @type {Set<(userId: string) => void | Promise<void>>} */ this.onlineListeners = new Set(); /** @type {((identity: { user: import('./database.js').User }, event: Record<string, unknown>) => Promise<boolean>) | null} */ this.eventHandler = null; }
  /** @param {(identity: { user: import('./database.js').User }, event: Record<string, unknown>) => Promise<boolean>} handler */
  onEvent(handler) { this.eventHandler = handler; }
  /** @param {(userId: string) => void | Promise<void>} listener */
  onUserOffline(listener) { this.offlineListeners.add(listener); return () => this.offlineListeners.delete(listener); }
  /** @param {(userId: string) => void | Promise<void>} listener */
  onUserOnline(listener) { this.onlineListeners.add(listener); return () => this.onlineListeners.delete(listener); }
  /** @param {string} userId */
  isUserConnected(userId) { return [...this.connections.values()].some((connection) => connection.userId === userId && !connection.socket.destroyed); }
  /** @param {string} userId @param {Record<string, unknown>} event */
  sendToUser(userId, event) { for (const connection of this.connections.values()) if (connection.userId === userId) this.send(connection.socket, event); }
  /** @param {import('node:http').IncomingMessage} request @param {import('node:net').Socket} socket @param {Buffer} head @param {{ session: { id: string }, user: import('./database.js').User }} identity */
  async accept(request, socket, head, identity) {
    const key = request.headers['sec-websocket-key']; if (typeof key !== 'string') { socket.destroy(); return; }
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${acceptKey(key)}`, '', ''].join('\r\n'));
    const connectionId = randomUUID(); const wasOnline = this.isUserConnected(identity.user.id); this.connections.set(connectionId, { socket, userId: identity.user.id });
    if (!wasOnline) for (const listener of this.onlineListeners) void listener(identity.user.id);
    await this.database.appendEvent({ type: 'realtime.connected', connectionId, userId: identity.user.id, at: new Date().toISOString() }); this.send(socket, { type: 'connection.ready', connectionId, user: { id: identity.user.id, username: identity.user.username } });
    let incoming = head;
    const consume = () => { try { const decoded = decodeFrames(incoming); incoming = decoded.remaining; for (const frame of decoded.frames) this.handleFrame(socket, connectionId, identity, frame); } catch { this.send(socket, { type: 'error', code: 'invalid_realtime_frame' }); socket.end(); } };
    if (incoming.length) consume(); socket.on('data', (chunk) => { incoming = Buffer.concat([incoming, chunk]); consume(); }); socket.on('close', () => this.disconnect(connectionId, identity.user.id)); socket.on('error', () => this.disconnect(connectionId, identity.user.id));
  }
  /** @param {import('node:net').Socket} socket @param {string} connectionId @param {{ user: import('./database.js').User }} identity @param {{ opcode: number, payload: Buffer }} frame */
  handleFrame(socket, connectionId, identity, frame) {
    if (frame.opcode === 0x8) { socket.end(); return; } if (frame.opcode === 0x9) { socket.write(Buffer.from([0x8a, 0x00])); return; } if (frame.opcode !== 0x1) return;
    let event; try { event = JSON.parse(frame.payload.toString('utf8')); } catch { event = null; }
    if (!event) { this.send(socket, { type: 'error', code: 'unsupported_realtime_event' }); return; }
    if (event.type === 'echo') { this.send(socket, { type: 'echo.received', connectionId, user: { id: identity.user.id, username: identity.user.username }, payload: event.payload ?? null }); return; }
    if (this.eventHandler) { void this.eventHandler(identity, event).then((handled) => { if (!handled) this.send(socket, { type: 'error', code: 'unsupported_realtime_event' }); }).catch(() => this.send(socket, { type: 'error', code: 'realtime_event_failed' })); return; }
    this.send(socket, { type: 'error', code: 'unsupported_realtime_event' });
  }
  /** @param {import('node:net').Socket} socket @param {Record<string, unknown>} event */
  send(socket, event) { if (!socket.destroyed) sendText(socket, JSON.stringify(event)); }
  /** @param {string} connectionId @param {string} userId */
  disconnect(connectionId, userId) {
    if (!this.connections.delete(connectionId)) return; void this.database.appendEvent({ type: 'realtime.disconnected', connectionId, userId, at: new Date().toISOString() });
    if (!this.isUserConnected(userId)) for (const listener of this.offlineListeners) void listener(userId);
  }
  close() { for (const { socket } of this.connections.values()) socket.destroy(); this.connections.clear(); }
}