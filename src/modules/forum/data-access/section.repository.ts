import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ForumSkill, WritingCategory } from '../../../generated/prisma/enums.js';

export type SectionFilter = { skill?: ForumSkill; part?: number; category?: WritingCategory; done?: boolean };

const published = { status: { in: ['ACTIVE', 'INACTIVE'] } } satisfies Prisma.ForumSectionWhereInput;
const publicPosts = { visibility: 'PUBLIC', deletedAt: null } satisfies Prisma.SubmissionWhereInput;

const cardSelect = {
  id: true,
  skill: true,
  part: true,
  category: true,
  title: true,
  coverImageUrl: true,
  status: true,
  publishedAt: true,
  contentEditedAt: true,
  _count: { select: { questions: true, submissions: { where: publicPosts } } },
} as const;

export async function findSectionCards(filter: SectionFilter, studentId: string | null, page: number, pageSize: number) {
  const where: Prisma.ForumSectionWhereInput = {
    ...published,
    skill: filter.skill,
    part: filter.part,
    category: filter.category,
  };
  if (studentId && filter.done !== undefined) {
    const mine = { some: { authorId: studentId, deletedAt: null } };
    where.submissions = filter.done ? mine : { none: { authorId: studentId, deletedAt: null } };
  }

  const items = await prisma.forumSection.findMany({
    where,
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: cardSelect,
  });
  const total = await prisma.forumSection.count({ where });

  return { items, total };
}

export async function findSectionView(id: string) {
  return prisma.forumSection.findFirst({
    where: { id, ...published },
    select: {
      ...cardSelect,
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
    },
  });
}

export async function countMySubmissions(studentId: string, sectionIds: string[]) {
  const rows = await prisma.submission.groupBy({
    by: ['sectionId'],
    where: { authorId: studentId, sectionId: { in: sectionIds }, deletedAt: null },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.sectionId, row._count._all]));
}
