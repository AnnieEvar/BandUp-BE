import {
  createUser,
  findUserByEmail,
} from '../data-access/auth.repository.js';
import { hashPassword, verifyPassword } from './password.service.js';
import {
  createAccessToken,
  createRefreshToken,
  verifyRefreshToken,
} from './token.service.js';
import { getMyProfile } from '../../user/domain/user.service.js';

export async function registerUser(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const user = await createUser(normalizedEmail, passwordHash);
  if (!user) return null;

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
  };
}

export async function loginUser(email: string, password: string) {
  const user = await findUserByEmail(email.trim().toLowerCase());
  if (!user || user.deletedAt !== null) return null;
  if (!await verifyPassword(password, user.passwordHash)) return null;
  if (user.status !== 'ACTIVE') return null;

  const accessToken = await createAccessToken(user.id);
  const refreshToken = await createRefreshToken(user.id);

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    accessToken,
    refreshToken,
  };
}

export async function refreshAccessToken(refreshToken: string): Promise<string | null> {
  const userId = await verifyRefreshToken(refreshToken);
  if (!userId) return null;

  const user = await getMyProfile(userId);
  if (!user) return null;

  return createAccessToken(user.id);
}
