import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { PracticeSkill, QuestionType } from '../../../generated/prisma/enums.js';

// Several values of one filter are OR-ed; different filters are AND-ed.
export type TestFilter = { skill?: PracticeSkill; q?: string; source?: string[] };
export type SectionFilter = { skill?: PracticeSkill; q?: string; part?: number; questionType?: QuestionType[]; source?: string[] };

const visible = { status: 'ACTIVE', deletedAt: null } as const;

const groupsForCount = {
  select: {
    questionType: true,
    questions: { select: { questionData: true, answerData: true } },
  },
} as const;

const sectionSummarySelect = {
  id: true,
  title: true,
  coverImageUrl: true,
  skill: true,
  sectionOrder: true,
  practiceTest: { select: { id: true, title: true } },
  groups: groupsForCount,
} as const;

export const sectionContentSelect = {
  id: true,
  title: true,
  skill: true,
  sectionOrder: true,
  contentText: true,
  audioUrl: true,
  transcript: true,
  groups: {
    orderBy: { groupOrder: 'asc' },
    select: {
      id: true,
      questionType: true,
      instruction: true,
      content: true,
      imageUrl: true,
      sharedOptions: true,
      questions: {
        orderBy: { questionOrder: 'asc' },
        select: { id: true, content: true, questionData: true, answerData: true, explanation: true },
      },
    },
  },
} as const;

export async function findActiveTests(filter: TestFilter, page: number, pageSize: number) {
  const where: Prisma.PracticeTestWhereInput = { ...visible, skill: filter.skill, source: filter.source ? { in: filter.source } : undefined };
  if (filter.q) {
    where.OR = [
      { title: { contains: filter.q, mode: 'insensitive' } },
      { topic: { contains: filter.q, mode: 'insensitive' } },
    ];
  }

  const items = await prisma.practiceTest.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: { id: true, skill: true, title: true, topic: true, source: true, coverImageUrl: true, createdAt: true },
  });
  const total = await prisma.practiceTest.count({ where });

  return { items, total };
}

export async function findActiveTestById(id: string) {
  return prisma.practiceTest.findFirst({
    where: { id, ...visible },
    select: {
      id: true,
      skill: true,
      title: true,
      topic: true,
      source: true,
      coverImageUrl: true,
      createdAt: true,
      sections: {
        orderBy: { sectionOrder: 'asc' },
        select: { id: true, title: true, sectionOrder: true, coverImageUrl: true, groups: groupsForCount },
      },
    },
  });
}

export async function findActiveSections(filter: SectionFilter, page: number, pageSize: number) {
  const where: Prisma.PracticeSectionWhereInput = {
    ...visible,
    skill: filter.skill,
    sectionOrder: filter.part,
    title: filter.q ? { contains: filter.q, mode: 'insensitive' } : undefined,
    groups: filter.questionType ? { some: { questionType: { in: filter.questionType } } } : undefined,
    practiceTest: filter.source ? { source: { in: filter.source } } : undefined,
  };

  const items = await prisma.practiceSection.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: sectionSummarySelect,
  });
  const total = await prisma.practiceSection.count({ where });

  return { items, total };
}

export async function findActiveSources(skill?: PracticeSkill) {
  const rows = await prisma.practiceTest.findMany({
    where: { ...visible, skill, source: { not: null } },
    distinct: ['source'],
    orderBy: { source: 'asc' },
    select: { source: true },
  });
  return rows.map((row) => row.source!);
}

export async function findActiveSectionById(id: string) {
  return prisma.practiceSection.findFirst({ where: { id, ...visible }, select: sectionSummarySelect });
}

export async function findTestContent(id: string) {
  return prisma.practiceTest.findUnique({
    where: { id },
    select: {
      id: true,
      skill: true,
      status: true,
      deletedAt: true,
      sections: { orderBy: { sectionOrder: 'asc' }, select: sectionContentSelect },
    },
  });
}

export async function findSectionContent(id: string) {
  return prisma.practiceSection.findUnique({
    where: { id },
    select: { ...sectionContentSelect, status: true, deletedAt: true },
  });
}

const lastAttemptSelect = { id: true, score: true, maxScore: true, band: true, submittedAt: true } as const;

// One row per test: the user's newest SUBMITTED full-test attempt.
export async function findLastTestAttempts(userId: string, testIds: string[]) {
  return prisma.practiceAttempt.findMany({
    where: { userId, status: 'SUBMITTED', practiceTestId: { in: testIds } },
    orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    distinct: ['practiceTestId'],
    select: { ...lastAttemptSelect, practiceTestId: true },
  });
}

// One row per section: the user's newest SUBMITTED section-practice attempt (full tests are not counted).
export async function findLastSectionAttempts(userId: string, sectionIds: string[]) {
  return prisma.practiceAttempt.findMany({
    where: { userId, status: 'SUBMITTED', sectionId: { in: sectionIds } },
    orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    distinct: ['sectionId'],
    select: { ...lastAttemptSelect, sectionId: true },
  });
}
