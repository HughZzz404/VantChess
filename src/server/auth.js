import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { publicProfile } from './profiles.js';

const scrypt = promisify(scryptCallback);
export const TERMS_VERSION = '2026-08-28';
export const FAIR_PLAY_VERSION = '2026-08-28';
const usernamePattern = /^[A-Za-z0-9_]{3,24}$/;
const passwordMinimumLength = 12;

/** @param {string} raw */
export function normalizeUsername(raw) {
  return raw.trim().toLowerCase();
}

/** @param {unknown} raw */
function stringValue(raw) {
  return typeof raw === 'string' ? raw : '';
}

/** @param {unknown} raw */
export function validateRegistration(raw) {
  const value = /** @type {Record<string, unknown>} */ (raw ?? {});
  const username = stringValue(value.username).trim();
  const password = stringValue(value.password);
  const invitationCode = stringValue(value.invitationCode).trim();
  if (!usernamePattern.test(username)) return { ok: false, error: 'invalid_username' };
  if (password.length < passwordMinimumLength || password.length > 128) return { ok: false, error: 'invalid_password' };
  if (!invitationCode || invitationCode.length > 128) return { ok: false, error: 'invalid_invitation' };
  if (value.acceptTerms !== true || value.acceptFairPlay !== true) return { ok: false, error: 'rules_acceptance_required' };
  return { ok: true, username, usernameKey: normalizeUsername(username), password, invitationCode };
}

/** @param {string} password */
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('base64url');
  const derived = /** @type {Buffer} */ (await scrypt(password, salt, 64));
  return `scrypt$${salt}$${derived.toString('base64url')}`;
}

/** @param {string} password @param {string} stored */
export async function verifyPassword(password, stored) {
  const [algorithm, salt, expected] = stored.split('$');
  if (algorithm !== 'scrypt' || !salt || !expected) return false;
  const actual = /** @type {Buffer} */ (await scrypt(password, salt, 64));
  const expectedBuffer = Buffer.from(expected, 'base64url');
  return expectedBuffer.length === actual.length && timingSafeEqual(expectedBuffer, actual);
}

/** @param {string} code */
export async function hashInvitationCode(code) {
  // Scrypt prevents persisted invitation hashes from being cheaply reversible.
  const salt = 'chess-platform-invitation-v1';
  return (/** @type {Buffer} */ (await scrypt(code.trim(), salt, 32))).toString('base64url');
}

/** @param {import('./database.js').JsonDatabase} database @param {string[]} codes */
export async function seedInvitationCodes(database, codes) {
  for (const code of codes) {
    if (!code.trim()) continue;
    const codeHash = await hashInvitationCode(code);
    await database.transact((state) => {
      if (!state.invitations[codeHash]) {
        state.invitations[codeHash] = { codeHash, createdAt: new Date().toISOString(), usedAt: null, usedByUserId: null };
      }
    });
  }
}

/** @param {import('./database.js').JsonDatabase} database @param {{ username: string, usernameKey: string, password: string, invitationCode: string }} registration */
export async function registerUser(database, registration) {
  const passwordHash = await hashPassword(registration.password);
  const invitationHash = await hashInvitationCode(registration.invitationCode);
  return database.transact((state) => {
    const invitation = state.invitations[invitationHash];
    if (!invitation || invitation.usedByUserId) return { ok: false, error: 'invalid_invitation' };
    if (state.usernameIndex[registration.usernameKey]) return { ok: false, error: 'username_taken' };
    const now = new Date().toISOString();
    const user = {
      id: randomUUID(),
      username: registration.username,
      usernameKey: registration.usernameKey,
      passwordHash,
      rulesAcceptance: { termsVersion: TERMS_VERSION, fairPlayVersion: FAIR_PLAY_VERSION, acceptedAt: now },
      avatarId: 'knight-gold',
      profileVisibility: 'public',
      rating: 1200,
      record: { wins: 0, losses: 0, draws: 0, games: 0 },
      ratedGames: 0,
      openingExitEvents: [],
      matchmakingBlockedUntil: null,
      createdAt: now,
    };
    state.users[user.id] = user;
    state.usernameIndex[user.usernameKey] = user.id;
    invitation.usedByUserId = user.id;
    invitation.usedAt = now;
    return { ok: true, user };
  });
}

/** @param {import('./database.js').JsonDatabase} database @param {unknown} raw */
export async function authenticateUser(database, raw) {
  const value = /** @type {Record<string, unknown>} */ (raw ?? {});
  const usernameKey = normalizeUsername(stringValue(value.username));
  const password = stringValue(value.password);
  const userId = database.getState().usernameIndex[usernameKey];
  const user = userId ? database.getState().users[userId] : null;
  // Always run a password derivation so unknown usernames do not receive a cheap timing oracle.
  const valid = user ? await verifyPassword(password, user.passwordHash) : await verifyPassword(password, 'scrypt$known-invalid-salt$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  return valid && user ? user : null;
}

/** @param {import('./database.js').User} user */
export function hasAcceptedRules(user) {
  return user.rulesAcceptance.termsVersion === TERMS_VERSION && user.rulesAcceptance.fairPlayVersion === FAIR_PLAY_VERSION;
}

/** @param {import('./database.js').User} user */
export function publicUser(user) {
  return { id: user.id, username: user.username, registeredAt: user.createdAt, rulesAcceptedAt: user.rulesAcceptance.acceptedAt, profile: publicProfile(user) };
}