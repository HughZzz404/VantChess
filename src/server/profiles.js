import { ratingStatus } from './ratings.js';

export const PRESET_AVATARS = [
  { id: 'knight-gold', label: '金骑士', symbol: '♞' },
  { id: 'rook-ivory', label: '象牙城堡', symbol: '♜' },
  { id: 'bishop-gold', label: '金象', symbol: '♝' },
  { id: 'queen-ivory', label: '象牙皇后', symbol: '♛' },
];

/** @param {string} avatarId */
export function avatarFor(avatarId) {
  return PRESET_AVATARS.find((avatar) => avatar.id === avatarId) ?? PRESET_AVATARS[0];
}

/** @param {import('./database.js').User} user */
export function ratingSummary(user) {
  const status = ratingStatus(user); return { value: status.value, status: status.provisional ? 'provisional' : 'stable', label: status.label };
}

/** @param {import('./database.js').User} user */
export function selfProfile(user) {
  return {
    username: user.username,
    avatar: avatarFor(user.avatarId),
    visibility: user.profileVisibility,
    rating: ratingSummary(user),
    record: user.record,
  };
}

/** @param {import('./database.js').User} user */
export function publicProfile(user) {
  return { username: user.username, avatar: avatarFor(user.avatarId), rating: ratingSummary(user), record: user.record };
}

/** @param {import('./database.js').User} user */
export function opponentCard(user) {
  return { username: user.username, avatar: avatarFor(user.avatarId), rating: ratingSummary(user) };
}

/** @param {unknown} raw */
function validateProfileUpdate(raw) {
  const value = /** @type {Record<string, unknown>} */ (raw ?? {});
  const patch = {};
  if (Object.hasOwn(value, 'avatarId')) {
    if (typeof value.avatarId !== 'string' || !PRESET_AVATARS.some((avatar) => avatar.id === value.avatarId)) return { ok: false, error: 'invalid_avatar' };
    patch.avatarId = value.avatarId;
  }
  if (Object.hasOwn(value, 'visibility')) {
    if (value.visibility !== 'public' && value.visibility !== 'private') return { ok: false, error: 'invalid_visibility' };
    patch.profileVisibility = value.visibility;
  }
  if (!Object.keys(patch).length) return { ok: false, error: 'profile_update_required' };
  return { ok: true, patch };
}

/** @param {import('./database.js').JsonDatabase} database @param {string} userId @param {unknown} raw */
export async function updateProfile(database, userId, raw) {
  const validation = validateProfileUpdate(raw);
  if (!validation.ok) return validation;
  return database.transact((state) => {
    const user = state.users[userId];
    if (!user) return { ok: false, error: 'user_not_found' };
    Object.assign(user, validation.patch);
    return { ok: true, user };
  });
}