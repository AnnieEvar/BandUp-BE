import { AppError } from '../../../shared/errors/app-error.js';
import { countQuestions, questionsPerTest } from '../../question-bank/domain/practice-rules.js';
import {
  findActiveSectionById,
  findActiveSections,
  findActiveTestById,
  findActiveTests,
  type SectionFilter,
  type TestFilter,
} from '../data-access/catalog.repository.js';
import { timeLimits } from './scoring.js';

type GroupForCount = { questionType: string; questions: { questionData: unknown; answerData: unknown }[] };

type SectionRow = {
  id: string;
  title: string;
  coverImageUrl: string | null;
  skill: 'READING' | 'LISTENING';
  sectionOrder: number | null;
  practiceTest: { id: string; title: string } | null;
  groups: GroupForCount[];
};

function questionTypesOf(groups: GroupForCount[]) {
  return [...new Set(groups.map((group) => group.questionType))];
}

function toSectionSummary(section: SectionRow) {
  return {
    id: section.id,
    skill: section.skill,
    title: section.title,
    coverImageUrl: section.coverImageUrl,
    part: section.sectionOrder,
    practiceTest: section.practiceTest,
    totalQuestions: countQuestions(section.groups),
    questionTypes: questionTypesOf(section.groups),
  };
}

export async function listTests(filter: TestFilter, page: number, pageSize: number) {
  const { items, total } = await findActiveTests(filter, page, pageSize);

  return {
    items: items.map((test) => ({ ...test, totalQuestions: questionsPerTest })),
    page,
    pageSize,
    total,
  };
}

export async function getTest(id: string) {
  const test = await findActiveTestById(id);
  if (!test) throw new AppError(404, 'NOT_FOUND', 'Practice test not found');

  const { sections, ...info } = test;
  return {
    ...info,
    totalQuestions: questionsPerTest,
    sections: sections.map((section) => ({
      id: section.id,
      part: section.sectionOrder,
      title: section.title,
      coverImageUrl: section.coverImageUrl,
      totalQuestions: countQuestions(section.groups),
      questionTypes: questionTypesOf(section.groups),
    })),
    timeLimit: timeLimits[test.skill],
  };
}

export async function listSections(filter: SectionFilter, page: number, pageSize: number) {
  const { items, total } = await findActiveSections(filter, page, pageSize);
  return { items: items.map(toSectionSummary), page, pageSize, total };
}

export async function getSection(id: string) {
  const section = await findActiveSectionById(id);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Section not found');
  return toSectionSummary(section);
}
