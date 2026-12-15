import type { ForumSkill, WritingCategory } from '../../../generated/prisma/enums.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { checkMediaUrl } from '../../media/domain/media.service.js';
import {
  deleteForumQuestion as deleteQuestionRow,
  deleteForumSectionForever,
  findForumQuestionById,
  findForumSectionById,
  findForumSections,
  insertForumQuestion,
  insertForumSection,
  saveForumQuestionOrder,
  updateForumQuestion,
  updateForumSection,
  type ForumSectionFilter,
} from '../data-access/forum-section.repository.js';
import {
  checkQuestionFields,
  checkSectionShape,
  checkStructureEditable,
  findForumPublishProblems,
  hasSingleQuestion,
  speakingTimeLimits,
} from './forum-rules.js';
import { checkSameIds, checkStatusChange, toPublishCheck } from './practice-rules.js';

type SectionInput = {
  skill: ForumSkill;
  part: number;
  title: string;
  category?: WritingCategory | null;
  coverImageUrl?: string | null;
};

type QuestionInput = {
  content: string;
  imageUrl?: string | null;
  cueCard?: string | null;
  examinerAudioUrl?: string | null;
  timeLimitSeconds?: number;
};

export async function listForumSections(filter: ForumSectionFilter, page: number, pageSize: number) {
  const { items, total } = await findForumSections(filter, page, pageSize);

  return {
    items: items.map(({ _count, ...section }) => ({ ...section, questionCount: _count.questions })),
    page,
    pageSize,
    total,
  };
}

export async function getForumSection(id: string) {
  const section = await findForumSectionById(id);
  if (!section) throw new AppError(404, 'NOT_FOUND', 'Forum section not found');

  const { _count, ...rest } = section;
  return {
    ...rest,
    submissionCount: _count.submissions,
    publishCheck: toPublishCheck(findForumPublishProblems(section)),
  };
}

export async function createForumSection(input: SectionInput) {
  checkSectionShape(input);
  await checkMediaUrl(input.coverImageUrl, 'IMAGE', 'coverImageUrl');

  const section = await insertForumSection({
    skill: input.skill,
    part: input.part,
    title: input.title,
    category: input.category ?? null,
    coverImageUrl: input.coverImageUrl ?? null,
  });
  return getForumSection(section.id);
}

export async function editForumSection(id: string, changes: Partial<SectionInput>) {
  const section = await getForumSection(id);
  const next = {
    skill: changes.skill ?? section.skill,
    part: changes.part ?? section.part,
    category: changes.category === undefined ? section.category : changes.category,
  };

  if (next.skill !== section.skill || next.part !== section.part) {
    checkStructureEditable(section.status);
    if (next.skill !== section.skill && section.questions.length > 0) {
      throw new AppError(409, 'SECTION_NOT_EMPTY', 'Delete the questions before changing the skill');
    }
    for (const question of section.questions) checkQuestionFields(next, question);
  }
  checkSectionShape(next);
  await checkMediaUrl(changes.coverImageUrl, 'IMAGE', 'coverImageUrl', section.coverImageUrl);

  const contentChanged = changes.title !== undefined || changes.category !== undefined;
  await updateForumSection(id, {
    ...changes,
    ...(contentChanged && section.status !== 'DRAFT' && { contentEditedAt: new Date() }),
  });
  return getForumSection(id);
}

export async function changeForumSectionStatus(id: string, status: 'ACTIVE' | 'INACTIVE') {
  const section = await getForumSection(id);
  if (section.status === status) return section;

  checkStatusChange(section.status, status);
  if (status === 'ACTIVE' && !section.publishCheck.ready) {
    throw new AppError(422, 'PUBLISH_CHECK_FAILED', 'The section is not ready to publish', section.publishCheck.issues);
  }

  await updateForumSection(id, { status, publishedAt: section.publishedAt ?? new Date() });
  return getForumSection(id);
}

export async function deleteForumSection(id: string) {
  const section = await getForumSection(id);
  checkStructureEditable(section.status);
  await deleteForumSectionForever(id);
}

export async function addForumQuestion(sectionId: string, input: QuestionInput) {
  const section = await getForumSection(sectionId);
  checkStructureEditable(section.status);
  if (hasSingleQuestion(section) && section.questions.length > 0) {
    throw new AppError(422, 'SECTION_FULL', 'This section has exactly one question');
  }

  checkQuestionFields(section, input);
  await checkMediaUrl(input.imageUrl, 'IMAGE', 'imageUrl');
  await checkMediaUrl(input.examinerAudioUrl, 'AUDIO', 'examinerAudioUrl');

  await insertForumQuestion(sectionId, section.questions.length + 1, {
    content: input.content,
    imageUrl: input.imageUrl ?? null,
    cueCard: input.cueCard ?? null,
    examinerAudioUrl: input.examinerAudioUrl ?? null,
    timeLimitSeconds: section.skill === 'SPEAKING' ? input.timeLimitSeconds ?? speakingTimeLimits[section.part] : null,
  });
  return getForumSection(sectionId);
}

async function getQuestion(id: string) {
  const question = await findForumQuestionById(id);
  if (!question) throw new AppError(404, 'NOT_FOUND', 'Forum question not found');
  return question;
}

export async function editForumQuestion(id: string, changes: Partial<QuestionInput>) {
  const question = await getQuestion(id);
  const { section } = question;

  checkQuestionFields(section, { ...question, ...changes });
  await checkMediaUrl(changes.imageUrl, 'IMAGE', 'imageUrl', question.imageUrl);
  await checkMediaUrl(changes.examinerAudioUrl, 'AUDIO', 'examinerAudioUrl', question.examinerAudioUrl);

  await updateForumQuestion(id, changes);
  if (section.status !== 'DRAFT') await updateForumSection(question.sectionId, { contentEditedAt: new Date() });
  return getForumSection(question.sectionId);
}

export async function deleteForumQuestion(id: string) {
  const question = await getQuestion(id);
  const section = await getForumSection(question.sectionId);
  checkStructureEditable(section.status);

  const remaining = section.questions.filter((item) => item.id !== id).map((item) => item.id);
  await deleteQuestionRow(id, remaining);
  return getForumSection(section.id);
}

export async function reorderForumQuestions(sectionId: string, questionIds: string[]) {
  const section = await getForumSection(sectionId);
  checkStructureEditable(section.status);
  checkSameIds(section.questions.map((question) => question.id), questionIds);

  await saveForumQuestionOrder(questionIds);
  return getForumSection(sectionId);
}
