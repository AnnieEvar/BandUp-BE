import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { PracticeSkill, PracticeTestStatus } from '../../../generated/prisma/enums.js';
import { sectionOrderUpdates } from './practice-section.repository.js';

export type TestFilter = {
  skill?: PracticeSkill;
  status?: PracticeTestStatus;
  q?: string;
  includeDeleted: boolean;
};

export async function findTests(filter: TestFilter, page: number, pageSize: number) {
  const where: Prisma.PracticeTestWhereInput = {
    skill: filter.skill,
    status: filter.status,
    title: filter.q ? { contains: filter.q, mode: 'insensitive' } : undefined,
  };
  if (!filter.includeDeleted) where.deletedAt = null;

  const items = await prisma.practiceTest.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      title: true,
      skill: true,
      topic: true,
      coverImageUrl: true,
      status: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { sections: true } },
    },
  });
  const total = await prisma.practiceTest.count({ where });

  return { items, total };
}

export async function findTestById(id: string) {
  return prisma.practiceTest.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      skill: true,
      topic: true,
      coverImageUrl: true,
      status: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
      sections: {
        orderBy: { sectionOrder: 'asc' },
        select: {
          id: true,
          title: true,
          status: true,
          sectionOrder: true,
          groups: {
            select: {
              questionType: true,
              questions: { select: { questionData: true, answerData: true } },
            },
          },
        },
      },
    },
  });
}

export async function insertTest(data: { title: string; skill: PracticeSkill; topic: string | null }) {
  return prisma.practiceTest.create({ data });
}

export async function updateTest(id: string, data: Prisma.PracticeTestUpdateInput) {
  return prisma.practiceTest.update({ where: { id }, data });
}

export async function updateTestAndSectionsStatus(id: string, status: PracticeTestStatus) {
  return prisma.$transaction([
    prisma.practiceSection.updateMany({ where: { practiceTestId: id }, data: { status } }),
    prisma.practiceTest.update({ where: { id }, data: { status } }),
  ]);
}

export async function saveSectionOrder(sectionIds: string[]) {
  return prisma.$transaction(sectionOrderUpdates(sectionIds));
}

export async function deleteTestForever(id: string) {
  return prisma.$transaction([
    prisma.practiceSection.updateMany({ where: { practiceTestId: id }, data: { practiceTestId: null, sectionOrder: null } }),
    prisma.practiceTest.delete({ where: { id } }),
  ]);
}
