import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import { perUserLimit } from '../../../../middlewares/per-user-rate-limit.middleware.js';
import {
  createApplicationUploads,
  decide,
  getApplicationForAdmin,
  getMyApplication,
  listApplications,
  submitApplication,
} from '../../domain/teacher-application.service.js';
import { applicationBody, applicationIdParams, decisionBody, evidenceUploadBody, listApplicationsQuery } from './request-schemas.js';

// Mounted behind the TEACHER check in app.ts.
export const teacherApplicationRouter = Router();

// Mounted behind the ADMIN check in app.ts.
export const adminTeacherApplicationRouter = Router();

teacherApplicationRouter.post('/uploads', perUserLimit(10), async (req, res) => {
  const { files } = parseInput(evidenceUploadBody, req.body);
  res.status(201).json(await createApplicationUploads(res.locals.authUserId!, files));
});

teacherApplicationRouter.post('/', perUserLimit(5), async (req, res) => {
  const body = parseInput(applicationBody, req.body);
  res.status(201).json(await submitApplication(res.locals.authUserId!, body));
});

teacherApplicationRouter.get('/', async (_req, res) => {
  res.json(await getMyApplication(res.locals.authUserId!));
});

adminTeacherApplicationRouter.get('/', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listApplicationsQuery, req.query);
  res.json(await listApplications(filter, page, pageSize));
});

adminTeacherApplicationRouter.get('/:applicationId', async (req, res) => {
  const { applicationId } = parseInput(applicationIdParams, req.params);
  res.json(await getApplicationForAdmin(applicationId));
});

adminTeacherApplicationRouter.put('/:applicationId/decision', async (req, res) => {
  const { applicationId } = parseInput(applicationIdParams, req.params);
  const decision = parseInput(decisionBody, req.body);
  res.json(await decide(applicationId, decision));
});
