import { env } from '../../../config/env.js';
import type { ForumSkill } from '../../../generated/prisma/enums.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { escapeHtml, mailer, type MailMessage } from '../../../shared/mail/mailer.js';
import {
  findGradingOfSubmission,
  findGradingsOfTeacher,
  findQueue,
  findSubmissionAuthor,
  insertGrading,
  updateGrading,
  type Criteria,
  type GradingRow,
  type QueueFilter,
} from '../data-access/grading.repository.js';
import { getOpenSubmission, loadViewer } from './access.js';
import { formatAuthor } from './author.js';

const hoursPerUpvote = 12;
const maxCountedUpvotes = 5;

type WritingScores = { taskResponse: number; coherenceCohesion: number; lexicalResource: number; grammaticalRange: number };
type SpeakingScores = { fluencyCoherence: number; lexicalResource: number; grammaticalRange: number; pronunciation: number };
type Scores = WritingScores | SpeakingScores;
type GradingInput = { scores: Scores; feedback: string };

// The IELTS rule: the mean of four whole bands goes to the nearest half band, and .25 / .75 go up.
export function overallBandOf(bands: number[]) {
  const mean = bands.reduce((sum, band) => sum + band, 0) / bands.length;
  return Math.round(mean * 2) / 2;
}

function criteriaFor(skill: ForumSkill, scores: Scores): Criteria {
  if (skill === 'WRITING' && 'taskResponse' in scores) {
    return { ...scores, fluencyCoherence: null, pronunciation: null };
  }
  if (skill === 'SPEAKING' && 'fluencyCoherence' in scores) {
    return { ...scores, taskResponse: null, coherenceCohesion: null };
  }
  const expected = skill === 'WRITING'
    ? 'taskResponse, coherenceCohesion, lexicalResource, grammaticalRange'
    : 'fluencyCoherence, lexicalResource, grammaticalRange, pronunciation';
  throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [{ path: 'scores', message: `${skill} is graded on ${expected}` }]);
}

function bandsOf(criteria: Criteria) {
  return [criteria.taskResponse, criteria.coherenceCohesion, criteria.fluencyCoherence, criteria.pronunciation, criteria.lexicalResource, criteria.grammaticalRange]
    .filter((band) => band !== null);
}

export function formatGrading(row: GradingRow) {
  const scores = row.skill === 'WRITING'
    ? { taskResponse: row.taskResponse!, coherenceCohesion: row.coherenceCohesion!, lexicalResource: row.lexicalResource, grammaticalRange: row.grammaticalRange }
    : { fluencyCoherence: row.fluencyCoherence!, lexicalResource: row.lexicalResource, grammaticalRange: row.grammaticalRange, pronunciation: row.pronunciation! };

  return {
    id: row.id,
    skill: row.skill,
    scores,
    overallBand: Number(row.overallBand),
    feedback: row.feedback,
    teacher: { ...formatAuthor(row.teacher), verified: row.teacher.teacherVerifiedAt !== null },
    createdAt: row.createdAt,
    editedAt: row.editedAt,
  };
}

export async function gradeSubmission(submissionId: string, teacherId: string, input: GradingInput & { submissionEditedAt: Date | null }) {
  const submission = await getOpenSubmission(submissionId, await loadViewer(teacherId));
  if (submission.grading) throw new AppError(409, 'ALREADY_GRADED', 'This submission has already been graded');

  const criteria = criteriaFor(submission.section.skill, input.scores);
  const result = await insertGrading(submissionId, teacherId, input.submissionEditedAt, {
    skill: submission.section.skill,
    criteria,
    overallBand: overallBandOf(bandsOf(criteria)),
    feedback: input.feedback,
  });

  if (result === 'ALREADY_GRADED') throw new AppError(409, 'ALREADY_GRADED', 'This submission has already been graded');
  if (result === 'SUBMISSION_CHANGED') {
    await getOpenSubmission(submissionId, await loadViewer(teacherId));
    throw new AppError(409, 'SUBMISSION_CHANGED', 'The submission changed after you opened it; reload it and grade again');
  }

  return notifyAndFormat(submissionId, false);
}

export async function editGrading(submissionId: string, teacherId: string, input: GradingInput) {
  const submission = await getOpenSubmission(submissionId, await loadViewer(teacherId));
  if (!submission.grading) throw new AppError(404, 'NOT_FOUND', 'This submission has no grading');
  if (submission.grading.teacherId !== teacherId) throw new AppError(403, 'FORBIDDEN', 'Only the teacher who graded it can change the grading');

  const criteria = criteriaFor(submission.section.skill, input.scores);
  await updateGrading(submission.grading.id, { criteria, overallBand: overallBandOf(bandsOf(criteria)), feedback: input.feedback });

  return notifyAndFormat(submissionId, true);
}

async function notifyAndFormat(submissionId: string, isUpdate: boolean) {
  const grading = formatGrading((await findGradingOfSubmission(submissionId))!);
  const author = await findSubmissionAuthor(submissionId);

  if (author && author.status === 'ACTIVE' && author.deletedAt === null) {
    const message = gradingEmail(author.email, submissionId, author.sectionTitle, grading.teacher.displayName, grading.overallBand, isUpdate);
    void mailer.send(message).catch((error: unknown) => {
      console.error('Grading email failed', error);
    });
  }

  return grading;
}

function gradingEmail(to: string, submissionId: string, sectionTitle: string, teacherName: string | null, overallBand: number, isUpdate: boolean): MailMessage {
  const link = `${env.mail.appUrl}/forum/post/${submissionId}`;
  const teacher = teacherName ?? 'Giáo viên';
  const band = overallBand.toFixed(1);
  const news = isUpdate
    ? `${teacher} đã cập nhật điểm bài "${sectionTitle}" của bạn: overall ${band}.`
    : `${teacher} đã chấm bài "${sectionTitle}" của bạn: overall ${band}.`;

  return {
    to,
    subject: isUpdate ? `Điểm bài "${sectionTitle}" đã được cập nhật` : `Bài "${sectionTitle}" đã được chấm`,
    text: ['Xin chào,', '', news, 'Xem điểm từng tiêu chí và nhận xét tại:', link, '', 'BandUp'].join('\n'),
    html: `<p>Xin chào,</p>
<p>${escapeHtml(news)}</p>
<p><a href="${link}">Xem điểm và nhận xét</a></p>
<p>BandUp</p>`,
  };
}

function waitingHoursSince(date: Date) {
  return Math.floor((Date.now() - date.getTime()) / 3_600_000);
}

export async function listGradingQueue(filter: QueueFilter, sort: 'priority' | 'oldest', page: number, pageSize: number) {
  const { items, total } = await findQueue(filter, { sort, hoursPerUpvote, maxCountedUpvotes }, page, pageSize);

  return {
    items: items.map((row) => {
      const waitingHours = waitingHoursSince(row.createdAt);
      const words = row.answers.map((answer) => answer.wordCount).filter((count) => count !== null);
      const seconds = row.answers.map((answer) => answer.durationSeconds).filter((value) => value !== null);
      return {
        submissionId: row.id,
        section: row.section,
        author: formatAuthor(row.author),
        createdAt: row.createdAt,
        waitingHours,
        upvotes: row.upvotes,
        priority: waitingHours + hoursPerUpvote * Math.min(row.upvotes, maxCountedUpvotes),
        wordCount: words.length > 0 ? words.reduce((sum, count) => sum + count, 0) : null,
        recordingSeconds: seconds.length > 0 ? seconds.reduce((sum, value) => sum + value, 0) : null,
      };
    }),
    page,
    pageSize,
    total,
  };
}

export async function listMyGradings(teacherId: string, page: number, pageSize: number) {
  const { items, total, gradedThisWeek } = await findGradingsOfTeacher(teacherId, page, pageSize);

  return {
    items: items.map((row) => ({
      submissionId: row.submission.id,
      section: row.submission.section,
      author: formatAuthor(row.submission.author),
      overallBand: Number(row.overallBand),
      createdAt: row.createdAt,
      editedAt: row.editedAt,
    })),
    page,
    pageSize,
    total,
    gradedThisWeek,
  };
}
