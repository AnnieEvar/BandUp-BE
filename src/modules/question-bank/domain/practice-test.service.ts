import type { PracticeSkill } from '../../../generated/prisma/enums.js';
import { AppError, type ErrorDetail } from '../../../shared/errors/app-error.js';
import { checkMediaUrl } from '../../media/domain/media.service.js';
import { regradeTest } from '../../practice/domain/regrade.js';
import {
  deleteTestForever,
  findTestById,
  findTests,
  insertTest,
  insertTestWithSections,
  saveSectionOrder,
  updateTest,
  updateTestAndSectionsStatus,
  type ImportSection,
  type TestFilter,
} from '../data-access/practice-test.repository.js';
import {
  checkCanEdit,
  checkNotDeleted,
  checkSameIds,
  checkSkillContent,
  checkStatusChange,
  countQuestions,
  findTestProblems,
  getEditMode,
  sectionsPerTest,
  toPublishCheck,
} from './practice-rules.js';

export async function listTests(filter: TestFilter, page: number, pageSize: number) {
  const { items, total } = await findTests(filter, page, pageSize);

  return {
    items: items.map(({ _count, ...test }) => ({ ...test, sectionCount: _count.sections })),
    page,
    pageSize,
    total,
  };
}

export async function getTest(id: string) {
  const test = await findTestById(id);
  if (!test) throw new AppError(404, 'NOT_FOUND', 'Practice test not found');

  return {
    ...test,
    sections: test.sections.map(({ groups, ...section }) => ({ ...section, units: countQuestions(groups) })),
    totalUnits: countQuestions(test.sections.flatMap((section) => section.groups)),
    editMode: test.deletedAt ? 'NONE' : getEditMode(test.status),
    publishCheck: toPublishCheck(findTestProblems(test.skill, test.sections)),
  };
}

type TestInfo = { title?: string; skill?: PracticeSkill; topic?: string | null; source?: string | null };

export async function createTest(input: TestInfo & { title: string; skill: PracticeSkill }) {
  const test = await insertTest({ title: input.title, skill: input.skill, topic: input.topic ?? null, source: input.source ?? null });
  return getTest(test.id);
}

export async function editTest(id: string, changes: TestInfo) {
  const test = await getTest(id);
  checkNotDeleted(test);

  if (changes.skill && changes.skill !== test.skill) {
    checkCanEdit(test.editMode, 'structure');
    if (test.sections.length > 0) {
      throw new AppError(409, 'TEST_NOT_EMPTY', 'Detach every section before changing the test skill');
    }
  } else {
    checkCanEdit(test.editMode, 'content');
  }

  await updateTest(id, changes);
  return getTest(id);
}

// Allowed in every status: a cover is not exam content.
export async function changeTestCover(id: string, coverImageUrl: string | null) {
  const test = await getTest(id);
  checkNotDeleted(test);
  await checkMediaUrl(coverImageUrl, 'IMAGE', 'coverImageUrl', test.coverImageUrl);

  await updateTest(id, { coverImageUrl });
  return getTest(id);
}

export async function changeTestStatus(id: string, status: 'ACTIVE' | 'INACTIVE') {
  const test = await getTest(id);
  checkNotDeleted(test);
  if (test.status === status) return test;

  checkStatusChange(test.status, status);
  if (status === 'ACTIVE' && !test.publishCheck.ready) {
    throw new AppError(422, 'PUBLISH_REQUIREMENTS_NOT_MET', 'The test is not ready to publish', test.publishCheck.issues);
  }

  // Regrade before going ACTIVE: if it fails the test stays INACTIVE and publishing again retries it.
  if (status === 'ACTIVE') await regradeTest(id);
  await updateTestAndSectionsStatus(id, status);
  return getTest(id);
}

export async function reorderSections(id: string, sectionIds: string[]) {
  const test = await getTest(id);
  checkNotDeleted(test);
  checkCanEdit(test.editMode, 'structure');
  checkSameIds(test.sections.map((section) => section.id), sectionIds);

  await saveSectionOrder(sectionIds);
  return getTest(id);
}

export async function deleteTest(id: string) {
  const test = await getTest(id);
  checkNotDeleted(test);

  if (test.status === 'ACTIVE') {
    throw new AppError(409, 'STATUS_CONFLICT', 'Set the test INACTIVE before deleting it');
  }

  if (test.status === 'DRAFT') {
    await deleteTestForever(id);
  } else {
    await updateTest(id, { deletedAt: new Date() });
  }
}

export async function restoreTest(id: string) {
  const test = await getTest(id);
  if (!test.deletedAt) {
    throw new AppError(409, 'RESOURCE_NOT_DELETED', 'The test is not deleted');
  }

  await updateTest(id, { deletedAt: null });
  return getTest(id);
}

type ImportInput = TestInfo & { title: string; skill: PracticeSkill; sections: ImportSection[] };

async function checkImport(input: ImportInput) {
  const problems: ErrorDetail[] = [];

  if (input.sections.length > sectionsPerTest[input.skill]) {
    problems.push({ path: 'sections', message: `A ${input.skill} test has at most ${sectionsPerTest[input.skill]} sections` });
  }
  input.sections.forEach((section, index) => {
    try {
      checkSkillContent(input.skill, section.contentText, section.audioUrl, section.transcript, `sections.${index}.`);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      problems.push(...error.details);
    }
  });
  if (problems.length > 0) {
    throw new AppError(422, 'BUSINESS_RULE_VIOLATION', 'The test cannot be imported', problems);
  }

  // Files are checked one by one before anything is written, so no database work waits on storage.
  for (const [index, section] of input.sections.entries()) {
    await checkMediaUrl(section.audioUrl, 'AUDIO', `sections.${index}.audioUrl`);
    for (const [groupIndex, group] of section.groups.entries()) {
      await checkMediaUrl(group.imageUrl, 'IMAGE', `sections.${index}.groups.${groupIndex}.imageUrl`);
    }
  }
}

// QB-38: the FE reads the Excel file and sends the whole test as JSON.
export async function importTest(input: ImportInput, dryRun: boolean) {
  await checkImport(input);
  const publishCheck = toPublishCheck(findTestProblems(input.skill, input.sections));
  if (dryRun) return { dryRun, result: { valid: true as const, publishCheck } };

  const test = await insertTestWithSections(
    { title: input.title, skill: input.skill, topic: input.topic ?? null, source: input.source ?? null },
    input.sections,
  );
  return { dryRun, result: await getTest(test.id) };
}
