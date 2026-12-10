import { AppError } from '../../../shared/errors/app-error.js';
import { parseInput } from '../../../shared/validation/parse.js';
import { checkMediaUrl } from '../../media/domain/media.service.js';
import {
  deleteGroup,
  deleteQuestion,
  findGroupById,
  findQuestionById,
  insertQuestion,
  saveQuestionOrder,
  updateGroup,
  updateQuestion,
} from '../data-access/question.repository.js';
import { getSection } from './practice-section.service.js';
import { checkCanEdit, checkNotDeleted, checkSameIds, countQuestion, getEditMode } from './practice-rules.js';
import { groupSchema } from './question-types.js';

async function getGroup(groupId: string) {
  const group = await findGroupById(groupId);
  if (!group) throw new AppError(404, 'NOT_FOUND', 'Question group not found');
  checkNotDeleted(group.section);

  return {
    sectionId: group.sectionId,
    editMode: getEditMode(group.section.status, group.section.practiceTest?.status),
    questionIds: group.questions.map((question) => question.id),
    data: {
      questionType: group.questionType,
      instruction: group.instruction,
      content: group.content,
      imageUrl: group.imageUrl,
      sharedOptions: group.sharedOptions,
      questions: group.questions.map(({ id, ...question }) => question),
    },
  };
}

export async function editGroup(groupId: string, changes: Record<string, unknown>) {
  const group = await getGroup(groupId);

  if (changes.questionType && changes.questionType !== group.data.questionType) {
    checkCanEdit(group.editMode, 'structure');
    if (group.questionIds.length > 0) {
      throw new AppError(409, 'GROUP_NOT_EMPTY', 'Remove the questions before changing the question type');
    }
  } else {
    checkCanEdit(group.editMode, 'content');
  }

  const newGroup = parseInput(groupSchema, { ...group.data, ...changes });
  await checkMediaUrl(newGroup.imageUrl, 'IMAGE', 'imageUrl', group.data.imageUrl);
  await updateGroup(groupId, newGroup);
  return getSection(group.sectionId);
}

export async function reorderQuestions(groupId: string, questionIds: string[]) {
  const group = await getGroup(groupId);
  checkCanEdit(group.editMode, 'structure');
  checkSameIds(group.questionIds, questionIds);

  await saveQuestionOrder(questionIds);
  return getSection(group.sectionId);
}

export async function removeGroup(groupId: string) {
  const group = await getGroup(groupId);
  checkCanEdit(group.editMode, 'structure');

  const section = await getSection(group.sectionId);
  const remainingGroupIds = section.groups.map((item) => item.id).filter((id) => id !== groupId);

  await deleteGroup(groupId, remainingGroupIds);
  return getSection(group.sectionId);
}

export async function addQuestion(groupId: string, body: unknown) {
  const group = await getGroup(groupId);
  checkCanEdit(group.editMode, 'structure');

  const newGroup = parseInput(groupSchema, { ...group.data, questions: [...group.data.questions, body] });
  const newQuestion = newGroup.questions[newGroup.questions.length - 1];

  await insertQuestion(groupId, newQuestion, group.questionIds.length + 1);
  return getSection(group.sectionId);
}

export async function editQuestion(questionId: string, changes: Record<string, unknown>) {
  const question = await findQuestionById(questionId);
  if (!question) throw new AppError(404, 'NOT_FOUND', 'Question not found');

  const group = await getGroup(question.groupId);
  checkCanEdit(group.editMode, 'content');

  const index = group.questionIds.indexOf(questionId);
  const oldQuestion = group.data.questions[index];
  const questions = [...group.data.questions];
  questions[index] = { ...oldQuestion, ...changes };

  const newGroup = parseInput(groupSchema, { ...group.data, questions });
  const newQuestion = newGroup.questions[index];

  const type = group.data.questionType;
  if (group.editMode === 'CONTENT_ONLY' && countQuestion(type, newQuestion) !== countQuestion(type, oldQuestion)) {
    throw new AppError(409, 'STRUCTURE_LOCKED', 'Published content cannot change its number of questions');
  }

  await updateQuestion(questionId, newQuestion);
  return getSection(group.sectionId);
}

export async function removeQuestion(questionId: string) {
  const question = await findQuestionById(questionId);
  if (!question) throw new AppError(404, 'NOT_FOUND', 'Question not found');

  const group = await getGroup(question.groupId);
  checkCanEdit(group.editMode, 'structure');

  const remainingQuestionIds = group.questionIds.filter((id) => id !== questionId);
  await deleteQuestion(questionId, remainingQuestionIds);
  return getSection(group.sectionId);
}
