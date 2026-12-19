import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  changeTestCover,
  changeTestStatus,
  createTest,
  deleteTest,
  editTest,
  getTest,
  importTest,
  listTests,
  reorderSections,
  restoreTest,
} from '../../domain/practice-test.service.js';
import {
  coverBody,
  createTestBody,
  editTestBody,
  importTestBody,
  importTestQuery,
  listTestsQuery,
  sectionOrderBody,
  statusBody,
  testIdParams,
} from './request-schemas.js';

export const practiceTestRouter = Router();

practiceTestRouter.post('/', async (req, res) => {
  const body = parseInput(createTestBody, req.body);
  res.status(201).json(await createTest(body));
});

practiceTestRouter.post('/import', async (req, res) => {
  const { dryRun } = parseInput(importTestQuery, req.query);
  const body = parseInput(importTestBody, req.body);
  const { result } = await importTest(body, dryRun);
  res.status(dryRun ? 200 : 201).json(result);
});

practiceTestRouter.get('/', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listTestsQuery, req.query);
  res.json(await listTests(filter, page, pageSize));
});

practiceTestRouter.get('/:testId', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  res.json(await getTest(testId));
});

practiceTestRouter.patch('/:testId', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  const body = parseInput(editTestBody, req.body);
  res.json(await editTest(testId, body));
});

practiceTestRouter.put('/:testId/status', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  const { status } = parseInput(statusBody, req.body);
  res.json(await changeTestStatus(testId, status));
});

practiceTestRouter.put('/:testId/section-order', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  const { sectionIds } = parseInput(sectionOrderBody, req.body);
  res.json(await reorderSections(testId, sectionIds));
});

practiceTestRouter.delete('/:testId', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  await deleteTest(testId);
  res.status(204).end();
});

practiceTestRouter.post('/:testId/restore', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  res.json(await restoreTest(testId));
});

practiceTestRouter.put('/:testId/cover', async (req, res) => {
  const { testId } = parseInput(testIdParams, req.params);
  const { coverImageUrl } = parseInput(coverBody, req.body);
  res.json(await changeTestCover(testId, coverImageUrl));
});
