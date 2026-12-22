import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import { readAccessTokenIfPresent } from '../../../auth/entry-points/api/authentication.middleware.js';
import {
  analyseAttempts,
  editAnnotations,
  getAttempt,
  listActiveAttempts,
  listAttempts,
  startAttempt,
  submitAttempt,
} from '../../domain/attempt.service.js';
import { getSection, getTest, listSections, listSources, listTests } from '../../domain/catalog.service.js';
import {
  analysisQuery,
  annotationsBody,
  attemptIdParams,
  listAttemptsQuery,
  listSectionsQuery,
  listSourcesQuery,
  listTestsQuery,
  sectionIdParams,
  startAttemptBody,
  submitAttemptBody,
  testIdParams,
} from './request-schemas.js';

// Catalog: open to guests. It shows titles, parts and counts only; content comes with an attempt.
// A logged-in user also gets their latest submitted attempt (myLastAttempt).
export const practiceCatalogRouter = Router();
practiceCatalogRouter.use(['/tests', '/sections'], readAccessTokenIfPresent);

// Attempts: mounted behind authentication in app.ts.
export const practiceAttemptRouter = Router();

practiceCatalogRouter.get('/tests', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listTestsQuery, req.query);
  res.json(await listTests(filter, page, pageSize, res.locals.authUserId));
});

practiceCatalogRouter.get('/tests/:testId', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  res.json(await getTest(testId, res.locals.authUserId));
});

practiceCatalogRouter.get('/sources', async (req, res) => {
  const { skill } = parseInput(listSourcesQuery, req.query);
  res.json(await listSources(skill));
});

practiceCatalogRouter.get('/sections', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listSectionsQuery, req.query);
  res.json(await listSections(filter, page, pageSize, res.locals.authUserId));
});

practiceCatalogRouter.get('/sections/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  res.json(await getSection(sectionId, res.locals.authUserId));
});

practiceAttemptRouter.post('/', async (req, res) => {
  const body = parseInput(startAttemptBody, req.body);
  res.status(201).json(await startAttempt(res.locals.authUserId!, body));
});

practiceAttemptRouter.get('/', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listAttemptsQuery, req.query);
  res.json(await listAttempts(res.locals.authUserId!, filter, page, pageSize));
});

practiceAttemptRouter.get('/active', async (_req, res) => {
  res.json(await listActiveAttempts(res.locals.authUserId!));
});

practiceAttemptRouter.get('/analysis', async (req, res) => {
  const { skill } = parseInput(analysisQuery, req.query);
  res.json(await analyseAttempts(res.locals.authUserId!, skill));
});

practiceAttemptRouter.get('/:attemptId', async (req, res) => {
  const { attemptId } = parseInput(attemptIdParams, req.params);
  res.json(await getAttempt(res.locals.authUserId!, attemptId));
});

practiceAttemptRouter.post('/:attemptId/submit', async (req, res) => {
  const { attemptId } = parseInput(attemptIdParams, req.params);
  const body = parseInput(submitAttemptBody, req.body);
  res.json(await submitAttempt(res.locals.authUserId!, attemptId, body));
});

practiceAttemptRouter.put('/:attemptId/annotations', async (req, res) => {
  const { attemptId } = parseInput(attemptIdParams, req.params);
  const { annotations } = parseInput(annotationsBody, req.body);
  res.json(await editAnnotations(res.locals.authUserId!, attemptId, annotations));
});
