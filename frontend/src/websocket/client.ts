import type { GameState } from '../api/types';
import { apiUrl, backendUrl, getApiToken } from '../api/client';

export interface GameSocket { socket: WebSocket; send(event: Record<string, unknown>): void; close(): void; }

function authHeaders(): HeadersInit {
  const token = getApiToken();
  return { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export function connectGameSocket(gameId: string, onEvent: (event: Record<string, unknown>) => void): GameSocket {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  const base = (configured ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:8080`).replace(/\/+$/, '');
  const key = (import.meta.env.VITE_REVERB_APP_KEY as string | undefined) ?? 'local-key';
  const socket = new WebSocket(`${base}/app/${encodeURIComponent(key)}?protocol=7&client=js&version=8.4.0&flash=false`);
  let subscribed = false;
  socket.addEventListener('error', () => onEvent({ type: 'socket_error', error: 'websocket_error' }));
  socket.addEventListener('close', () => onEvent({ type: 'socket_closed' }));
  socket.addEventListener('message', async (message) => {
    try {
      const envelope = JSON.parse(message.data) as { event?: string; data?: string | Record<string, unknown> };
      const data = typeof envelope.data === 'string' ? JSON.parse(envelope.data) : envelope.data ?? {};
      if (envelope.event === 'pusher:connection_established') {
        const connection = data as { socket_id?: string };
        const channelName = `private-game.${gameId}.${sessionStorage.getItem('xchess_user_id') ?? ''}`;
        const response = await fetch(backendUrl('/broadcasting/auth'), { method: 'POST', credentials: 'include', headers: authHeaders(), body: JSON.stringify({ socket_id: connection.socket_id, channel_name: channelName }) });
        if (!response.ok) { onEvent({ type: 'socket_error', error: 'subscription_auth_failed' }); return; }
        const auth = await response.json() as { auth: string; channel_data?: string };
        socket.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: auth.auth, channel: channelName, ...(auth.channel_data ? { channel_data: auth.channel_data } : {}) } }));
        return;
      }
      if (envelope.event === 'pusher:subscription_succeeded') { subscribed = true; return; }
      if (envelope.event === 'pusher:error') { onEvent({ type: 'socket_error', data }); return; }
      if (subscribed || envelope.event?.startsWith('game.')) onEvent({ ...(data as Record<string, unknown>), type: (data as Record<string, unknown>).type ?? envelope.event });
    } catch { onEvent({ type: 'invalid_event' }); }
  });
  const post = async (path: string, body: Record<string, unknown>, type: string) => {
    try { const response = await fetch(path, { method: 'POST', credentials: 'include', headers: authHeaders(), body: JSON.stringify(body) }); const payload = await response.json().catch(() => ({})); if (!response.ok) onEvent({ type: 'game.rejected', ...payload }); else if (payload.game) onEvent({ type: 'game.state', game: payload.game }); } catch { onEvent({ type: 'game.rejected', error: 'network_error' }); }
  };
  return {
    socket,
    send: (event) => {
      if (event.type === 'game.move') void post(apiUrl(`/games/${encodeURIComponent(gameId)}/moves`), event, 'game.move');
      if (event.type === 'game.legalMoves') void post(apiUrl(`/games/${encodeURIComponent(gameId)}/legal-moves`), { from: event.from }, 'game.legalMoves');
    },
    close: () => socket.close(),
  };
}

export function isGameState(value: unknown): value is { game: GameState } { return Boolean(value && typeof value === 'object' && 'game' in value); }