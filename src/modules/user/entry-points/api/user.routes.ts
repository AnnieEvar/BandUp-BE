import { Router } from 'express';
import { authenticateAccessToken } from '../../../auth/entry-points/api/authentication.middleware.js';
import { getMyProfile } from '../../domain/user.service.js';

export const userRouter = Router();

userRouter.get('/me', authenticateAccessToken, async (_req, res) => {
  const user = await getMyProfile(res.locals.authUserId!);

  if (!user) {
    res.status(401).json({ message: 'Account is no longer available' });
    return;
  }

  res.json(user);
});
