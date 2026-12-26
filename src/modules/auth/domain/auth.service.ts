import { AppError } from '../../../shared/errors/app-error.js';
import {
  createUser,
  findPasswordHash,
  findUserByEmail,
  updatePasswordHash,
} from '../data-access/auth.repository.js';
import {
  findSessionByPreviousToken,
  findSessionByToken,
  insertSession,
  revokeSession,
  revokeUserSessions,
  rotateSession,
} from '../data-access/session.repository.js';
import { hashPassword, verifyPassword } from './password.service.js';
import {
  createAccessToken,
  createRandomToken,
  hashToken,
  refreshTokenTtlSeconds,
} from './token.service.js';
import { findActiveUser } from '../../user/domain/user.service.js';

// Two tabs often refresh at the same moment with the same cookie. The second one, arriving
// within this window, is not treated as a stolen token.
const reuseGraceMs = 30 * 1000;

export type RefreshCookie = { token: string; expiresAt: Date };

export async function registerUser(email: string, password: string, teacher?: { displayName: string }) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const user = teacher
    ? await createUser(normalizedEmail, passwordHash, 'TEACHER', teacher.displayName)
    : await createUser(normalizedEmail, passwordHash, 'STUDENT');
  if (!user) return null;

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    teacherStatus: teacher ? 'NONE' as const : null,
    verified: false,
  };
}

async function startSession(userId: string): Promise<RefreshCookie & { id: string }> {
  const token = createRandomToken();
  const expiresAt = new Date(Date.now() + refreshTokenTtlSeconds * 1000);
  const session = await insertSession(userId, hashToken(token), expiresAt);
  return { id: session.id, token, expiresAt };
}

export async function loginUser(email: string, password: string) {
  const user = await findUserByEmail(email.trim().toLowerCase());
  if (!user || user.deletedAt !== null) return null;
  if (!await verifyPassword(password, user.passwordHash)) return null;
  if (user.status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated');
  }

  const profile = await findActiveUser(user.id);
  if (!profile) return null;
  const refresh = await startSession(user.id);

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      teacherStatus: profile.teacherStatus,
      verified: profile.verified,
    },
    accessToken: await createAccessToken(user.id),
    refresh,
  };
}

// Returns a new access token, plus a new refresh cookie when the token was rotated.
// null means the cookie is not usable and the user must log in again.
export async function refreshSession(token: string): Promise<{ accessToken: string; refresh: RefreshCookie | null } | null> {
  const oldHash = hashToken(token);
  const session = await findSessionByToken(oldHash);

  if (!session) {
    const rotated = await findSessionByPreviousToken(oldHash);
    if (!rotated || rotated.revokedAt || rotated.expiresAt <= new Date()) return null;

    const isRace = rotated.rotatedAt !== null && Date.now() - rotated.rotatedAt.getTime() < reuseGraceMs;
    if (!isRace) {
      // An old token came back after it was replaced: someone may have copied it.
      await revokeSession(rotated.id);
      return null;
    }
    if (!await findActiveUser(rotated.userId)) return null;
    return { accessToken: await createAccessToken(rotated.userId), refresh: null };
  }

  if (session.revokedAt || session.expiresAt <= new Date()) return null;
  if (!await findActiveUser(session.userId)) {
    await revokeSession(session.id);
    return null;
  }

  const newToken = createRandomToken();
  if (!await rotateSession(session.id, oldHash, hashToken(newToken))) {
    // Another request rotated it a moment ago; the browser already has the new cookie.
    return { accessToken: await createAccessToken(session.userId), refresh: null };
  }

  return {
    accessToken: await createAccessToken(session.userId),
    refresh: { token: newToken, expiresAt: session.expiresAt },
  };
}

export async function logoutSession(token: string | null) {
  if (!token) return;

  const hash = hashToken(token);
  const session = await findSessionByToken(hash) ?? await findSessionByPreviousToken(hash);
  if (session) await revokeSession(session.id);
}

// Keeps the session of the device that changed the password; every other device is logged out.
export async function changePassword(userId: string, currentPassword: string, newPassword: string, refreshToken: string | null) {
  const passwordHash = await findPasswordHash(userId);
  if (!passwordHash || !await findActiveUser(userId)) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
  }
  if (!await verifyPassword(currentPassword, passwordHash)) {
    throw new AppError(422, 'WRONG_PASSWORD', 'The current password is not correct', [
      { path: 'currentPassword', message: 'Not correct' },
    ]);
  }

  await updatePasswordHash(userId, await hashPassword(newPassword));

  const current = refreshToken ? await findSessionByToken(hashToken(refreshToken)) : null;
  const keepId = current && current.userId === userId && !current.revokedAt ? current.id : undefined;
  await revokeUserSessions(userId, keepId);
}

export async function revokeAllSessions(userId: string) {
  await revokeUserSessions(userId);
}
