import type { PracticeSkill } from '../../../generated/prisma/enums.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { checkMediaUrl } from '../../media/domain/media.service.js';
import { regradeSection } from '../../practice/domain/regrade.js';
import {
  deleteSectionForever,
  findSectionById,
  findSections,
  insertSection,
  moveSection,
  saveGroupOrder,
  updateSection,
  type SectionFilter,
} from '../data-access/practice-section.repository.js';
import { insertGroup } from '../data-access/question.repository.js';
import { getTest } from './practice-test.service.js';
import {
  checkCanEdit,
  checkNotDeleted,
  checkSameIds,
  checkStatusChange,
  countQuestions,
  findSectionProblems,
  getEditMode,
  sectionsPerTest,
  toPublishCheck,
} from './practice-rules.js';
import type { GroupInput } from './question-types.js';

type SectionInfo = {
  title?: string;
  skill?: PracticeSkill;
  contentText?: string | null;
  audioUrl?: string | null;
};

function checkSkillContent(skill: PracticeSkill, contentText: string | null | undefined, audioUrl: string | null | undefined) {
  if (skill === 'READING' && !contentText) {
    throw new AppError(422, 'BUSINESS_RULE_VIOLATION', 'A READING section needs a passage', [
      { path: 'contentText', message: 'Required for READING' },
    ]);
  }
  if (skill === 'LISTENING' && !audioUrl) {
    throw new AppError(422, 'BUSINESS_RULE_VIOLATION', 'A LISTENING section needs audio', [
      { path: 'audioUrl', message: 'Required for LISTENING' },
    ]);
  }
}

export async function listSections(filter: SectionFilter, page: number, pageSize: number) {
  const { items, total } = await findSections(filter, page, pageSize);

  return {
    items: items.map(({ _count, ...section }) => ({ ...section, groupCount: _count.groups })),
    page,
    pageSize,
    total,
  };
}

export async function getSection(id: string) {
  const section = await findSectionById(id);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Practice section not found');

  return {
    ...section,
    totalUnits: countQuestions(section.groups),
    editMode: section.deletedAt ? 'NONE' : getEditMode(section.status, section.practiceTest?.status),
    publishCheck: toPublishCheck(findSectionProblems(section.groups)),
  };
}

export async function createSection(input: SectionInfo & { title: string; skill: PracticeSkill; groups?: GroupInput[] }) {
  checkSkillContent(input.skill, input.contentText, input.audioUrl);
  await checkMediaUrl(input.audioUrl, 'AUDIO', 'audioUrl');
  const groups = input.groups ?? [];
  for (let index = 0; index < groups.length; index++) {
    await checkMediaUrl(groups[index].imageUrl, 'IMAGE', `groups.${index}.imageUrl`);
  }

  const section = await insertSection(
    { title: input.title, skill: input.skill, contentText: input.contentText ?? null, audioUrl: input.audioUrl ?? null },
    input.groups ?? [],
  );
  return getSection(section.id);
}

export async function editSection(id: string, changes: SectionInfo) {
  const section = await getSection(id);
  checkNotDeleted(section);

  if (changes.skill && changes.skill !== section.skill) {
    checkCanEdit(section.editMode, 'structure');
    if (section.practiceTestId) {
      throw new AppError(422, 'SKILL_MISMATCH', 'Detach the section from its test before changing its skill');
    }
  } else {
    checkCanEdit(section.editMode, 'content');
  }

  const after = { ...section, ...changes };
  checkSkillContent(after.skill, after.contentText, after.audioUrl);
  await checkMediaUrl(changes.audioUrl, 'AUDIO', 'audioUrl', section.audioUrl);

  await updateSection(id, changes);
  return getSection(id);
}

export async function changeSectionStatus(id: string, status: 'ACTIVE' | 'INACTIVE') {
  const section = await getSection(id);
  checkNotDeleted(section);

  if (section.practiceTestId) {
    throw new AppError(409, 'SECTION_ATTACHED', 'This section belongs to a test; change the test status instead');
  }
  if (section.status === status) return section;

  checkStatusChange(section.status, status);
  if (status === 'ACTIVE' && !section.publishCheck.ready) {
    throw new AppError(422, 'PUBLISH_REQUIREMENTS_NOT_MET', 'The section is not ready to publish', section.publishCheck.issues);
  }

  // Regrade before going ACTIVE: if it fails the section stays INACTIVE and publishing again retries it.
  if (status === 'ACTIVE') await regradeSection(id);
  await updateSection(id, { status });
  return getSection(id);
}

export async function placeSection(id: string, practiceTestId: string | null) {
  const section = await getSection(id);
  checkNotDeleted(section);
  if (section.practiceTestId === practiceTestId) return section;

  checkCanEdit(section.editMode, 'content');

  let sectionIdsLeftInOldTest: string[] = [];
  if (section.practiceTestId) {
    const oldTest = await getTest(section.practiceTestId);
    checkCanEdit(oldTest.editMode, 'structure');
    sectionIdsLeftInOldTest = oldTest.sections.map((item) => item.id).filter((itemId) => itemId !== id);
  }

  let newOrder: number | null = null;
  if (practiceTestId) {
    const newTest = await getTest(practiceTestId);
    checkNotDeleted(newTest);
    checkCanEdit(newTest.editMode, 'structure');

    if (newTest.skill !== section.skill) {
      throw new AppError(422, 'SKILL_MISMATCH', `A ${section.skill} section cannot join a ${newTest.skill} test`);
    }
    if (newTest.sections.length >= sectionsPerTest[newTest.skill]) {
      throw new AppError(422, 'TEST_FULL', `A ${newTest.skill} test has only ${sectionsPerTest[newTest.skill]} sections`);
    }
    newOrder = newTest.sections.length + 1;
  }

  await moveSection(id, practiceTestId, newOrder, sectionIdsLeftInOldTest);
  return getSection(id);
}

export async function reorderGroups(id: string, groupIds: string[]) {
  const section = await getSection(id);
  checkNotDeleted(section);
  checkCanEdit(section.editMode, 'structure');
  checkSameIds(section.groups.map((group) => group.id), groupIds);

  await saveGroupOrder(groupIds);
  return getSection(id);
}

export async function deleteSection(id: string) {
  const section = await getSection(id);
  checkNotDeleted(section);

  if (section.status === 'ACTIVE') {
    throw new AppError(409, 'STATUS_CONFLICT', 'Set the section INACTIVE before deleting it');
  }
  if (section.practiceTestId) {
    throw new AppError(409, 'SECTION_ATTACHED', 'Detach the section from its test before deleting it');
  }

  if (section.status === 'DRAFT') {
    await deleteSectionForever(id);
  } else {
    await updateSection(id, { deletedAt: new Date() });
  }
}

export async function restoreSection(id: string) {
  const section = await getSection(id);
  if (!section.deletedAt) {
    throw new AppError(409, 'RESOURCE_NOT_DELETED', 'The section is not deleted');
  }

  await updateSection(id, { deletedAt: null });
  return getSection(id);
}

export async function addGroup(sectionId: string, group: GroupInput) {
  const section = await getSection(sectionId);
  checkNotDeleted(section);
  checkCanEdit(section.editMode, 'structure');
  await checkMediaUrl(group.imageUrl, 'IMAGE', 'imageUrl');

  await insertGroup(sectionId, group, section.groups.length + 1);
  return getSection(sectionId);
}

// Allowed in every status: a cover is not exam content.
export async function changeSectionCover(id: string, coverImageUrl: string | null) {
  const section = await getSection(id);
  checkNotDeleted(section);
  await checkMediaUrl(coverImageUrl, 'IMAGE', 'coverImageUrl', section.coverImageUrl);

  await updateSection(id, { coverImageUrl });
  return getSection(id);
}
