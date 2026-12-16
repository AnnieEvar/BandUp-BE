import { AppError } from '../../../shared/errors/app-error.js';
import {
  findAnswerSubmissionId,
  findCommentById,
  findComments,
  insertComment,
  updateComment,
  type CommentRow,
} from '../data-access/comment.repository.js';
import { ensureCanParticipate, getOpenSubmission, getVisibleComment, getVisibleSubmission, loadViewer } from './access.js';
import { formatAuthor } from './author.js';

function formatComment(row: CommentRow) {
  const isDeleted = row.deletedAt !== null;
  return {
    id: row.id,
    submissionId: row.submissionId,
    parentId: row.parentId,
    answerId: row.answerId,
    author: isDeleted ? null : formatAuthor(row.author),
    content: isDeleted ? null : row.content,
    deleted: isDeleted,
    upvotes: row._count.votes,
    myVote: row.votes.length > 0,
    editedAt: row.editedAt,
    createdAt: row.createdAt,
  };
}

function throwInvalidField(path: string, message: string): never {
  throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [{ path, message }]);
}

export async function listComments(submissionId: string, userId?: string) {
  const viewer = await loadViewer(userId);
  await getVisibleSubmission(submissionId, viewer);
  const rows = await findComments(submissionId, viewer?.id ?? null);
  return { items: rows.map(formatComment) };
}

export async function createComment(
  submissionId: string,
  userId: string,
  input: { content: string; parentId?: string; answerId?: string },
) {
  const viewer = ensureCanParticipate(await loadViewer(userId));
  if (!viewer.displayName) throw new AppError(422, 'DISPLAY_NAME_REQUIRED', 'Set a display name before posting');
  await getOpenSubmission(submissionId, viewer);

  if (input.parentId) {
    const parent = await findCommentById(input.parentId, null);
    if (!parent || parent.submissionId !== submissionId) throwInvalidField('parentId', 'Must be a comment of this submission');
    if (parent.deletedAt) throw new AppError(409, 'CONTENT_DELETED', 'You cannot reply to a deleted comment');
  }
  if (input.answerId) {
    const answer = await findAnswerSubmissionId(input.answerId);
    if (answer?.submissionId !== submissionId) throwInvalidField('answerId', 'Must be an answer of this submission');
  }

  const id = await insertComment({ submissionId, authorId: viewer.id, ...input });
  return formatComment((await findCommentById(id, viewer.id))!);
}

async function getOwnLiveComment(id: string, userId: string) {
  const viewer = await loadViewer(userId);
  const { comment, submission } = await getVisibleComment(id, viewer);
  if (comment.authorId !== userId) throw new AppError(403, 'FORBIDDEN', 'Only the author can change this comment');
  if (comment.deletedAt) throw new AppError(409, 'CONTENT_DELETED', 'The comment was deleted');
  return { submission };
}

export async function editComment(id: string, userId: string, content: string) {
  const { submission } = await getOwnLiveComment(id, userId);
  if (submission.section.status !== 'ACTIVE') throw new AppError(409, 'SECTION_ARCHIVED', 'The section is archived');

  await updateComment(id, { content, editedAt: new Date() });
  return formatComment((await findCommentById(id, userId))!);
}

export async function deleteComment(id: string, userId: string) {
  await getOwnLiveComment(id, userId);
  await updateComment(id, { deletedAt: new Date() });
}
