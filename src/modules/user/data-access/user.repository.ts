import { prisma } from '../../../prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { UserRole, UserStatus } from '../domain/dto/user-profile.dto.js';

export type UserFilter = { q?: string; role?: UserRole; status?: UserStatus };

const teacherSelect = {
  teacherVerifiedAt: true,
  teacherApplications: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
} as const;

const adminUserSelect = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  role: true,
  status: true,
  createdAt: true,
  ...teacherSelect,
} as const;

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
      ...teacherSelect,
    },
  });

  return user;
}

export async function updateProfile(userId: string, data: { displayName?: string; avatarUrl?: string | null }) {
  await prisma.user.update({
    where: { id: userId },
    data,
  });
}

export async function findUsers(filter: UserFilter, page: number, pageSize: number) {
  const where: Prisma.UserWhereInput = { deletedAt: null, role: filter.role, status: filter.status };
  if (filter.q) {
    where.OR = [
      { email: { contains: filter.q, mode: 'insensitive' } },
      { displayName: { contains: filter.q, mode: 'insensitive' } },
    ];
  }

  const items = await prisma.user.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: adminUserSelect,
  });
  const total = await prisma.user.count({ where });

  return { items, total };
}

export async function findUserForAdmin(id: string) {
  return prisma.user.findFirst({ where: { id, deletedAt: null }, select: adminUserSelect });
}

export type TargetBands = { overallBand: number | null; listeningBand: number | null; readingBand: number | null; writingBand: number | null; speakingBand: number | null };

export async function findLearningTarget(userId: string) {
  return prisma.learningTarget.findUnique({ where: { userId } });
}

export async function saveLearningTarget(userId: string, data: TargetBands & { examDate: Date | null }) {
  return prisma.learningTarget.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

export async function updateUserStatus(id: string, status: UserStatus) {
  return prisma.user.update({ where: { id }, data: { status }, select: adminUserSelect });
}
