import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  addForumQuestion,
  changeForumSectionStatus,
  createForumSection,
  deleteForumQuestion,
  deleteForumSection,
  editForumQuestion,
  editForumSection,
  getForumSection,
  listForumSections,
  reorderForumQuestions,
} from '../../domain/forum-section.service.js';
import {
  createForumQuestionBody,
  createForumSectionBody,
  editForumQuestionBody,
  editForumSectionBody,
  forumQuestionIdParams,
  forumSectionIdParams,
  listForumSectionsQuery,
  questionOrderBody,
  statusBody,
} from './request-schemas.js';

export const forumSectionRouter = Router();
export const forumQuestionRouter = Router();

forumSectionRouter.post('/', async (req, res) => {
  const body = parseInput(createForumSectionBody, req.body);
  res.status(201).json(await createForumSection(body));
});

forumSectionRouter.get('/', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listForumSectionsQuery, req.query);
  res.json(await listForumSections(filter, page, pageSize));
});

forumSectionRouter.get('/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  res.json(await getForumSection(sectionId));
});

forumSectionRouter.patch('/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  const body = parseInput(editForumSectionBody, req.body);
  res.json(await editForumSection(sectionId, body));
});

forumSectionRouter.put('/:sectionId/status', async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  const { status } = parseInput(statusBody, req.body);
  res.json(await changeForumSectionStatus(sectionId, status));
});

forumSectionRouter.delete('/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  await deleteForumSection(sectionId);
  res.status(204).end();
});

forumSectionRouter.post('/:sectionId/questions', async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  const body = parseInput(createForumQuestionBody, req.body);
  res.status(201).json(await addForumQuestion(sectionId, body));
});

forumSectionRouter.put('/:sectionId/question-order', async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  const { questionIds } = parseInput(questionOrderBody, req.body);
  res.json(await reorderForumQuestions(sectionId, questionIds));
});

forumQuestionRouter.patch('/:questionId', async (req, res) => {
  const { questionId } = parseInput(forumQuestionIdParams, req.params);
  const body = parseInput(editForumQuestionBody, req.body);
  res.json(await editForumQuestion(questionId, body));
});

forumQuestionRouter.delete('/:questionId', async (req, res) => {
  const { questionId } = parseInput(forumQuestionIdParams, req.params);
  res.json(await deleteForumQuestion(questionId));
});
