import { prisma } from '../../../prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { ForumSkill } from '../../../generated/prisma/enums.js';

export type Criteria = {
  taskResponse: number | null;
  coherenceCohesion: number | null;
  fluencyCoherence: number | null;
  pronunciation: number | null;
  lexicalResource: number;
  grammaticalRange: number;
};

export type QueueFilter = { skill?: ForumSkill; part?: number };

export type QueueRanking = { sort: 'priority' | 'oldest'; hoursPerUpvote: number; maxCountedUpvotes: number };

export const gradingSelect = {
  id: true,
  teacherId: true,
  skill: true,
  taskResponse: true,
  coherenceCohesion: true,
  fluencyCoherence: true,
  pronunciation: true,
  lexicalResource: true,
  grammaticalRange: true,
  overallBand: true,
  feedback: true,
  editedAt: true,
  createdAt: true,
  teacher: { select: { id: true, displayName: true, avatarUrl: true, status: true, deletedAt: true, teacherVerifiedAt: true } },
} satisfies Prisma.GradingSelect;

export type GradingRow = Prisma.GradingGetPayload<{ select: typeof gradingSelect }>;

const queueSubmissionSelect = {
  id: true,
  createdAt: true,
  section: { select: { id: true, skill: true, part: true, category: true, title: true } },
  author: { select: { id: true, displayName: true, avatarUrl: true, status: true, deletedAt: true } },
  answers: { select: { wordCount: true, durationSeconds: true } },
} satisfies Prisma.SubmissionSelect;

// The submission row is updated first: it is locked until commit, and a change made meanwhile
// (edit, visibility, delete) makes the WHERE fail, so the grading is never saved on an old version.
export async function insertGrading(
  submissionId: string,
  teacherId: string,
  expectedEditedAt: Date | null,
  data: { skill: ForumSkill; criteria: Criteria; overallBand: number; feedback: string },
): Promise<'SAVED' | 'SUBMISSION_CHANGED' | 'ALREADY_GRADED'> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      UPDATE submissions SET updated_at = now()
      WHERE id = ${submissionId}::uuid
        AND visibility = 'PUBLIC'
        AND deleted_at IS NULL
        AND edited_at IS NOT DISTINCT FROM ${expectedEditedAt}::timestamptz
      RETURNING id`;
    if (locked.length === 0) return 'SUBMISSION_CHANGED';
    if (await tx.grading.findUnique({ where: { submissionId }, select: { id: true } })) return 'ALREADY_GRADED';

    await tx.grading.create({
      data: { submissionId, teacherId, skill: data.skill, ...data.criteria, overallBand: data.overallBand, feedback: data.feedback },
    });
    return 'SAVED';
  });
}

export async function updateGrading(id: string, data: { criteria: Criteria; overallBand: number; feedback: string }) {
  await prisma.grading.update({
    where: { id },
    data: { ...data.criteria, overallBand: data.overallBand, feedback: data.feedback, editedAt: new Date() },
  });
}

export async function findGradingOfSubmission(submissionId: string) {
  return prisma.grading.findUnique({ where: { submissionId }, select: gradingSelect });
}

export async function findSubmissionAuthor(submissionId: string) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { section: { select: { title: true } }, author: { select: { email: true, status: true, deletedAt: true } } },
  });
  return submission ? { sectionTitle: submission.section.title, ...submission.author } : null;
}

function queueWhere(filter: QueueFilter) {
  const conditions = [
    Prisma.sql`s.visibility = 'PUBLIC'`,
    Prisma.sql`s.deleted_at IS NULL`,
    Prisma.sql`f.status = 'ACTIVE'`,
    Prisma.sql`u.status = 'ACTIVE'`,
    Prisma.sql`u.deleted_at IS NULL`,
    Prisma.sql`NOT EXISTS (SELECT 1 FROM gradings g WHERE g.submission_id = s.id)`,
  ];
  if (filter.skill) conditions.push(Prisma.sql`f.skill = ${filter.skill}::forum_skill`);
  if (filter.part) conditions.push(Prisma.sql`f.part = ${filter.part}`);
  return Prisma.join(conditions, ' AND ');
}

// priority = hours waited + hoursPerUpvote × min(upvotes, maxCountedUpvotes)
export async function findQueue(filter: QueueFilter, ranking: QueueRanking, page: number, pageSize: number) {
  const where = queueWhere(filter);
  const orderBy = ranking.sort === 'oldest'
    ? Prisma.sql`s.created_at ASC, s.id ASC`
    : Prisma.sql`priority DESC, s.created_at ASC, s.id ASC`;

  const ranked = await prisma.$queryRaw<{ id: string; upvotes: number }[]>`
    SELECT s.id,
      COUNT(v.id)::int AS upvotes,
      EXTRACT(EPOCH FROM now() - s.created_at) / 3600 + ${ranking.hoursPerUpvote} * LEAST(COUNT(v.id), ${ranking.maxCountedUpvotes}) AS priority
    FROM submissions s
    JOIN forum_sections f ON f.id = s.section_id
    JOIN users u ON u.id = s.author_id
    LEFT JOIN votes v ON v.submission_id = s.id
    WHERE ${where}
    GROUP BY s.id
    ORDER BY ${orderBy}
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;

  const [{ total }] = await prisma.$queryRaw<{ total: number }[]>`
    SELECT COUNT(*)::int AS total
    FROM submissions s
    JOIN forum_sections f ON f.id = s.section_id
    JOIN users u ON u.id = s.author_id
    WHERE ${where}`;

  const rows = await prisma.submission.findMany({ where: { id: { in: ranked.map(({ id }) => id) } }, select: queueSubmissionSelect });
  const items = ranked.map(({ id, upvotes }) => ({ ...rows.find((row) => row.id === id)!, upvotes }));

  return { items, total };
}

export async function findGradingsOfTeacher(teacherId: string, page: number, pageSize: number) {
  const items = await prisma.grading.findMany({
    where: { teacherId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      overallBand: true,
      createdAt: true,
      editedAt: true,
      submission: { select: { id: true, section: queueSubmissionSelect.section, author: queueSubmissionSelect.author } },
    },
  });

  const [counts] = await prisma.$queryRaw<{ total: number; thisWeek: number }[]>`
    SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (
        WHERE created_at >= date_trunc('week', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'
      )::int AS "thisWeek"
    FROM gradings
    WHERE teacher_id = ${teacherId}::uuid`;

  return { items, total: counts.total, gradedThisWeek: counts.thisWeek };
}
