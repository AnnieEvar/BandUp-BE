import { AppError } from '../../../shared/errors/app-error.js';
import { countMySubmissions, findSectionCards, findSectionView, type SectionFilter } from '../data-access/section.repository.js';
import { loadViewer } from './access.js';

const PART_2_PREP_SECONDS = 60;
const SUGGESTED_MINUTES: Record<number, number> = { 1: 20, 2: 40 };

type SectionRow = NonNullable<Awaited<ReturnType<typeof findSectionView>>>;
type CardRow = Omit<SectionRow, 'questions'>;

function toCard({ _count, ...section }: CardRow, mySubmissionCount: number | null) {
  return {
    ...section,
    publishedAt: section.publishedAt!,
    status: section.status as 'ACTIVE' | 'INACTIVE',
    questionCount: _count.questions,
    publicSubmissionCount: _count.submissions,
    mySubmissionCount,
  };
}

async function studentId(userId: string | undefined) {
  const viewer = await loadViewer(userId);
  return viewer?.role === 'STUDENT' ? viewer.id : null;
}

export async function listSections(filter: SectionFilter, page: number, pageSize: number, userId?: string) {
  const student = await studentId(userId);
  const { items, total } = await findSectionCards(filter, student, page, pageSize);
  const mine = student ? await countMySubmissions(student, items.map((item) => item.id)) : null;

  return {
    items: items.map((item) => toCard(item, mine ? mine.get(item.id) ?? 0 : null)),
    page,
    pageSize,
    total,
  };
}

export async function getSection(id: string, userId?: string) {
  const section = await findSectionView(id);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Section not found');

  const student = await studentId(userId);
  const mine = student ? (await countMySubmissions(student, [id])).get(id) ?? 0 : null;
  const { questions, ...card } = section;

  return {
    ...toCard(card, mine),
    prepSeconds: section.skill === 'SPEAKING' && section.part === 2 ? PART_2_PREP_SECONDS : null,
    suggestedMinutes: section.skill === 'WRITING' ? SUGGESTED_MINUTES[section.part] : null,
    questions,
  };
}
