import { AppError } from '../../../shared/errors/app-error.js';
import { countQuestions, questionsPerTest } from '../../question-bank/domain/practice-rules.js';
import {
  findActiveSectionById,
  findActiveSections,
  findActiveSources,
  findActiveTestById,
  findActiveTests,
  findLastSectionAttempts,
  findLastTestAttempts,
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

type SectionResult = { id: string; score: number | null; maxScore: number | null; submittedAt: Date | null };

async function lastTestAttempts(userId: string | undefined, testIds: string[]) {
  const rows = userId ? await findLastTestAttempts(userId, testIds) : [];
  const byTest = new Map(rows.map((row) => [row.practiceTestId, row]));
  return (testId: string) => {
    const row = byTest.get(testId);
    return row ? { id: row.id, band: Number(row.band), submittedAt: row.submittedAt } : null;
  };
}

async function lastSectionAttempts(userId: string | undefined, sectionIds: string[]) {
  const rows = userId ? await findLastSectionAttempts(userId, sectionIds) : [];
  const bySection = new Map(rows.map((row) => [row.sectionId, row]));
  return (sectionId: string): SectionResult | null => {
    const row = bySection.get(sectionId);
    return row ? { id: row.id, score: row.score, maxScore: row.maxScore, submittedAt: row.submittedAt } : null;
  };
}

function questionTypesOf(groups: GroupForCount[]) {
  return [...new Set(groups.map((group) => group.questionType))];
}

function toSectionSummary(section: SectionRow, myLastAttempt: SectionResult | null) {
  return {
    id: section.id,
    skill: section.skill,
    title: section.title,
    coverImageUrl: section.coverImageUrl,
    part: section.sectionOrder,
    practiceTest: section.practiceTest,
    totalQuestions: countQuestions(section.groups),
    questionTypes: questionTypesOf(section.groups),
    myLastAttempt,
  };
}

export async function listTests(filter: TestFilter, page: number, pageSize: number, userId?: string) {
  const { items, total } = await findActiveTests(filter, page, pageSize);
  const lastAttemptOf = await lastTestAttempts(userId, items.map((test) => test.id));

  return {
    items: items.map((test) => ({ ...test, totalQuestions: questionsPerTest, myLastAttempt: lastAttemptOf(test.id) })),
    page,
    pageSize,
    total,
  };
}

export async function getTest(id: string, userId?: string) {
  const test = await findActiveTestById(id);
  if (!test) throw new AppError(404, 'NOT_FOUND', 'Practice test not found');
  const lastAttemptOf = await lastTestAttempts(userId, [test.id]);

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
    myLastAttempt: lastAttemptOf(test.id),
  };
}

export async function listSections(filter: SectionFilter, page: number, pageSize: number, userId?: string) {
  const { items, total } = await findActiveSections(filter, page, pageSize);
  const lastAttemptOf = await lastSectionAttempts(userId, items.map((section) => section.id));
  return {
    items: items.map((section) => toSectionSummary(section, lastAttemptOf(section.id))),
    page,
    pageSize,
    total,
  };
}

export async function listSources(skill?: 'READING' | 'LISTENING') {
  return { items: await findActiveSources(skill) };
}

export async function getSection(id: string, userId?: string) {
  const section = await findActiveSectionById(id);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Section not found');
  const lastAttemptOf = await lastSectionAttempts(userId, [section.id]);
  return toSectionSummary(section, lastAttemptOf(section.id));
}
