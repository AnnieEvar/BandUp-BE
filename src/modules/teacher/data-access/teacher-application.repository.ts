import { prisma } from '../../../prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TeacherApplicationStatus } from '../../../generated/prisma/enums.js';

export type EvidenceFile = { key: string; name: string; kind: string; contentType: string; size: number };

export type ApplicationFilter = { status?: TeacherApplicationStatus; q?: string };

const historySelect = { id: true, status: true, decisionReason: true, createdAt: true, decidedAt: true } as const;

const applicantSelect = { id: true, displayName: true, email: true, status: true, createdAt: true } as const;

export async function findLatestStatus(userId: string) {
  const latest = await prisma.teacherApplication.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { status: true },
  });
  return latest?.status ?? null;
}

export async function findApplicationsOfUser(userId: string) {
  return prisma.teacherApplication.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
}

// null when the user already has a PENDING application (partial unique index).
export async function insertApplication(userId: string, certificateName: string, introduction: string, evidence: EvidenceFile[]) {
  try {
    return await prisma.teacherApplication.create({ data: { userId, certificateName, introduction, evidence } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
    throw error;
  }
}

export async function findApplications(filter: ApplicationFilter, page: number, pageSize: number) {
  const where: Prisma.TeacherApplicationWhereInput = { status: filter.status, user: { deletedAt: null } };
  if (filter.q) {
    where.OR = [
      { certificateName: { contains: filter.q, mode: 'insensitive' } },
      { user: { email: { contains: filter.q, mode: 'insensitive' } } },
      { user: { displayName: { contains: filter.q, mode: 'insensitive' } } },
    ];
  }
  const oldestFirst = filter.status === 'PENDING';

  const items = await prisma.teacherApplication.findMany({
    where,
    orderBy: [{ createdAt: oldestFirst ? 'asc' : 'desc' }, { id: 'asc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: {
      user: { select: { ...applicantSelect, _count: { select: { teacherApplications: true } } } },
    },
  });
  const total = await prisma.teacherApplication.count({ where });

  return { items, total };
}

export async function findApplicationForAdmin(id: string) {
  const application = await prisma.teacherApplication.findFirst({
    where: { id, user: { deletedAt: null } },
    include: { user: { select: applicantSelect } },
  });
  if (!application) return null;

  const history = await prisma.teacherApplication.findMany({
    where: { userId: application.userId, id: { not: id } },
    orderBy: { createdAt: 'desc' },
    select: historySelect,
  });
  return { ...application, history };
}

// false when the application is no longer PENDING.
export async function decideApplication(id: string, userId: string, decision: { status: 'APPROVED' } | { status: 'REJECTED'; reason: string }) {
  const decidedAt = new Date();

  return prisma.$transaction(async (tx) => {
    const { count } = await tx.teacherApplication.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: decision.status,
        decidedAt,
        decisionReason: decision.status === 'REJECTED' ? decision.reason : null,
      },
    });
    if (count === 0) return false;

    if (decision.status === 'APPROVED') {
      await tx.user.updateMany({ where: { id: userId, teacherVerifiedAt: null }, data: { teacherVerifiedAt: decidedAt } });
    }
    return true;
  });
}
