import { AppError } from '../../../shared/errors/app-error.js';
import { addVote, countVotes, removeVote } from '../data-access/vote.repository.js';
import { loadViewer } from './access.js';
import { checkCanTakePart, getOpenSubmission, getVisibleComment } from './comment.service.js';

function checkNotOwn(authorId: string, userId: string) {
  if (authorId === userId) throw new AppError(403, 'FORBIDDEN', 'You cannot vote for your own post');
}

export async function voteSubmission(submissionId: string, userId: string, on: boolean) {
  const viewer = checkCanTakePart(await loadViewer(userId));
  const submission = await getOpenSubmission(submissionId, viewer);
  checkNotOwn(submission.authorId, userId);

  const target = { submissionId };
  await (on ? addVote(userId, target) : removeVote(userId, target));
  return countVotes(userId, target);
}

export async function voteComment(commentId: string, userId: string, on: boolean) {
  const viewer = checkCanTakePart(await loadViewer(userId));
  const { comment, submission } = await getVisibleComment(commentId, viewer);
  await getOpenSubmission(submission.id, viewer);
  if (comment.deletedAt) throw new AppError(409, 'CONTENT_DELETED', 'The comment was deleted');
  checkNotOwn(comment.authorId, userId);

  const target = { commentId };
  await (on ? addVote(userId, target) : removeVote(userId, target));
  return countVotes(userId, target);
}
