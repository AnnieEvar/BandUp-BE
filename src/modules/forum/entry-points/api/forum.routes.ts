import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import { authenticateAccessToken, readAccessTokenIfPresent } from '../../../auth/entry-points/api/authentication.middleware.js';
import { requireRole } from '../../../auth/entry-points/api/authorization.middleware.js';
import { getSection, listSections } from '../../domain/section.service.js';
import {
  changeVisibility,
  createSubmission,
  deleteSubmission,
  editSubmission,
  getSubmission,
  listFeed,
  listMine,
} from '../../domain/submission.service.js';
import {
  createSubmissionBody,
  editSubmissionBody,
  forumSectionIdParams,
  listSectionsQuery,
  listSubmissionsQuery,
  mySubmissionsQuery,
  submissionIdParams,
  visibilityBody,
} from './request-schemas.js';

export const forumRouter = Router();

const student = [authenticateAccessToken, requireRole(['STUDENT'])];

forumRouter.get('/sections', readAccessTokenIfPresent, async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listSectionsQuery, req.query);
  res.json(await listSections(filter, page, pageSize, res.locals.authUserId));
});

forumRouter.get('/sections/:sectionId', readAccessTokenIfPresent, async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  res.json(await getSection(sectionId, res.locals.authUserId));
});

forumRouter.post('/sections/:sectionId/submissions', ...student, async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  const body = parseInput(createSubmissionBody, req.body);
  res.status(201).json(await createSubmission(sectionId, res.locals.authUserId!, body));
});

forumRouter.get('/submissions', readAccessTokenIfPresent, async (req, res) => {
  const { page, pageSize, sort, ...filter } = parseInput(listSubmissionsQuery, req.query);
  res.json(await listFeed(filter, sort, page, pageSize, res.locals.authUserId));
});

forumRouter.get('/me/submissions', ...student, async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(mySubmissionsQuery, req.query);
  res.json(await listMine(res.locals.authUserId!, filter, page, pageSize));
});

forumRouter.get('/submissions/:submissionId', readAccessTokenIfPresent, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  res.json(await getSubmission(submissionId, res.locals.authUserId));
});

forumRouter.patch('/submissions/:submissionId', authenticateAccessToken, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  const { answers } = parseInput(editSubmissionBody, req.body);
  res.json(await editSubmission(submissionId, res.locals.authUserId!, answers));
});

forumRouter.put('/submissions/:submissionId/visibility', authenticateAccessToken, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  const { visibility } = parseInput(visibilityBody, req.body);
  res.json(await changeVisibility(submissionId, res.locals.authUserId!, visibility));
});

forumRouter.delete('/submissions/:submissionId', authenticateAccessToken, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  await deleteSubmission(submissionId, res.locals.authUserId!);
  res.status(204).end();
});
