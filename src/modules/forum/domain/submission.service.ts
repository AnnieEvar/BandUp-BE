import type { SubmissionVisibility } from '../../../generated/prisma/enums.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { checkSpeakingAudio, createListenUrl } from '../../media/domain/media.service.js';
import { findSectionView } from '../data-access/section.repository.js';
import {
  findPublicSubmissions,
  findSubmissionByIdempotencyKey,
  findSubmissionsByAuthor,
  findUsedAudioKeys,
  insertSubmission,
  updateAnswers,
  updateSubmission,
  type FeedFilter,
  type MineFilter,
  type SubmissionRow,
} from '../data-access/submission.repository.js';
import { getVisibleSubmission, loadViewer, type Viewer } from './access.js';
import { formatAuthor } from './author.js';
import { formatGrading } from './grading.service.js';
import { countWords } from './word-count.js';

type WritingAnswer = { questionId: string; content: string };
type AnswerInput = {
  questionId: string;
  content?: string;
  audioKey?: string;
  durationSeconds?: number;
  transcript?: string;
};

function formatSubmissionBase(row: SubmissionRow) {
  const isDeleted = row.deletedAt !== null;
  const words = row.answers.map((answer) => answer.wordCount).filter((count) => count !== null);

  return {
    id: row.id,
    section: { id: row.section.id, skill: row.section.skill, part: row.section.part, category: row.section.category, title: row.section.title },
    author: isDeleted ? null : formatAuthor(row.author),
    visibility: row.visibility,
    wordCount: isDeleted || words.length === 0 ? null : words.reduce((sum, count) => sum + count, 0),
    commentCount: row._count.comments,
    upvotes: row._count.votes,
    myVote: row.votes.length > 0,
    grading: row.grading ? { overallBand: Number(row.grading.overallBand), gradedAt: row.grading.createdAt } : null,
    editedAt: row.editedAt,
    createdAt: row.createdAt,
  };
}

function formatSubmissionSummary(row: SubmissionRow) {
  const text = row.section.skill === 'WRITING' ? row.answers[0]?.textContent ?? null : null;
  return { ...formatSubmissionBase(row), excerpt: text ? text.slice(0, 300) : null };
}

// Guests never get a link; a missing private bucket hides the audio instead of failing the page.
async function createListenUrlForViewer(key: string | null, viewer: Viewer) {
  if (!key || !viewer) return null;
  return createListenUrl(key).catch(() => null);
}

async function formatSubmissionDetail(row: SubmissionRow, viewer: Viewer) {
  const isDeleted = row.deletedAt !== null;
  const isAuthor = viewer?.id === row.authorId;
  const isOpen = !isDeleted && row.section.status === 'ACTIVE';
  const isMember = viewer !== null && viewer.role !== 'ADMIN';
  const isGraded = row.grading !== null;
  const isApprovedTeacher = viewer?.teacherStatus === 'APPROVED';

  return {
    ...formatSubmissionBase(row),
    grading: row.grading ? formatGrading(row.grading) : null,
    deleted: isDeleted,
    durationSeconds: row.durationSeconds,
    answers: isDeleted
      ? []
      : await Promise.all(
          row.answers.map(async (answer) => ({
            id: answer.id,
            question: answer.question,
            content: answer.textContent,
            wordCount: answer.wordCount,
            durationSeconds: answer.durationSeconds,
            audioUrl: await createListenUrlForViewer(answer.audioKey, viewer),
          })),
        ),
    permissions: {
      canEdit: isAuthor && isOpen && row.section.skill === 'WRITING' && !isGraded,
      canChangeVisibility: isAuthor && !isDeleted && !isGraded,
      canDelete: isAuthor && !isDeleted && !isGraded,
      canComment: isMember && isOpen,
      canVote: isMember && !isAuthor && isOpen,
      canGrade: isApprovedTeacher && isOpen && row.visibility === 'PUBLIC' && !isGraded,
      canEditGrading: isOpen && row.grading !== null && row.grading.teacherId === viewer?.id,
    },
  };
}

async function getOwnSubmissionForChange(id: string, userId: string) {
  const viewer = await loadViewer(userId);
  const row = await getVisibleSubmission(id, viewer);
  if (row.authorId !== userId) throw new AppError(403, 'FORBIDDEN', 'Only the author can change this submission');
  if (row.deletedAt) throw new AppError(409, 'CONTENT_DELETED', 'The submission was deleted');
  if (row.grading) throwLocked();
  return { row, viewer };
}

function throwLocked(): never {
  throw new AppError(409, 'SUBMISSION_LOCKED', 'A graded submission cannot be changed');
}

function throwInvalidAnswers(message: string): never {
  throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [{ path: 'answers', message }]);
}

function checkAnswersCoverQuestions(questions: { id: string }[], answers: { questionId: string }[]) {
  const expected = questions.map((question) => question.id).sort();
  const given = answers.map((answer) => answer.questionId).sort();

  if (expected.length !== given.length || expected.some((id, index) => id !== given[index])) {
    throwInvalidAnswers('Send exactly one answer for every question of the section');
  }
}

function buildWritingAnswers(answers: AnswerInput[]) {
  return answers.map((answer) => {
    if (!answer.content || answer.audioKey || answer.durationSeconds !== undefined || answer.transcript) {
      throwInvalidAnswers('A Writing answer has content only');
    }
    return { questionId: answer.questionId, textContent: answer.content, wordCount: countWords(answer.content), audioKey: null, durationSeconds: null };
  });
}

async function buildSpeakingAnswers(userId: string, answers: AnswerInput[]) {
  const rows = answers.map((answer) => {
    if (!answer.audioKey || answer.durationSeconds === undefined || answer.content) {
      throwInvalidAnswers('A Speaking answer has audioKey and durationSeconds (and an optional transcript)');
    }
    return { questionId: answer.questionId, textContent: answer.transcript ?? null, wordCount: null, audioKey: answer.audioKey, durationSeconds: answer.durationSeconds };
  });

  const keys = rows.map((row) => row.audioKey);
  if (new Set(keys).size !== keys.length) throwInvalidAnswers('Each recording can be used once');
  if ((await findUsedAudioKeys(keys)).length > 0) {
    throw new AppError(409, 'AUDIO_ALREADY_USED', 'A recording already belongs to another submission');
  }

  // Ask the storage before writing anything, so no database connection waits on the network.
  await checkSpeakingAudio(userId, keys.map((key, index) => ({ key, path: `answers.${index}.audioKey` })));
  return rows;
}

export async function listPublicSubmissions(filter: FeedFilter, sort: 'new' | 'top', page: number, pageSize: number, userId?: string) {
  const viewer = await loadViewer(userId);
  const { items, total } = await findPublicSubmissions(filter, sort, viewer?.id ?? null, page, pageSize);
  return { items: items.map(formatSubmissionSummary), page, pageSize, total };
}

export async function listMySubmissions(userId: string, filter: MineFilter, page: number, pageSize: number) {
  const { items, total } = await findSubmissionsByAuthor(userId, filter, page, pageSize);
  return { items: items.map(formatSubmissionSummary), page, pageSize, total };
}

export async function getSubmission(id: string, userId?: string) {
  const viewer = await loadViewer(userId);
  return formatSubmissionDetail(await getVisibleSubmission(id, viewer), viewer);
}

// A retry with the same idempotency key gets the first submission back (created: false).
async function findRetried(userId: string, sectionId: string, idempotencyKey: string | undefined) {
  if (!idempotencyKey) return null;
  const existing = await findSubmissionByIdempotencyKey(userId, idempotencyKey);
  if (!existing) return null;
  if (existing.sectionId !== sectionId) {
    throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for another section');
  }
  return { created: false, submission: await getSubmission(existing.id, userId) };
}

export async function createSubmission(
  sectionId: string,
  userId: string,
  input: { visibility: SubmissionVisibility; durationSeconds: number; answers: AnswerInput[] },
  idempotencyKey?: string,
) {
  // Checked first: on a retry the recordings already belong to the first submission.
  const retried = await findRetried(userId, sectionId, idempotencyKey);
  if (retried) return retried;

  const viewer = await loadViewer(userId);
  if (!viewer?.displayName) {
    throw new AppError(422, 'DISPLAY_NAME_REQUIRED', 'Set a display name before posting');
  }

  const section = await findSectionView(sectionId);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Section not found');
  if (section.status !== 'ACTIVE') throw new AppError(409, 'SECTION_ARCHIVED', 'The section is archived');
  checkAnswersCoverQuestions(section.questions, input.answers);

  const answers = section.skill === 'WRITING'
    ? buildWritingAnswers(input.answers)
    : await buildSpeakingAnswers(userId, input.answers);

  const id = await insertSubmission({
    sectionId,
    authorId: userId,
    visibility: input.visibility,
    durationSeconds: input.durationSeconds,
    idempotencyKey: idempotencyKey ?? null,
    answers,
  });
  // Two requests with the same key at the same moment: the second insert is skipped.
  if (!id) return (await findRetried(userId, sectionId, idempotencyKey))!;
  return { created: true, submission: await getSubmission(id, userId) };
}

export async function editSubmission(id: string, userId: string, answers: WritingAnswer[]) {
  const { row } = await getOwnSubmissionForChange(id, userId);
  if (row.section.skill !== 'WRITING') throw new AppError(422, 'NOT_EDITABLE', 'Speaking submissions cannot be edited');
  if (row.section.status !== 'ACTIVE') throw new AppError(409, 'SECTION_ARCHIVED', 'The section is archived');
  checkAnswersCoverQuestions(row.answers.map((answer) => answer.question), answers);

  const updated = await updateAnswers(
    id,
    answers.map((answer) => ({
      id: row.answers.find((existing) => existing.question.id === answer.questionId)!.id,
      textContent: answer.content,
      wordCount: countWords(answer.content),
    })),
  );
  if (!updated) throwLocked();
  return getSubmission(id, userId);
}

export async function changeVisibility(id: string, userId: string, visibility: SubmissionVisibility) {
  await getOwnSubmissionForChange(id, userId);
  if (!await updateSubmission(id, { visibility })) throwLocked();
  return getSubmission(id, userId);
}

export async function deleteSubmission(id: string, userId: string) {
  await getOwnSubmissionForChange(id, userId);
  if (!await updateSubmission(id, { deletedAt: new Date() })) throwLocked();
}
