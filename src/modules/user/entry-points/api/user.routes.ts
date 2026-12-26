import { Router } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import { parseInput } from '../../../../shared/validation/parse.js';
import { perUserLimit } from '../../../../middlewares/per-user-rate-limit.middleware.js';
import { authenticateAccessToken } from '../../../auth/entry-points/api/authentication.middleware.js';
import { requireRole } from '../../../auth/entry-points/api/authorization.middleware.js';
import { createAvatarUpload } from '../../../media/domain/media.service.js';
import { changeLearningTargets, changeMyProfile, changeUserStatus, findActiveUser, getLearningTargets, listUsers } from '../../domain/user.service.js';
import { avatarUploadBody, editProfileBody, learningTargetsBody, listUsersQuery, userIdParams, userStatusBody } from './request-schemas.js';

export const userRouter = Router();

// Mounted behind the ADMIN check in app.ts.
export const adminUserRouter = Router();

function accountGone(): never {
  throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
}

userRouter.get('/me', authenticateAccessToken, async (_req, res) => {
  const user = await findActiveUser(res.locals.authUserId!);
  if (!user) accountGone();

  res.json(user);
});

userRouter.patch('/me', authenticateAccessToken, async (req, res) => {
  const body = parseInput(editProfileBody, req.body);
  const user = await changeMyProfile(res.locals.authUserId!, body);
  if (!user) accountGone();

  res.json(user);
});

userRouter.post('/me/avatar-upload', authenticateAccessToken, perUserLimit(10), async (req, res) => {
  const { contentType, size } = parseInput(avatarUploadBody, req.body);
  if (!await findActiveUser(res.locals.authUserId!)) accountGone();

  res.status(201).json(await createAvatarUpload(res.locals.authUserId!, contentType, size));
});

const student = [authenticateAccessToken, requireRole(['STUDENT'])];

userRouter.get('/me/learning-targets', ...student, async (_req, res) => {
  res.json(await getLearningTargets(res.locals.authUserId!));
});

userRouter.put('/me/learning-targets', ...student, perUserLimit(10), async (req, res) => {
  const body = parseInput(learningTargetsBody, req.body);
  res.json(await changeLearningTargets(res.locals.authUserId!, body));
});

adminUserRouter.get('/', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listUsersQuery, req.query);
  res.json(await listUsers(filter, page, pageSize));
});

adminUserRouter.put('/:userId/status', async (req, res) => {
  const { userId } = parseInput(userIdParams, req.params);
  const { status } = parseInput(userStatusBody, req.body);
  res.json(await changeUserStatus(userId, status));
});
