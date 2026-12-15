import { prisma } from '../../../prisma.js';

type Target = { submissionId: string } | { commentId: string };

export async function addVote(userId: string, target: Target) {
  await prisma.vote.createMany({ data: [{ userId, ...target }], skipDuplicates: true });
}

export async function removeVote(userId: string, target: Target) {
  await prisma.vote.deleteMany({ where: { userId, ...target } });
}

export async function countVotes(userId: string, target: Target) {
  const [upvotes, mine] = await Promise.all([
    prisma.vote.count({ where: target }),
    prisma.vote.count({ where: { userId, ...target } }),
  ]);
  return { upvotes, myVote: mine > 0 };
}
