import { Router } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import { parseInput } from '../../../../shared/validation/parse.js';
import { authenticateAccessToken } from '../../../auth/entry-points/api/authentication.middleware.js';
import { changeMyProfile, getMyProfile } from '../../domain/user.service.js';
import { editProfileBody } from './request-schemas.js';

export const userRouter = Router();

function accountGone(): never {
  throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
}

userRouter.get('/me', authenticateAccessToken, async (_req, res) => {
  const user = await getMyProfile(res.locals.authUserId!);
  if (!user) accountGone();

  res.json(user);
});

userRouter.patch('/me', authenticateAccessToken, async (req, res) => {
  const body = parseInput(editProfileBody, req.body);
  const user = await changeMyProfile(res.locals.authUserId!, body);
  if (!user) accountGone();

  res.json(user);
});
