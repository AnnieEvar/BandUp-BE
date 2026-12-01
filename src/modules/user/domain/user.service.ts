import type { UserProfileDto } from './dto/user-profile.dto.js';
import { findProfileById } from '../data-access/user.repository.js';

export async function getMyProfile(
  userId: string,
): Promise<UserProfileDto | null> {
  const user = await findProfileById(userId);

  if (
    user === null ||
    user.deletedAt !== null ||
    user.status !== 'ACTIVE'
  ) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
