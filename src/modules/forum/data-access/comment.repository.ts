import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { AuthorRow } from './submission.repository.js';

export type CommentRow = {
  id: string;
  submissionId: string;
  parentId: string | null;
  answerId: string | null;
  authorId: string;
  content: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  author: AuthorRow;
  votes: { id: string }[];
  _count: { votes: number };
};

function commentSelect(viewerId: string | null) {
  return {
    id: true,
    submissionId: true,
    parentId: true,
    answerId: true,
    authorId: true,
    content: true,
    editedAt: true,
    deletedAt: true,
    createdAt: true,
    author: { select: { id: true, displayName: true, avatarUrl: true, status: true, deletedAt: true } },
    votes: { where: viewerId ? { userId: viewerId } : undefined, take: viewerId ? 1 : 0, select: { id: true } },
    _count: { select: { votes: true } },
  } satisfies Prisma.CommentSelect;
}


export async function findComments(submissionId: string, viewerId: string | null): Promise<CommentRow[]> {
  return prisma.comment.findMany({
    where: { submissionId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: commentSelect(viewerId),
  });
}

export async function findCommentById(id: string, viewerId: string | null): Promise<CommentRow | null> {
  return prisma.comment.findUnique({ where: { id }, select: commentSelect(viewerId) });
}

export async function findAnswerSubmissionId(answerId: string) {
  return prisma.submissionAnswer.findUnique({ where: { id: answerId }, select: { submissionId: true } });
}

export async function insertComment(data: { submissionId: string; authorId: string; content: string; parentId?: string; answerId?: string }) {
  const comment = await prisma.comment.create({ data, select: { id: true } });
  return comment.id;
}

export async function updateComment(id: string, data: { content?: string; editedAt?: Date; deletedAt?: Date }) {
  await prisma.comment.update({ where: { id }, data });
}
