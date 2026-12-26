import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import { authenticateAccessToken, readAccessTokenIfPresent } from '../../../auth/entry-points/api/authentication.middleware.js';
import { requireApprovedTeacher, requireRole } from '../../../auth/entry-points/api/authorization.middleware.js';
import { editGrading, gradeSubmission, listGradingQueue, listMyGradings } from '../../domain/grading.service.js';
import { createComment, deleteComment, editComment, listComments } from '../../domain/comment.service.js';
import { getSection, listSections } from '../../domain/section.service.js';
import {
  changeVisibility,
  createSubmission,
  deleteSubmission,
  editSubmission,
  getSubmission,
  listPublicSubmissions,
  listMySubmissions,
} from '../../domain/submission.service.js';
import { voteComment, voteSubmission } from '../../domain/vote.service.js';
import { perUserLimit } from '../../../../middlewares/per-user-rate-limit.middleware.js';
import {
  commentIdParams,
  createCommentBody,
  createSubmissionBody,
  editCommentBody,
  editGradingBody,
  editSubmissionBody,
  gradeBody,
  gradingQueueQuery,
  myGradingsQuery,
  forumSectionIdParams,
  listSectionsQuery,
  submitHeaders,
  listSubmissionsQuery,
  mySubmissionsQuery,
  submissionIdParams,
  visibilityBody,
} from './request-schemas.js';

export const forumRouter = Router();

// Mounted behind authenticateAccessToken and requireApprovedTeacher in app.ts.
export const teacherRouter = Router();

const student = [authenticateAccessToken, requireRole(['STUDENT'])];
const submitLimit = perUserLimit(5);
const editLimit = perUserLimit(10);
const commentLimit = perUserLimit(10);
const voteLimit = perUserLimit(60);
const teacher = [authenticateAccessToken, requireApprovedTeacher];
const gradeLimit = perUserLimit(10);

forumRouter.get('/sections', readAccessTokenIfPresent, async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listSectionsQuery, req.query);
  res.json(await listSections(filter, page, pageSize, res.locals.authUserId));
});

forumRouter.get('/sections/:sectionId', readAccessTokenIfPresent, async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  res.json(await getSection(sectionId, res.locals.authUserId));
});

forumRouter.post('/sections/:sectionId/submissions', ...student, submitLimit, async (req, res) => {
  const { sectionId } = parseInput(forumSectionIdParams, req.params);
  const { 'idempotency-key': idempotencyKey } = parseInput(submitHeaders, req.headers);
  const body = parseInput(createSubmissionBody, req.body);
  const { created, submission } = await createSubmission(sectionId, res.locals.authUserId!, body, idempotencyKey);
  res.status(created ? 201 : 200).json(submission);
});

forumRouter.get('/submissions', readAccessTokenIfPresent, async (req, res) => {
  const { page, pageSize, sort, ...filter } = parseInput(listSubmissionsQuery, req.query);
  res.json(await listPublicSubmissions(filter, sort, page, pageSize, res.locals.authUserId));
});

forumRouter.get('/me/submissions', ...student, async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(mySubmissionsQuery, req.query);
  res.json(await listMySubmissions(res.locals.authUserId!, filter, page, pageSize));
});

forumRouter.get('/submissions/:submissionId', readAccessTokenIfPresent, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  res.json(await getSubmission(submissionId, res.locals.authUserId));
});

forumRouter.patch('/submissions/:submissionId', authenticateAccessToken, editLimit, async (req, res) => {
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

forumRouter.post('/submissions/:submissionId/grading', ...teacher, gradeLimit, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  const body = parseInput(gradeBody, req.body);
  res.status(201).json(await gradeSubmission(submissionId, res.locals.authUserId!, body));
});

forumRouter.put('/submissions/:submissionId/grading', ...teacher, gradeLimit, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  const body = parseInput(editGradingBody, req.body);
  res.json(await editGrading(submissionId, res.locals.authUserId!, body));
});

teacherRouter.get('/grading-queue', async (req, res) => {
  const { page, pageSize, sort, ...filter } = parseInput(gradingQueueQuery, req.query);
  res.json(await listGradingQueue(filter, sort, page, pageSize));
});

teacherRouter.get('/gradings', async (req, res) => {
  const { page, pageSize } = parseInput(myGradingsQuery, req.query);
  res.json(await listMyGradings(res.locals.authUserId!, page, pageSize));
});

forumRouter.get('/submissions/:submissionId/comments', readAccessTokenIfPresent, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  res.json(await listComments(submissionId, res.locals.authUserId));
});

forumRouter.post('/submissions/:submissionId/comments', authenticateAccessToken, commentLimit, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  const body = parseInput(createCommentBody, req.body);
  res.status(201).json(await createComment(submissionId, res.locals.authUserId!, body));
});

forumRouter.patch('/comments/:commentId', authenticateAccessToken, editLimit, async (req, res) => {
  const { commentId } = parseInput(commentIdParams, req.params);
  const { content } = parseInput(editCommentBody, req.body);
  res.json(await editComment(commentId, res.locals.authUserId!, content));
});

forumRouter.delete('/comments/:commentId', authenticateAccessToken, async (req, res) => {
  const { commentId } = parseInput(commentIdParams, req.params);
  await deleteComment(commentId, res.locals.authUserId!);
  res.status(204).end();
});

forumRouter.put('/submissions/:submissionId/vote', authenticateAccessToken, voteLimit, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  res.json(await voteSubmission(submissionId, res.locals.authUserId!, true));
});

forumRouter.delete('/submissions/:submissionId/vote', authenticateAccessToken, voteLimit, async (req, res) => {
  const { submissionId } = parseInput(submissionIdParams, req.params);
  res.json(await voteSubmission(submissionId, res.locals.authUserId!, false));
});

forumRouter.put('/comments/:commentId/vote', authenticateAccessToken, voteLimit, async (req, res) => {
  const { commentId } = parseInput(commentIdParams, req.params);
  res.json(await voteComment(commentId, res.locals.authUserId!, true));
});

forumRouter.delete('/comments/:commentId/vote', authenticateAccessToken, voteLimit, async (req, res) => {
  const { commentId } = parseInput(commentIdParams, req.params);
  res.json(await voteComment(commentId, res.locals.authUserId!, false));
});
