import { prisma } from '../../../prisma.js';

export async function insertSession(userId: string, tokenHash: string, expiresAt: Date) {
  // Logging in is a good moment to drop this user's dead sessions.
  await prisma.session.deleteMany({
    where: { userId, OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { not: null } }] },
  });

  return prisma.session.create({ data: { userId, tokenHash, expiresAt } });
}

export async function findSessionByToken(tokenHash: string) {
  return prisma.session.findUnique({ where: { tokenHash } });
}

export async function findSessionByPreviousToken(tokenHash: string) {
  return prisma.session.findUnique({ where: { previousTokenHash: tokenHash } });
}

// Conditional update: if another request rotated the same token first, nothing changes and false comes back.
export async function rotateSession(id: string, oldHash: string, newHash: string) {
  const { count } = await prisma.session.updateMany({
    where: { id, tokenHash: oldHash, revokedAt: null },
    data: { tokenHash: newHash, previousTokenHash: oldHash, rotatedAt: new Date() },
  });
  return count === 1;
}

export async function revokeSession(id: string) {
  await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeUserSessions(userId: string, exceptSessionId?: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, id: exceptSessionId ? { not: exceptSessionId } : undefined },
    data: { revokedAt: new Date() },
  });
}
