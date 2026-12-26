import type { UserRole } from '../../../generated/prisma/enums.js';
import type { TeacherStatus } from '../../user/domain/dto/user-profile.dto.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { findActiveUser } from '../../user/domain/user.service.js';
import { findCommentById } from '../data-access/comment.repository.js';
import { findSubmissionById } from '../data-access/submission.repository.js';

export type Viewer = { id: string; role: UserRole; displayName: string | null; teacherStatus: TeacherStatus | null } | null;

export async function loadViewer(userId: string | undefined): Promise<Viewer> {
  if (!userId) return null;
  const user = await findActiveUser(userId);
  return user ? { id: user.id, role: user.role, displayName: user.displayName, teacherStatus: user.teacherStatus } : null;
}

export function canView(viewer: Viewer, submission: { authorId: string; visibility: string }) {
  if (submission.visibility === 'PUBLIC') return true;
  return viewer !== null && (viewer.role === 'ADMIN' || viewer.id === submission.authorId);
}

export async function getVisibleSubmission(id: string, viewer: Viewer) {
  const submission = await findSubmissionById(id, viewer?.id ?? null);
  if (!submission || !canView(viewer, submission)) throw new AppError(404, 'NOT_FOUND', 'Submission not found');
  return submission;
}

export async function getOpenSubmission(id: string, viewer: Viewer) {
  const submission = await getVisibleSubmission(id, viewer);
  if (submission.deletedAt) throw new AppError(409, 'CONTENT_DELETED', 'The submission was deleted');
  if (submission.section.status !== 'ACTIVE') throw new AppError(409, 'SECTION_ARCHIVED', 'The section is archived');
  return submission;
}

export async function getVisibleComment(id: string, viewer: Viewer) {
  const comment = await findCommentById(id, viewer?.id ?? null);
  if (!comment) throw new AppError(404, 'NOT_FOUND', 'Comment not found');
  const submission = await getVisibleSubmission(comment.submissionId, viewer);
  return { comment, submission };
}

export function ensureCanParticipate(viewer: Viewer) {
  if (!viewer) throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
  if (viewer.role === 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Admins only read the forum');
  return viewer;
}
