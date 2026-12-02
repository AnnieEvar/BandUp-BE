import type { RequestHandler } from 'express';
import { getAccessTokenCookie } from './cookie.helper.js';
import { verifyAccessToken } from '../../domain/token.service.js';

export const authenticateAccessToken: RequestHandler = async (
  req,
  res,
  next,
) => {
  const token = getAccessTokenCookie(req);

  if (!token) {
    res.status(401).json({
      message: 'Access token is missing',
    });
    return;
  }

  const userId = await verifyAccessToken(token);
  if (!userId) {
    res.status(401).json({
      message: 'Access token is invalid or has expired',
    });
    return;
  }

  res.locals.authUserId = userId;
  next();
};
