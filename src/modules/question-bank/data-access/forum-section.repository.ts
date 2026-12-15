import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ForumSectionStatus, ForumSkill, WritingCategory } from '../../../generated/prisma/enums.js';

export type ForumSectionFilter = {
  skill?: ForumSkill;
  part?: number;
  category?: WritingCategory;
  status?: ForumSectionStatus;
  q?: string;
};

export type ForumQuestionData = {
  content: string;
  imageUrl: string | null;
  cueCard: string | null;
  examinerAudioUrl: string | null;
  timeLimitSeconds: number | null;
};

const summarySelect = {
  id: true,
  skill: true,
  part: true,
  category: true,
  title: true,
  coverImageUrl: true,
  status: true,
  publishedAt: true,
  contentEditedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function findForumSections(filter: ForumSectionFilter, page: number, pageSize: number) {
  const where: Prisma.ForumSectionWhereInput = {
    skill: filter.skill,
    part: filter.part,
    category: filter.category,
    status: filter.status,
    title: filter.q ? { contains: filter.q, mode: 'insensitive' } : undefined,
  };

  const items = await prisma.forumSection.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: { ...summarySelect, _count: { select: { questions: true } } },
  });
  const total = await prisma.forumSection.count({ where });

  return { items, total };
}

export async function findForumSectionById(id: string) {
  return prisma.forumSection.findUnique({
    where: { id },
    select: {
      ...summarySelect,
      questions: {
        orderBy: { questionOrder: 'asc' },
        select: {
          id: true,
          questionOrder: true,
          content: true,
          imageUrl: true,
          cueCard: true,
          examinerAudioUrl: true,
          timeLimitSeconds: true,
        },
      },
      _count: { select: { submissions: true } },
    },
  });
}

export async function insertForumSection(data: Prisma.ForumSectionUncheckedCreateInput) {
  return prisma.forumSection.create({ data, select: { id: true } });
}

export async function updateForumSection(id: string, data: Prisma.ForumSectionUncheckedUpdateInput) {
  await prisma.forumSection.update({ where: { id }, data });
}

export async function deleteForumSectionForever(id: string) {
  await prisma.forumSection.delete({ where: { id } });
}

export async function findForumQuestionById(id: string) {
  return prisma.forumQuestion.findUnique({
    where: { id },
    select: {
      id: true,
      sectionId: true,
      imageUrl: true,
      cueCard: true,
      examinerAudioUrl: true,
      timeLimitSeconds: true,
      section: { select: { skill: true, part: true, status: true } },
    },
  });
}

export async function insertForumQuestion(sectionId: string, questionOrder: number, data: ForumQuestionData) {
  await prisma.forumQuestion.create({ data: { sectionId, questionOrder, ...data } });
}

export async function updateForumQuestion(id: string, data: Partial<ForumQuestionData>) {
  await prisma.forumQuestion.update({ where: { id }, data });
}

// Two passes so the UNIQUE (section_id, question_order) never sees two rows with the same order.
function questionOrderUpdates(questionIds: string[]) {
  return [
    ...questionIds.map((id, index) => prisma.forumQuestion.update({ where: { id }, data: { questionOrder: 1000 + index } })),
    ...questionIds.map((id, index) => prisma.forumQuestion.update({ where: { id }, data: { questionOrder: index + 1 } })),
  ];
}

export async function saveForumQuestionOrder(questionIds: string[]) {
  await prisma.$transaction(questionOrderUpdates(questionIds));
}

export async function deleteForumQuestion(id: string, remainingQuestionIds: string[]) {
  await prisma.$transaction([
    prisma.forumQuestion.delete({ where: { id } }),
    ...questionOrderUpdates(remainingQuestionIds),
  ]);
}
