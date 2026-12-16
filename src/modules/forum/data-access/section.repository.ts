import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ForumSectionStatus, ForumSkill, WritingCategory } from '../../../generated/prisma/enums.js';

export type SectionFilter = { skill?: ForumSkill; part?: number; category?: WritingCategory; done?: boolean };

export type SectionCardRow = {
  id: string;
  skill: ForumSkill;
  part: number;
  category: WritingCategory | null;
  title: string;
  coverImageUrl: string | null;
  status: ForumSectionStatus;
  publishedAt: Date | null;
  contentEditedAt: Date | null;
  _count: { questions: number; submissions: number };
};

export type SectionQuestionRow = {
  id: string;
  questionOrder: number;
  content: string;
  imageUrl: string | null;
  cueCard: string | null;
  examinerAudioUrl: string | null;
  timeLimitSeconds: number | null;
};

export type SectionViewRow = SectionCardRow & { questions: SectionQuestionRow[] };

const publishedSectionWhere = { status: { in: ['ACTIVE', 'INACTIVE'] } } satisfies Prisma.ForumSectionWhereInput;
const publicSubmissionWhere = { visibility: 'PUBLIC', deletedAt: null } satisfies Prisma.SubmissionWhereInput;

const sectionCardSelect = {
  id: true,
  skill: true,
  part: true,
  category: true,
  title: true,
  coverImageUrl: true,
  status: true,
  publishedAt: true,
  contentEditedAt: true,
  _count: { select: { questions: true, submissions: { where: publicSubmissionWhere } } },
} as const;

export async function findSectionCards(
  filter: SectionFilter,
  studentId: string | null,
  page: number,
  pageSize: number,
): Promise<{ items: SectionCardRow[]; total: number }> {
  const where: Prisma.ForumSectionWhereInput = {
    ...publishedSectionWhere,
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
    select: sectionCardSelect,
  });
  const total = await prisma.forumSection.count({ where });

  return { items, total };
}

export async function findSectionView(id: string): Promise<SectionViewRow | null> {
  return prisma.forumSection.findFirst({
    where: { id, ...publishedSectionWhere },
    select: {
      ...sectionCardSelect,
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
