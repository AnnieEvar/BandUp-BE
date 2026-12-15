import type { SubmissionVisibility } from '../../../generated/prisma/enums.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { findSectionView } from '../data-access/section.repository.js';
import {
  findFeed,
  findMine,
  findSubmissionById,
  insertSubmission,
  updateAnswers,
  updateSubmission,
  type FeedFilter,
  type SubmissionRow,
} from '../data-access/submission.repository.js';
import { canView, loadViewer, type Viewer } from './access.js';
import { countWords } from './word-count.js';

type WritingAnswer = { questionId: string; content: string };

export function toAuthor(author: SubmissionRow['author']) {
  return {
    id: author.id,
    displayName: author.displayName,
    avatarUrl: author.avatarUrl,
    active: author.status === 'ACTIVE' && author.deletedAt === null,
  };
}

function common(row: SubmissionRow) {
  const isDeleted = row.deletedAt !== null;
  const words = row.answers.map((answer) => answer.wordCount).filter((count) => count !== null);

  return {
    id: row.id,
    section: { id: row.section.id, skill: row.section.skill, part: row.section.part, category: row.section.category, title: row.section.title },
    author: isDeleted ? null : toAuthor(row.author),
    visibility: row.visibility,
    wordCount: isDeleted || words.length === 0 ? null : words.reduce((sum, count) => sum + count, 0),
    commentCount: row._count.comments,
    upvotes: row._count.votes,
    myVote: row.votes.length > 0,
    editedAt: row.editedAt,
    createdAt: row.createdAt,
  };
}

function toSummary(row: SubmissionRow) {
  const text = row.answers.find((answer) => answer.textContent)?.textContent ?? null;
  return { ...common(row), excerpt: text ? text.slice(0, 300) : null };
}

function toDetail(row: SubmissionRow, viewer: Viewer) {
  const isDeleted = row.deletedAt !== null;
  const isAuthor = viewer?.id === row.authorId;
  const isOpen = !isDeleted && row.section.status === 'ACTIVE';
  const isMember = viewer !== null && viewer.role !== 'ADMIN';

  return {
    ...common(row),
    deleted: isDeleted,
    durationSeconds: row.durationSeconds,
    answers: isDeleted
      ? []
      : row.answers.map((answer) => ({
          id: answer.id,
          question: answer.question,
          content: answer.textContent,
          wordCount: answer.wordCount,
        })),
    permissions: {
      canEdit: isAuthor && isOpen && row.section.skill === 'WRITING',
      canChangeVisibility: isAuthor && !isDeleted,
      canDelete: isAuthor && !isDeleted,
      canComment: isMember && isOpen,
      canVote: isMember && !isAuthor && isOpen,
    },
  };
}

export async function getVisible(id: string, viewer: Viewer) {
  const row = await findSubmissionById(id, viewer?.id ?? null);
  if (!row || !canView(viewer, row)) throw new AppError(404, 'NOT_FOUND', 'Submission not found');
  return row;
}

async function getOwnLive(id: string, userId: string) {
  const viewer = await loadViewer(userId);
  const row = await getVisible(id, viewer);
  if (row.authorId !== userId) throw new AppError(403, 'FORBIDDEN', 'Only the author can change this submission');
  if (row.deletedAt) throw new AppError(409, 'CONTENT_DELETED', 'The submission was deleted');
  return { row, viewer };
}

function checkWritingAnswers(questions: { id: string }[], answers: WritingAnswer[]) {
  const expected = questions.map((question) => question.id).sort();
  const given = answers.map((answer) => answer.questionId).sort();

  if (expected.length !== given.length || expected.some((id, index) => id !== given[index])) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [
      { path: 'answers', message: 'Send exactly one answer for every question of the section' },
    ]);
  }
}

export async function listFeed(filter: FeedFilter, sort: 'new' | 'top', page: number, pageSize: number, userId?: string) {
  const viewer = await loadViewer(userId);
  const { items, total } = await findFeed(filter, sort, viewer?.id ?? null, page, pageSize);
  return { items: items.map(toSummary), page, pageSize, total };
}

export async function listMine(userId: string, filter: Pick<FeedFilter, 'sectionId' | 'skill'>, page: number, pageSize: number) {
  const { items, total } = await findMine(userId, filter, page, pageSize);
  return { items: items.map(toSummary), page, pageSize, total };
}

export async function getSubmission(id: string, userId?: string) {
  const viewer = await loadViewer(userId);
  return toDetail(await getVisible(id, viewer), viewer);
}

export async function createSubmission(
  sectionId: string,
  userId: string,
  input: { visibility: SubmissionVisibility; durationSeconds: number; answers: WritingAnswer[] },
) {
  const viewer = await loadViewer(userId);
  if (!viewer?.displayName) {
    throw new AppError(422, 'DISPLAY_NAME_REQUIRED', 'Set a display name before posting');
  }

  const section = await findSectionView(sectionId);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Section not found');
  if (section.status !== 'ACTIVE') throw new AppError(409, 'SECTION_ARCHIVED', 'The section is archived');
  if (section.skill !== 'WRITING') {
    throw new AppError(422, 'SPEAKING_NOT_AVAILABLE', 'Speaking submissions are not available yet');
  }
  checkWritingAnswers(section.questions, input.answers);

  const id = await insertSubmission({
    sectionId,
    authorId: userId,
    visibility: input.visibility,
    durationSeconds: input.durationSeconds,
    answers: input.answers.map((answer) => ({
      questionId: answer.questionId,
      textContent: answer.content,
      wordCount: countWords(answer.content),
    })),
  });
  return getSubmission(id, userId);
}

export async function editSubmission(id: string, userId: string, answers: WritingAnswer[]) {
  const { row } = await getOwnLive(id, userId);
  if (row.section.skill !== 'WRITING') throw new AppError(422, 'NOT_EDITABLE', 'Speaking submissions cannot be edited');
  if (row.section.status !== 'ACTIVE') throw new AppError(409, 'SECTION_ARCHIVED', 'The section is archived');
  checkWritingAnswers(row.answers.map((answer) => answer.question), answers);

  await updateAnswers(
    id,
    answers.map((answer) => ({
      id: row.answers.find((existing) => existing.question.id === answer.questionId)!.id,
      textContent: answer.content,
      wordCount: countWords(answer.content),
    })),
  );
  return getSubmission(id, userId);
}

export async function changeVisibility(id: string, userId: string, visibility: SubmissionVisibility) {
  await getOwnLive(id, userId);
  await updateSubmission(id, { visibility });
  return getSubmission(id, userId);
}

export async function deleteSubmission(id: string, userId: string) {
  await getOwnLive(id, userId);
  await updateSubmission(id, { deletedAt: new Date() });
}
