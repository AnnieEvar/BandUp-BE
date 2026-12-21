import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { AnnotationType, PracticeSkill } from '../../../generated/prisma/enums.js';

export type Target = { practiceTestId: string } | { sectionId: string };
export type HistoryFilter = {
  skill?: PracticeSkill;
  mode?: 'TEST' | 'SECTION';
  q?: string;
  practiceTestId?: string;
  sectionId?: string;
};

export type AnnotationInput = {
  sectionId: string;
  type: AnnotationType;
  selectedText: string;
  content?: string;
  anchor: { startXPath: string; startOffset: number; endXPath: string; endOffset: number };
};

export type SubmissionResult = {
  score: number;
  maxScore: number;
  band: number | null;
  answers: { questionId: string; answerData: Prisma.InputJsonValue; score: number }[];
};

const annotationSelect = {
  id: true,
  sectionId: true,
  type: true,
  selectedText: true,
  content: true,
  anchor: true,
  createdAt: true,
} as const;

// The test or section an attempt is for, as shown in lists.
const targetSelect = {
  practiceTest: { select: { id: true, title: true, skill: true } },
  section: {
    select: { id: true, title: true, skill: true, sectionOrder: true, practiceTest: { select: { title: true } } },
  },
} as const;

function annotationRows(attemptId: string, annotations: AnnotationInput[]) {
  return annotations.map((annotation) => ({
    attemptId,
    sectionId: annotation.sectionId,
    type: annotation.type,
    selectedText: annotation.selectedText,
    content: annotation.content ?? null,
    anchor: annotation.anchor,
  }));
}

export async function createAttempt(userId: string, target: Target, timeLimitMinutes: number | null) {
  const [, attempt] = await prisma.$transaction([
    prisma.practiceAttempt.deleteMany({ where: { userId, status: 'IN_PROGRESS', ...target } }),
    prisma.practiceAttempt.create({ data: { userId, ...target, timeLimitMinutes } }),
  ]);
  return attempt;
}

export async function findAttemptById(id: string) {
  return prisma.practiceAttempt.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      practiceTestId: true,
      sectionId: true,
      status: true,
      timeLimitMinutes: true,
      startedAt: true,
      submittedAt: true,
      score: true,
      maxScore: true,
      band: true,
      answers: { select: { questionId: true, answerData: true, score: true } },
      annotations: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: annotationSelect },
    },
  });
}

export async function saveSubmission(attemptId: string, result: SubmissionResult, annotations: AnnotationInput[]) {
  return prisma.$transaction([
    prisma.practiceAttempt.update({
      where: { id: attemptId, status: 'IN_PROGRESS' },
      data: {
        status: 'SUBMITTED',
        submittedAt: new Date(),
        score: result.score,
        maxScore: result.maxScore,
        band: result.band,
      },
    }),
    prisma.practiceAnswer.createMany({
      data: result.answers.map((answer) => ({ attemptId, ...answer })),
    }),
    prisma.practiceAnnotation.createMany({ data: annotationRows(attemptId, annotations) }),
  ]);
}

export type RegradeResult = {
  attemptId: string;
  score: number;
  maxScore: number;
  band: number | null;
  answers: { id: string; score: number }[];
};

export async function findSubmittedAttempts(practiceTestId: string | null, sectionIds: string[]) {
  const targets: Prisma.PracticeAttemptWhereInput[] = [{ sectionId: { in: sectionIds } }];
  if (practiceTestId) targets.push({ practiceTestId });

  return prisma.practiceAttempt.findMany({
    where: { status: 'SUBMITTED', OR: targets },
    select: {
      id: true,
      practiceTestId: true,
      sectionId: true,
      score: true,
      maxScore: true,
      answers: { select: { id: true, questionId: true, answerData: true, score: true } },
    },
  });
}

export async function saveRegrade(results: RegradeResult[]) {
  return prisma.$transaction(
    results.flatMap((result) => [
      prisma.practiceAttempt.update({
        where: { id: result.attemptId },
        data: { score: result.score, maxScore: result.maxScore, band: result.band },
      }),
      ...result.answers.map((answer) =>
        prisma.practiceAnswer.update({ where: { id: answer.id }, data: { score: answer.score } }),
      ),
    ]),
  );
}

export async function replaceAnnotations(attemptId: string, annotations: AnnotationInput[]) {
  await prisma.$transaction([
    prisma.practiceAnnotation.deleteMany({ where: { attemptId } }),
    prisma.practiceAnnotation.createMany({ data: annotationRows(attemptId, annotations) }),
  ]);
  return prisma.practiceAnnotation.findMany({
    where: { attemptId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: annotationSelect,
  });
}

export async function findHistory(userId: string, filter: HistoryFilter, page: number, pageSize: number) {
  const conditions: Prisma.PracticeAttemptWhereInput[] = [{ userId, status: 'SUBMITTED' }];
  if (filter.mode === 'TEST') conditions.push({ practiceTestId: { not: null } });
  if (filter.mode === 'SECTION') conditions.push({ sectionId: { not: null } });
  if (filter.practiceTestId) conditions.push({ practiceTestId: filter.practiceTestId });
  if (filter.sectionId) conditions.push({ sectionId: filter.sectionId });
  if (filter.skill) {
    conditions.push({ OR: [{ practiceTest: { skill: filter.skill } }, { section: { skill: filter.skill } }] });
  }
  if (filter.q) {
    const title = { contains: filter.q, mode: 'insensitive' } as const;
    conditions.push({
      OR: [{ practiceTest: { title } }, { section: { title } }, { section: { practiceTest: { title } } }],
    });
  }
  const where: Prisma.PracticeAttemptWhereInput = { AND: conditions };

  const items = await prisma.practiceAttempt.findMany({
    where,
    orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      startedAt: true,
      submittedAt: true,
      score: true,
      maxScore: true,
      band: true,
      ...targetSelect,
    },
  });
  const total = await prisma.practiceAttempt.count({ where });

  return { items, total };
}

export async function findActiveAttempts(userId: string) {
  return prisma.practiceAttempt.findMany({
    where: { userId, status: 'IN_PROGRESS' },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    select: { id: true, practiceTestId: true, startedAt: true, timeLimitMinutes: true, ...targetSelect },
  });
}

const questionForCount = {
  questionData: true,
  answerData: true,
  group: { select: { questionType: true, section: { select: { id: true, practiceTestId: true, sectionOrder: true } } } },
} as const;

export async function findAnswersWithQuestions(attemptIds: string[]) {
  return prisma.practiceAnswer.findMany({
    where: { attemptId: { in: attemptIds } },
    select: { attemptId: true, questionId: true, score: true, question: { select: questionForCount } },
  });
}

export async function findSubmittedAttemptsOfSkill(userId: string, skill: PracticeSkill) {
  return prisma.practiceAttempt.findMany({
    where: { userId, status: 'SUBMITTED', OR: [{ practiceTest: { skill } }, { section: { skill } }] },
    select: { id: true, practiceTestId: true, sectionId: true },
  });
}

export async function findQuestionsOfTargets(practiceTestIds: string[], sectionIds: string[]) {
  return prisma.question.findMany({
    where: { group: { section: { OR: [{ practiceTestId: { in: practiceTestIds } }, { id: { in: sectionIds } }] } } },
    select: { id: true, ...questionForCount },
  });
}
