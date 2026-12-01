import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  addQuestion,
  editGroup,
  editQuestion,
  removeGroup,
  removeQuestion,
  reorderQuestions,
} from '../../domain/question.service.js';
import {
  editGroupBody,
  editQuestionBody,
  groupIdParams,
  questionIdParams,
  questionOrderBody,
} from './request-schemas.js';

export const questionGroupRouter = Router();
export const questionRouter = Router();

questionGroupRouter.patch('/:groupId', async (req, res) => {
  const { groupId } = parseInput(groupIdParams, req.params);
  const body = parseInput(editGroupBody, req.body);
  res.json(await editGroup(groupId, body));
});

questionGroupRouter.put('/:groupId/question-order', async (req, res) => {
  const { groupId } = parseInput(groupIdParams, req.params);
  const { questionIds } = parseInput(questionOrderBody, req.body);
  res.json(await reorderQuestions(groupId, questionIds));
});

questionGroupRouter.delete('/:groupId', async (req, res) => {
  const { groupId } = parseInput(groupIdParams, req.params);
  res.json(await removeGroup(groupId));
});

questionGroupRouter.post('/:groupId/questions', async (req, res) => {
  const { groupId } = parseInput(groupIdParams, req.params);
  res.status(201).json(await addQuestion(groupId, req.body));
});

questionRouter.patch('/:questionId', async (req, res) => {
  const { questionId } = parseInput(questionIdParams, req.params);
  const body = parseInput(editQuestionBody, req.body);
  res.json(await editQuestion(questionId, body));
});

questionRouter.delete('/:questionId', async (req, res) => {
  const { questionId } = parseInput(questionIdParams, req.params);
  res.json(await removeQuestion(questionId));
});
