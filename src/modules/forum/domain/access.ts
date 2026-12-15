import type { UserRole } from '../../../generated/prisma/enums.js';
import { getMyProfile } from '../../user/domain/user.service.js';

export type Viewer = { id: string; role: UserRole; displayName: string | null } | null;

export async function loadViewer(userId: string | undefined): Promise<Viewer> {
  if (!userId) return null;
  const user = await getMyProfile(userId);
  return user ? { id: user.id, role: user.role, displayName: user.displayName } : null;
}

export function canView(viewer: Viewer, submission: { authorId: string; visibility: string }) {
  if (submission.visibility === 'PUBLIC') return true;
  return viewer !== null && (viewer.role === 'ADMIN' || viewer.id === submission.authorId);
}
