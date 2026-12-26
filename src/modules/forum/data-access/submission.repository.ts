import { prisma } from '../../../prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type {
  ForumSectionStatus,
  ForumSkill,
  SubmissionVisibility,
  UserStatus,
  WritingCategory,
} from '../../../generated/prisma/enums.js';
import { gradingSelect, type GradingRow } from './grading.repository.js';

export type FeedFilter = {
  sectionId?: string;
  skill?: ForumSkill;
  part?: number;
  category?: WritingCategory;
  graded?: boolean;
};

export type MineFilter = { sectionId?: string; skill?: ForumSkill };

export type AuthorRow = {
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
  status: UserStatus;
  deletedAt: Date | null;
};

export type SubmissionRow = {
  id: string;
  authorId: string;
  visibility: SubmissionVisibility;
  durationSeconds: number;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  section: {
    id: string;
    skill: ForumSkill;
    part: number;
    category: WritingCategory | null;
    title: string;
    status: ForumSectionStatus;
  };
  author: AuthorRow;
  answers: {
    id: string;
    textContent: string | null;
    audioKey: string | null;
    durationSeconds: number | null;
    wordCount: number | null;
    question: { id: string; questionOrder: number; content: string; imageUrl: string | null };
  }[];
  votes: { id: string }[];
  grading: GradingRow | null;
  _count: { votes: number; comments: number };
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
        audioKey: true,
        durationSeconds: true,
        wordCount: true,
        question: { select: { id: true, questionOrder: true, content: true, imageUrl: true } },
      },
    },
    votes: { where: viewerId ? { userId: viewerId } : undefined, take: viewerId ? 1 : 0, select: { id: true } },
    grading: { select: gradingSelect },
    _count: { select: { votes: true, comments: { where: { deletedAt: null } } } },
  } satisfies Prisma.SubmissionSelect;
}


function sectionWhere(filter: FeedFilter): Prisma.ForumSectionWhereInput {
  return { skill: filter.skill, part: filter.part, category: filter.category };
}

export async function findPublicSubmissions(
  filter: FeedFilter,
  sort: 'new' | 'top',
  viewerId: string | null,
  page: number,
  pageSize: number,
): Promise<{ items: SubmissionRow[]; total: number }> {
  const where: Prisma.SubmissionWhereInput = {
    visibility: 'PUBLIC',
    deletedAt: null,
    sectionId: filter.sectionId,
    section: sectionWhere(filter),
    grading: filter.graded === undefined ? undefined : filter.graded ? { isNot: null } : { is: null },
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

export async function findSubmissionsByAuthor(
  authorId: string,
  filter: MineFilter,
  page: number,
  pageSize: number,
): Promise<{ items: SubmissionRow[]; total: number }> {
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

export async function findSubmissionById(id: string, viewerId: string | null): Promise<SubmissionRow | null> {
  return prisma.submission.findUnique({ where: { id }, select: submissionSelect(viewerId) });
}

export async function insertSubmission(data: {
  sectionId: string;
  authorId: string;
  visibility: SubmissionVisibility;
  durationSeconds: number;
  idempotencyKey: string | null;
  answers: { questionId: string; textContent: string | null; wordCount: number | null; audioKey: string | null; durationSeconds: number | null }[];
}): Promise<string | null> {
  try {
    const submission = await prisma.submission.create({
      data: {
        sectionId: data.sectionId,
        authorId: data.authorId,
        visibility: data.visibility,
        durationSeconds: data.durationSeconds,
        idempotencyKey: data.idempotencyKey,
        answers: { create: data.answers },
      },
      select: { id: true },
    });
    return submission.id;
  } catch (error) {
    // Another request with the same key won the race.
    const isKeyTaken = error instanceof Prisma.PrismaClientKnownRequestError
      && error.code === 'P2002'
      && data.idempotencyKey !== null
      && await findSubmissionByIdempotencyKey(data.authorId, data.idempotencyKey) !== null;
    if (isKeyTaken) return null;
    throw error;
  }
}

export async function findSubmissionByIdempotencyKey(authorId: string, idempotencyKey: string) {
  return prisma.submission.findUnique({
    where: { authorId_idempotencyKey: { authorId, idempotencyKey } },
    select: { id: true, sectionId: true },
  });
}

// Locks the submission row, then checks for a grading with a fresh read, so a grading saved
// at the same moment is always seen. false = graded, nothing changed.
async function lockUngraded(tx: Prisma.TransactionClient, submissionId: string) {
  await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submissionId}::uuid FOR UPDATE`;
  return (await tx.grading.count({ where: { submissionId } })) === 0;
}

export async function updateAnswers(submissionId: string, answers: { id: string; textContent: string; wordCount: number }[]) {
  return prisma.$transaction(async (tx) => {
    if (!await lockUngraded(tx, submissionId)) return false;
    for (const { id, ...data } of answers) await tx.submissionAnswer.update({ where: { id }, data });
    await tx.submission.update({ where: { id: submissionId }, data: { editedAt: new Date() } });
    return true;
  });
}

export async function updateSubmission(id: string, data: { visibility?: SubmissionVisibility; deletedAt?: Date }) {
  return prisma.$transaction(async (tx) => {
    if (!await lockUngraded(tx, id)) return false;
    await tx.submission.update({ where: { id }, data });
    return true;
  });
}

export async function findUsedAudioKeys(keys: string[]) {
  const rows = await prisma.submissionAnswer.findMany({ where: { audioKey: { in: keys } }, select: { audioKey: true } });
  return rows.map((row) => row.audioKey);
}
