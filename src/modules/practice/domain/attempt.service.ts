import type { PracticeSkill } from '../../../generated/prisma/enums.js';
import { AppError, type ErrorDetail } from '../../../shared/errors/app-error.js';
import { countQuestion } from '../../question-bank/domain/practice-rules.js';
import {
  createAttempt,
  findActiveAttempts,
  findAnswersWithQuestions,
  findQuestionsOfTargets,
  findSubmittedAttemptsOfSkill,
  findAttemptById,
  findHistory,
  replaceAnnotations,
  saveSubmission,
  type AnnotationInput,
  type HistoryFilter,
  type SubmissionResult,
} from '../data-access/attempt.repository.js';
import { findSectionContent, findTestContent } from '../data-access/catalog.repository.js';
import { answerSchemaFor } from './answer-types.js';
import { gradeAnswer, timeLimits, toBand } from './scoring.js';

type ContentQuestion = { id: string; content: string; questionData: unknown; answerData: unknown; explanation: string | null };
type ContentGroup = {
  id: string;
  questionType: string;
  instruction: string;
  content: unknown;
  imageUrl: string | null;
  sharedOptions: unknown;
  questions: ContentQuestion[];
};
type ContentSection = {
  id: string;
  title: string;
  skill: PracticeSkill;
  sectionOrder: number | null;
  contentText: string | null;
  audioUrl: string | null;
  transcript: string | null;
  groups: ContentGroup[];
};
type Target = { skill: PracticeSkill; visible: boolean; sections: ContentSection[] };
type AttemptTarget = { practiceTestId: string | null; sectionId: string | null };
type SavedAnswer = { answerData: unknown; score: number };
type StartBody = { practiceTestId: string; timeLimitMinutes?: number } | { sectionId: string };
type SubmitBody = { answers: { questionId: string; answer: unknown }[]; annotations: AnnotationInput[] };

function invalid(details: ErrorDetail[]) {
  return new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', details);
}

function toNumber(band: unknown) {
  return band === null ? null : Number(band);
}

function secondsBetween(start: Date, end: Date) {
  return Math.round((end.getTime() - start.getTime()) / 1000);
}

async function loadTarget(attempt: AttemptTarget): Promise<Target | null> {
  if (attempt.practiceTestId) {
    const test = await findTestContent(attempt.practiceTestId);
    if (!test) return null;
    return { skill: test.skill, visible: test.status === 'ACTIVE' && !test.deletedAt, sections: test.sections };
  }

  const section = await findSectionContent(attempt.sectionId!);
  if (!section) return null;
  return { skill: section.skill, visible: section.status === 'ACTIVE' && !section.deletedAt, sections: [section] };
}

// Question numbers run continuously across parts; a question worth 2 takes two numbers (14–15).
function toContent(sections: ContentSection[], review?: Map<string, SavedAnswer>) {
  let number = 1;

  return {
    sections: sections.map((section) => ({
      id: section.id,
      part: section.sectionOrder,
      skill: section.skill,
      title: section.title,
      contentText: section.contentText,
      audioUrl: section.audioUrl,
      ...(review ? { transcript: section.transcript } : {}),
      groups: section.groups.map((group) => ({
        id: group.id,
        questionType: group.questionType,
        instruction: group.instruction,
        content: group.content,
        imageUrl: group.imageUrl,
        sharedOptions: group.sharedOptions,
        questions: group.questions.map((question) => {
          const units = countQuestion(group.questionType, question);
          const item = { id: question.id, number, units, content: question.content, questionData: question.questionData };
          number += units;

          if (!review) return item;
          const saved = review.get(question.id);
          return {
            ...item,
            answerData: question.answerData,
            explanation: question.explanation,
            yourAnswer: saved?.answerData ?? null,
            score: saved?.score ?? 0,
          };
        }),
      })),
    })),
  };
}

function deadlineOf(attempt: { startedAt: Date; timeLimitMinutes: number | null }) {
  return attempt.timeLimitMinutes
    ? new Date(attempt.startedAt.getTime() + attempt.timeLimitMinutes * 60_000)
    : null;
}

function inProgressView(
  attempt: { id: string; practiceTestId: string | null; sectionId: string | null; startedAt: Date; timeLimitMinutes: number | null },
  sections: ContentSection[],
) {
  return {
    id: attempt.id,
    status: 'IN_PROGRESS' as const,
    mode: attempt.practiceTestId ? 'TEST' : 'SECTION',
    practiceTestId: attempt.practiceTestId,
    sectionId: attempt.sectionId,
    startedAt: attempt.startedAt,
    timeLimitMinutes: attempt.timeLimitMinutes,
    deadlineAt: deadlineOf(attempt),
    content: toContent(sections),
  };
}

function checkAnnotationSections(annotations: AnnotationInput[], sections: ContentSection[], prefix: string) {
  const sectionIds = new Set(sections.map((section) => section.id));
  const errors: ErrorDetail[] = [];

  annotations.forEach((annotation, index) => {
    if (!sectionIds.has(annotation.sectionId)) {
      errors.push({ path: `${prefix}.${index}.sectionId`, message: 'Section is not part of this attempt' });
    }
  });

  return errors;
}

async function findOwnAttempt(userId: string, attemptId: string) {
  const attempt = await findAttemptById(attemptId);
  if (!attempt || attempt.userId !== userId) throw new AppError(404, 'NOT_FOUND', 'Attempt not found');
  return attempt;
}

export async function startAttempt(userId: string, body: StartBody) {
  if ('practiceTestId' in body) {
    const target = await loadTarget({ practiceTestId: body.practiceTestId, sectionId: null });
    if (!target?.visible) throw new AppError(404, 'NOT_FOUND', 'Practice test not found');

    const limit = timeLimits[target.skill];
    const minutes = body.timeLimitMinutes ?? limit.default;
    if (minutes < limit.min || minutes > limit.max || minutes % limit.step !== 0) {
      throw invalid([{ path: 'timeLimitMinutes', message: `Must be ${limit.min}-${limit.max} in steps of ${limit.step}` }]);
    }

    const attempt = await createAttempt(userId, { practiceTestId: body.practiceTestId }, minutes);
    return inProgressView(attempt, target.sections);
  }

  const target = await loadTarget({ practiceTestId: null, sectionId: body.sectionId });
  if (!target?.visible) throw new AppError(404, 'NOT_FOUND', 'Section not found');

  const attempt = await createAttempt(userId, { sectionId: body.sectionId }, null);
  return inProgressView(attempt, target.sections);
}

export async function getAttempt(userId: string, attemptId: string) {
  const attempt = await findOwnAttempt(userId, attemptId);
  const target = await loadTarget(attempt);
  const sections = target?.sections ?? [];

  if (attempt.status === 'IN_PROGRESS') return inProgressView(attempt, sections);

  const review = new Map(attempt.answers.map((answer) => [answer.questionId, answer]));
  return {
    id: attempt.id,
    status: attempt.status,
    mode: attempt.practiceTestId ? 'TEST' : 'SECTION',
    practiceTestId: attempt.practiceTestId,
    sectionId: attempt.sectionId,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    durationSeconds: secondsBetween(attempt.startedAt, attempt.submittedAt!),
    timeLimitMinutes: attempt.timeLimitMinutes,
    score: attempt.score,
    maxScore: attempt.maxScore,
    band: toNumber(attempt.band),
    content: toContent(sections, review),
    annotations: attempt.annotations,
  };
}

export async function submitAttempt(userId: string, attemptId: string, body: SubmitBody) {
  const attempt = await findOwnAttempt(userId, attemptId);
  if (attempt.status === 'SUBMITTED') throw new AppError(409, 'ATTEMPT_SUBMITTED', 'Attempt was already submitted');

  const target = await loadTarget(attempt);
  if (!target) throw new AppError(404, 'NOT_FOUND', 'Attempt content not found');

  const questions = new Map<string, ContentQuestion & { questionType: string }>();
  let maxScore = 0;
  for (const section of target.sections) {
    for (const group of section.groups) {
      for (const question of group.questions) {
        maxScore += countQuestion(group.questionType, question);
        questions.set(question.id, { ...question, questionType: group.questionType });
      }
    }
  }

  const errors: ErrorDetail[] = [];
  const answered = new Set<string>();
  const answers: SubmissionResult['answers'] = [];

  body.answers.forEach(({ questionId, answer }, index) => {
    const path = `answers.${index}`;
    const question = questions.get(questionId);

    if (!question) {
      errors.push({ path: `${path}.questionId`, message: 'Question is not part of this attempt' });
      return;
    }
    if (answered.has(questionId)) {
      errors.push({ path: `${path}.questionId`, message: 'Question is answered more than once' });
      return;
    }
    answered.add(questionId);

    const parsed = answerSchemaFor(question.questionType, question).safeParse(answer);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({ path: [path, 'answer', ...issue.path].join('.'), message: issue.message });
      }
      return;
    }

    answers.push({ questionId, answerData: parsed.data, score: gradeAnswer(question.answerData, parsed.data) });
  });

  errors.push(...checkAnnotationSections(body.annotations, target.sections, 'annotations'));
  if (errors.length > 0) throw invalid(errors);

  const score = answers.reduce((sum, answer) => sum + answer.score, 0);
  const band = attempt.practiceTestId ? toBand(target.skill, score) : null;

  await saveSubmission(attempt.id, { score, maxScore, band, answers }, body.annotations);
  return getAttempt(userId, attemptId);
}

export async function editAnnotations(userId: string, attemptId: string, annotations: AnnotationInput[]) {
  const attempt = await findOwnAttempt(userId, attemptId);
  if (attempt.status === 'IN_PROGRESS') {
    throw new AppError(409, 'ATTEMPT_IN_PROGRESS', 'Submit the attempt first; annotations are sent with the submission');
  }

  const target = await loadTarget(attempt);
  const errors = checkAnnotationSections(annotations, target?.sections ?? [], 'annotations');
  if (errors.length > 0) throw invalid(errors);

  return { annotations: await replaceAnnotations(attempt.id, annotations) };
}

type TargetRow = {
  practiceTest: { id: string; title: string; skill: PracticeSkill } | null;
  section: { id: string; title: string; skill: PracticeSkill; sectionOrder: number | null; practiceTest: { title: string } | null } | null;
};

function describeTarget(row: TargetRow) {
  if (row.practiceTest) {
    const test = row.practiceTest;
    return { mode: 'TEST', skill: test.skill, target: { id: test.id, title: test.title, part: null, practiceTestTitle: null } };
  }

  const section = row.section!;
  return {
    mode: 'SECTION',
    skill: section.skill,
    target: { id: section.id, title: section.title, part: section.sectionOrder, practiceTestTitle: section.practiceTest?.title ?? null },
  };
}

type QuestionForCount = { questionData: unknown; answerData: unknown; group: { questionType: string } };

const unitsOf = (question: QuestionForCount) => countQuestion(question.group.questionType, question);

async function answeredUnitsByAttempt(attemptIds: string[]) {
  const answers = await findAnswersWithQuestions(attemptIds);
  const units = new Map<string, number>();
  for (const answer of answers) {
    units.set(answer.attemptId, (units.get(answer.attemptId) ?? 0) + unitsOf(answer.question));
  }
  return units;
}

export async function listAttempts(userId: string, filter: HistoryFilter, page: number, pageSize: number) {
  const { items, total } = await findHistory(userId, filter, page, pageSize);
  const answeredUnits = await answeredUnitsByAttempt(items.map((item) => item.id));

  return {
    items: items.map((item) => {
      const answered = answeredUnits.get(item.id) ?? 0;
      return {
        id: item.id,
        ...describeTarget(item),
        score: item.score,
        maxScore: item.maxScore,
        band: toNumber(item.band),
        correct: item.score!,
        incorrect: answered - item.score!,
        unanswered: item.maxScore! - answered,
        durationSeconds: secondsBetween(item.startedAt, item.submittedAt!),
        submittedAt: item.submittedAt,
      };
    }),
    page,
    pageSize,
    total,
  };
}

type Tally = { total: number; correct: number; incorrect: number; unanswered: number };

function addToTally<Key>(tallies: Map<Key, Tally>, key: Key, units: number, score: number | undefined) {
  const tally = tallies.get(key) ?? { total: 0, correct: 0, incorrect: 0, unanswered: 0 };
  tally.total += units;
  if (score === undefined) {
    tally.unanswered += units;
  } else {
    tally.correct += score;
    tally.incorrect += units - score;
  }
  tallies.set(key, tally);
}

const nullsLast = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity);

const withAccuracy = (tally: Tally) => ({
  ...tally,
  accuracy: tally.total === 0 ? null : Math.round((tally.correct / tally.total) * 1000) / 1000,
});

export async function analyseAttempts(userId: string, skill: PracticeSkill) {
  const attempts = await findSubmittedAttemptsOfSkill(userId, skill);
  const testIds = attempts.flatMap((attempt) => attempt.practiceTestId ?? []);
  const sectionIds = attempts.flatMap((attempt) => attempt.sectionId ?? []);
  const questions = await findQuestionsOfTargets(testIds, sectionIds);
  const answers = await findAnswersWithQuestions(attempts.map((attempt) => attempt.id));
  const scoreOf = new Map(answers.map((answer) => [`${answer.attemptId}:${answer.questionId}`, answer.score]));

  const byType = new Map<string, Tally>();
  const byPart = new Map<number | null, Tally>();

  for (const attempt of attempts) {
    const targetQuestions = questions.filter((question) => attempt.practiceTestId
      ? question.group.section.practiceTestId === attempt.practiceTestId
      : question.group.section.id === attempt.sectionId);

    for (const question of targetQuestions) {
      const units = unitsOf(question);
      const score = scoreOf.get(`${attempt.id}:${question.id}`);
      addToTally(byType, question.group.questionType, units, score);
      addToTally(byPart, question.group.section.sectionOrder, units, score);
    }
  }

  const questionTypes = [...byType].map(([questionType, tally]) => ({ questionType, ...withAccuracy(tally) }))
    .sort((a, b) => nullsLast(a.accuracy, b.accuracy));
  const parts = [...byPart].map(([part, tally]) => ({ part, ...withAccuracy(tally) }))
    .sort((a, b) => nullsLast(a.part, b.part));

  return { skill, attempts: attempts.length, questionTypes, parts };
}

export async function listActiveAttempts(userId: string) {
  const rows = await findActiveAttempts(userId);

  return {
    items: rows.map((row) => ({
      id: row.id,
      ...describeTarget(row),
      startedAt: row.startedAt,
      timeLimitMinutes: row.timeLimitMinutes,
      deadlineAt: deadlineOf(row),
    })),
  };
}
