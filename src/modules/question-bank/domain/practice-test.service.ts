import type { PracticeSkill } from '../../../generated/prisma/enums.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { checkMediaUrl } from '../../media/domain/media.service.js';
import { regradeTest } from '../../practice/domain/regrade.js';
import {
  deleteTestForever,
  findTestById,
  findTests,
  insertTest,
  saveSectionOrder,
  updateTest,
  updateTestAndSectionsStatus,
  type TestFilter,
} from '../data-access/practice-test.repository.js';
import {
  checkCanEdit,
  checkNotDeleted,
  checkSameIds,
  checkStatusChange,
  countQuestions,
  findTestProblems,
  getEditMode,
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

export async function createTest(input: { title: string; skill: PracticeSkill; topic?: string | null }) {
  const test = await insertTest({ title: input.title, skill: input.skill, topic: input.topic ?? null });
  return getTest(test.id);
}

export async function editTest(id: string, changes: { title?: string; skill?: PracticeSkill; topic?: string | null }) {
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
