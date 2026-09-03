import type { HistoryEntry, LoginPayload, MatchmakingStatus, Profile, PublicProfileResponse, RegisterPayload, User, GameState } from './types';

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
const backendBaseUrl = configuredApiBaseUrl?.replace(/\/+$/, '') ?? '';

export function apiUrl(path: string) { return `${backendBaseUrl}/api/v1${path}`; }
export function backendUrl(path: string) { return `${backendBaseUrl}${path}`; }

let apiToken = sessionStorage.getItem('xchess_api_token');
export function setApiToken(token: string | null) { apiToken = token; if (token) sessionStorage.setItem('xchess_api_token', token); else sessionStorage.removeItem('xchess_api_token'); }
export function setCurrentUserId(id: string | null) { if (id) sessionStorage.setItem('xchess_user_id', id); else sessionStorage.removeItem('xchess_user_id'); }
export function getApiToken() { return apiToken; }
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiUrl(path), { credentials: 'include', ...options, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}), ...(options.headers ?? {}) } });
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw Object.assign(new Error(body?.message ?? body?.error ?? 'request_failed'), { code: body?.error, response: body });
  return body as T;
}

export const authApi = {
  me: () => apiRequest<{ user: User }>('/auth/me'),
  login: (payload: LoginPayload) => apiRequest<{ user: User; token: string }>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  register: (payload: RegisterPayload) => apiRequest<{ user: User; token: string }>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => apiRequest<void>('/auth/logout', { method: 'POST' }),
};
export const profileApi = {
  show: () => apiRequest<{ profile: Profile }>('/profile'),
  update: (payload: { avatarId?: string; visibility?: 'public' | 'private' }) => apiRequest<{ profile: Profile }>('/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
  publicShow: (username: string) => apiRequest<PublicProfileResponse>(`/players/${encodeURIComponent(username)}`),
};
export const historyApi = { list: () => apiRequest<{ history: HistoryEntry[] }>('/history') };
export const gameApi = { show: (id: string) => apiRequest<{ game: GameState }>(`/games/${encodeURIComponent(id)}`), legalMoves: (id: string, from: string) => apiRequest<{ targets: string[] }>(`/games/${encodeURIComponent(id)}/legal-moves`, { method: 'POST', body: JSON.stringify({ from }) }), move: (id: string, payload: Record<string, unknown>) => apiRequest<{ ok: boolean; game: GameState }>(`/games/${encodeURIComponent(id)}/moves`, { method: 'POST', body: JSON.stringify(payload) }), resign: (id: string) => apiRequest(`/games/${encodeURIComponent(id)}/resign`, { method: 'POST' }), drawOffer: (id: string) => apiRequest(`/games/${encodeURIComponent(id)}/draw-offer`, { method: 'POST' }), drawAccept: (id: string) => apiRequest(`/games/${encodeURIComponent(id)}/draw-accept`, { method: 'POST' }), drawClaim: (id: string) => apiRequest(`/games/${encodeURIComponent(id)}/draw-claim`, { method: 'POST' }), connect: (id: string) => apiRequest(`/games/${encodeURIComponent(id)}/connect`, { method: 'POST' }), disconnect: (id: string) => apiRequest(`/games/${encodeURIComponent(id)}/disconnect`, { method: 'POST' }), disconnectClaim: (id: string, decision: 'win' | 'draw') => apiRequest(`/games/${encodeURIComponent(id)}/disconnect-claim`, { method: 'POST', body: JSON.stringify({ decision }) }) };
export const matchmakingApi = { status: () => apiRequest<{ matchmaking: MatchmakingStatus; timeControls: string[] }>('/matchmaking'), queue: (timeControl: string) => apiRequest<{ matchmaking: MatchmakingStatus }>('/matchmaking/queue', { method: 'POST', body: JSON.stringify({ timeControl }) }), cancel: () => apiRequest<{ matchmaking: MatchmakingStatus }>('/matchmaking/queue', { method: 'DELETE' }) };
export type { HistoryEntry, PublicHistoryEntry, Profile, PublicProfileResponse, LoginPayload, RegisterPayload, User, GameState, MatchmakingStatus } from './types';

