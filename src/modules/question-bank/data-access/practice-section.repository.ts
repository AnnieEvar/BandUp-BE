import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { PracticeSectionStatus, PracticeSkill } from '../../../generated/prisma/enums.js';
import type { GroupInput } from '../domain/question-types.js';
import { groupData, groupOrderUpdates } from './question.repository.js';

export type SectionFilter = {
  skill?: PracticeSkill;
  status?: PracticeSectionStatus;
  q?: string;
  includeDeleted: boolean;
  placement: 'ALL' | 'STANDALONE' | 'ATTACHED';
  practiceTestId?: string;
};

export function sectionOrderUpdates(sectionIds: string[]) {
  return [
    ...sectionIds.map((id, index) => prisma.practiceSection.update({ where: { id }, data: { sectionOrder: 1000 + index } })),
    ...sectionIds.map((id, index) => prisma.practiceSection.update({ where: { id }, data: { sectionOrder: index + 1 } })),
  ];
}

export async function findSections(filter: SectionFilter, page: number, pageSize: number) {
  const where: Prisma.PracticeSectionWhereInput = {
    skill: filter.skill,
    status: filter.status,
    title: filter.q ? { contains: filter.q, mode: 'insensitive' } : undefined,
  };
  if (!filter.includeDeleted) where.deletedAt = null;
  if (filter.placement === 'STANDALONE') where.practiceTestId = null;
  if (filter.placement === 'ATTACHED') where.practiceTestId = { not: null };
  if (filter.practiceTestId) where.practiceTestId = filter.practiceTestId;

  const items = await prisma.practiceSection.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      title: true,
      skill: true,
      coverImageUrl: true,
      status: true,
      sectionOrder: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
      practiceTest: { select: { id: true, title: true, status: true } },
      _count: { select: { groups: true } },
    },
  });
  const total = await prisma.practiceSection.count({ where });

  return { items, total };
}

export async function findSectionById(id: string) {
  return prisma.practiceSection.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      skill: true,
      coverImageUrl: true,
      status: true,
      practiceTestId: true,
      sectionOrder: true,
      contentText: true,
      audioUrl: true,
      transcript: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
      practiceTest: { select: { id: true, title: true, status: true } },
      groups: {
        orderBy: { groupOrder: 'asc' },
        select: {
          id: true,
          groupOrder: true,
          questionType: true,
          instruction: true,
          content: true,
          imageUrl: true,
          sharedOptions: true,
          questions: {
            orderBy: { questionOrder: 'asc' },
            select: {
              id: true,
              questionOrder: true,
              content: true,
              questionData: true,
              answerData: true,
              explanation: true,
            },
          },
        },
      },
    },
  });
}

export async function insertSection(
  data: { title: string; skill: PracticeSkill; contentText: string | null; audioUrl: string | null; transcript: string | null },
  groups: GroupInput[],
) {
  return prisma.practiceSection.create({
    data: {
      ...data,
      groups: { create: groups.map((group, index) => groupData(group, index + 1)) },
    },
  });
}

export async function updateSection(id: string, data: Prisma.PracticeSectionUncheckedUpdateInput) {
  return prisma.practiceSection.update({ where: { id }, data });
}

export async function moveSection(
  id: string,
  newTestId: string | null,
  newOrder: number | null,
  sectionIdsLeftInOldTest: string[],
) {
  return prisma.$transaction([
    prisma.practiceSection.update({ where: { id }, data: { practiceTestId: newTestId, sectionOrder: newOrder } }),
    ...sectionOrderUpdates(sectionIdsLeftInOldTest),
  ]);
}

export async function saveGroupOrder(groupIds: string[]) {
  return prisma.$transaction(groupOrderUpdates(groupIds));
}

export async function deleteSectionForever(id: string) {
  return prisma.$transaction([
    prisma.question.deleteMany({ where: { group: { sectionId: id } } }),
    prisma.questionGroup.deleteMany({ where: { sectionId: id } }),
    prisma.practiceSection.delete({ where: { id } }),
  ]);
}
