import { randomUUID } from 'node:crypto';

const sessionCookieName = 'chess_platform_session';

/** @param {string | undefined} cookieHeader */
export function readSessionId(cookieHeader) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === sessionCookieName) return value.join('=') || null;
  }
  return null;
}

/** @param {string} sessionId */
export function sessionCookie(sessionId) {
  return `${sessionCookieName}=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
}

export function clearedSessionCookie() {
  return `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** @param {import('./database.js').JsonDatabase} database @param {string} userId */
export async function createSession(database, userId) {
  const now = new Date().toISOString();
  const session = { id: randomUUID(), userId, createdAt: now, lastSeenAt: now };
  await database.saveSession(session);
  return session;
}

/** @param {import('./database.js').JsonDatabase} database @param {string | null} sessionId */
export async function resolveSession(database, sessionId) {
  if (!sessionId) return null;
  const session = database.getSession(sessionId);
  if (!session) return null;
  const user = database.getState().users[session.userId];
  if (!user) return null;
  session.lastSeenAt = new Date().toISOString();
  await database.saveSession(session);
  return { session, user };
}