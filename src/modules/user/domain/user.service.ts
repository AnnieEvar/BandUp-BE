import { AppError } from '../../../shared/errors/app-error.js';
import { revokeUserSessions } from '../../auth/data-access/session.repository.js';
import { checkAvatarUrl } from '../../media/domain/media.service.js';
import type { TeacherStatus, UserProfileDto, UserRole, UserStatus } from './dto/user-profile.dto.js';
import {
  findProfileById,
  findUserForAdmin,
  findUsers,
  updateProfile,
  updateUserStatus,
  type UserFilter,
} from '../data-access/user.repository.js';

type TeacherFields = {
  role: UserRole;
  teacherVerifiedAt: Date | null;
  teacherApplications: { status: Exclude<TeacherStatus, 'NONE'> }[];
};

// teacherStatus is the status of the latest application: NONE before the first one, null for non-teachers.
function withTeacherStatus<User extends TeacherFields>({ teacherVerifiedAt, teacherApplications, ...user }: User) {
  return {
    ...user,
    teacherStatus: user.role === 'TEACHER' ? teacherApplications[0]?.status ?? 'NONE' : null,
    verified: teacherVerifiedAt !== null,
  };
}

// The one place that decides whether an account can still be used: null when it is
// missing, deleted or deactivated. Every module checks the caller through this.
export async function findActiveUser(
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

  const { teacherStatus, verified } = withTeacherStatus(user);
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    teacherStatus,
    verified,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export async function changeMyProfile(
  userId: string,
  changes: { displayName?: string; avatarUrl?: string | null },
): Promise<UserProfileDto | null> {
  const user = await findActiveUser(userId);
  if (!user) return null;

  if (changes.avatarUrl !== undefined) await checkAvatarUrl(userId, changes.avatarUrl, user.avatarUrl);

  await updateProfile(userId, changes);
  return findActiveUser(userId);
}

export async function listUsers(filter: UserFilter, page: number, pageSize: number) {
  const { items, total } = await findUsers(filter, page, pageSize);
  return { items: items.map(withTeacherStatus), page, pageSize, total };
}

// Admin accounts cannot be deactivated here: this also stops an admin from locking themself out.
export async function changeUserStatus(id: string, status: UserStatus) {
  const user = await findUserForAdmin(id);
  if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
  if (user.role === 'ADMIN') throw new AppError(409, 'ADMIN_PROTECTED', 'Admin accounts cannot be deactivated');
  if (user.status === status) return withTeacherStatus(user);

  const updated = await updateUserStatus(id, status);
  if (status === 'DEACTIVATED') await revokeUserSessions(id);
  return withTeacherStatus(updated);
}
