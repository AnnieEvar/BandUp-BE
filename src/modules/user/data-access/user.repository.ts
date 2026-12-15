import { prisma } from '../../../prisma.js';

export async function findProfileById(userId: string) {
  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
      email: true,
      displayName: true,
      avatarUrl: true,
      role: true,
      status: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return user;
}

export async function updateDisplayName(userId: string, displayName: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { displayName },
  });
}

export async function updateUserStatus(userId: string, status: 'ACTIVE' | 'DEACTIVATED') {
  const user = await prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      status: status,
    },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
    },
  });

  return user;
}
