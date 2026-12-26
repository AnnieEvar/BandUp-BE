import { prisma } from '../../../prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { UserRole } from '../../user/domain/dto/user-profile.dto.js';

export async function findUserByEmail(email: string) {
  const user = await prisma.user.findUnique({
    where: {
      email,
    },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      role: true,
      status: true,
      deletedAt: true,
    },
  });

  return user;
}

export async function createUser(email: string, passwordHash: string, role: UserRole, displayName?: string) {
  try {
    return await prisma.user.create({
      data: {
        email,
        passwordHash,
        role,
        displayName,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return null;
    }

    throw error;
  }
}

export async function findPasswordHash(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  return user?.passwordHash ?? null;
}

export async function updatePasswordHash(userId: string, passwordHash: string) {
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
}

export async function findLatestResetToken(userId: string) {
  return prisma.passwordResetToken.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
}

export async function replaceResetToken(userId: string, tokenHash: string, expiresAt: Date) {
  const [, token] = await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { userId } }),
    prisma.passwordResetToken.create({ data: { userId, tokenHash, expiresAt }, select: { id: true } }),
  ]);
  return token.id;
}

export async function deleteResetToken(id: string) {
  await prisma.passwordResetToken.deleteMany({ where: { id } });
}

export async function useResetToken(tokenHash: string) {
  const token = await prisma.passwordResetToken.findUnique({ where: { tokenHash }, select: { id: true, userId: true } });
  if (!token) return null;

  const { count } = await prisma.passwordResetToken.updateMany({
    where: { id: token.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  return count === 1 ? token.userId : null;
}
