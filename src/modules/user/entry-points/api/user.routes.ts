import { Router } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import { authenticateAccessToken } from '../../../auth/entry-points/api/authentication.middleware.js';
import { getMyProfile } from '../../domain/user.service.js';

export const userRouter = Router();

userRouter.get('/me', authenticateAccessToken, async (_req, res) => {
  const user = await getMyProfile(res.locals.authUserId!);

  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Account is no longer available');
  }

  res.json(user);
});
