import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  editAnnotations,
  getAttempt,
  listAttempts,
  startAttempt,
  submitAttempt,
} from '../../domain/attempt.service.js';
import { getSection, getTest, listSections, listTests } from '../../domain/catalog.service.js';
import {
  annotationsBody,
  attemptIdParams,
  listAttemptsQuery,
  listSectionsQuery,
  listTestsQuery,
  sectionIdParams,
  startAttemptBody,
  submitAttemptBody,
  testIdParams,
} from './request-schemas.js';

export const practiceRouter = Router();

practiceRouter.get('/tests', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listTestsQuery, req.query);
  res.json(await listTests(filter, page, pageSize));
});

practiceRouter.get('/tests/:testId', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  res.json(await getTest(testId));
});

practiceRouter.get('/sections', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listSectionsQuery, req.query);
  res.json(await listSections(filter, page, pageSize));
});

practiceRouter.get('/sections/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  res.json(await getSection(sectionId));
});

practiceRouter.post('/attempts', async (req, res) => {
  const body = parseInput(startAttemptBody, req.body);
  res.status(201).json(await startAttempt(res.locals.authUserId!, body));
});

practiceRouter.get('/attempts', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listAttemptsQuery, req.query);
  res.json(await listAttempts(res.locals.authUserId!, filter, page, pageSize));
});

practiceRouter.get('/attempts/:attemptId', async (req, res) => {
  const { attemptId } = parseInput(attemptIdParams, req.params);
  res.json(await getAttempt(res.locals.authUserId!, attemptId));
});

practiceRouter.post('/attempts/:attemptId/submit', async (req, res) => {
  const { attemptId } = parseInput(attemptIdParams, req.params);
  const body = parseInput(submitAttemptBody, req.body);
  res.json(await submitAttempt(res.locals.authUserId!, attemptId, body));
});

practiceRouter.put('/attempts/:attemptId/annotations', async (req, res) => {
  const { attemptId } = parseInput(attemptIdParams, req.params);
  const { annotations } = parseInput(annotationsBody, req.body);
  res.json(await editAnnotations(res.locals.authUserId!, attemptId, annotations));
});
