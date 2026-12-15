import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { ForumSkill, SubmissionVisibility, WritingCategory } from '../../../generated/prisma/enums.js';

export type FeedFilter = {
  sectionId?: string;
  skill?: ForumSkill;
  part?: number;
  category?: WritingCategory;
};

function submissionSelect(viewerId: string | null) {
  return {
    id: true,
    authorId: true,
    visibility: true,
    durationSeconds: true,
    editedAt: true,
    deletedAt: true,
    createdAt: true,
    section: { select: { id: true, skill: true, part: true, category: true, title: true, status: true } },
    author: { select: { id: true, displayName: true, avatarUrl: true, status: true, deletedAt: true } },
    answers: {
      orderBy: { question: { questionOrder: 'asc' } },
      select: {
        id: true,
        textContent: true,
        wordCount: true,
        question: { select: { id: true, questionOrder: true, content: true, imageUrl: true } },
      },
    },
    votes: { where: viewerId ? { userId: viewerId } : undefined, take: viewerId ? 1 : 0, select: { id: true } },
    _count: { select: { votes: true, comments: { where: { deletedAt: null } } } },
  } satisfies Prisma.SubmissionSelect;
}

export type SubmissionRow = Prisma.SubmissionGetPayload<{ select: ReturnType<typeof submissionSelect> }>;

function sectionWhere(filter: FeedFilter): Prisma.ForumSectionWhereInput {
  return { skill: filter.skill, part: filter.part, category: filter.category };
}

export async function findFeed(filter: FeedFilter, sort: 'new' | 'top', viewerId: string | null, page: number, pageSize: number) {
  const where: Prisma.SubmissionWhereInput = {
    visibility: 'PUBLIC',
    deletedAt: null,
    sectionId: filter.sectionId,
    section: sectionWhere(filter),
  };
  const orderBy: Prisma.SubmissionOrderByWithRelationInput[] = sort === 'top'
    ? [{ votes: { _count: 'desc' } }, { createdAt: 'desc' }, { id: 'desc' }]
    : [{ createdAt: 'desc' }, { id: 'desc' }];

  const items = await prisma.submission.findMany({
    where,
    orderBy,
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: submissionSelect(viewerId),
  });
  const total = await prisma.submission.count({ where });

  return { items, total };
}

export async function findMine(authorId: string, filter: Pick<FeedFilter, 'sectionId' | 'skill'>, page: number, pageSize: number) {
  const where: Prisma.SubmissionWhereInput = {
    authorId,
    deletedAt: null,
    sectionId: filter.sectionId,
    section: { skill: filter.skill },
  };

  const items = await prisma.submission.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: submissionSelect(authorId),
  });
  const total = await prisma.submission.count({ where });

  return { items, total };
}

export async function findSubmissionById(id: string, viewerId: string | null) {
  return prisma.submission.findUnique({ where: { id }, select: submissionSelect(viewerId) });
}

export async function insertSubmission(data: {
  sectionId: string;
  authorId: string;
  visibility: SubmissionVisibility;
  durationSeconds: number;
  answers: { questionId: string; textContent: string; wordCount: number }[];
}) {
  const submission = await prisma.submission.create({
    data: {
      sectionId: data.sectionId,
      authorId: data.authorId,
      visibility: data.visibility,
      durationSeconds: data.durationSeconds,
      answers: { create: data.answers },
    },
    select: { id: true },
  });
  return submission.id;
}

export async function updateAnswers(submissionId: string, answers: { id: string; textContent: string; wordCount: number }[]) {
  await prisma.$transaction([
    ...answers.map(({ id, ...data }) => prisma.submissionAnswer.update({ where: { id }, data })),
    prisma.submission.update({ where: { id: submissionId }, data: { editedAt: new Date() } }),
  ]);
}

export async function updateSubmission(id: string, data: { visibility?: SubmissionVisibility; deletedAt?: Date }) {
  await prisma.submission.update({ where: { id }, data });
}
