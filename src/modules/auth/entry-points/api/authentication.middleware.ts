import type { RequestHandler } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import { getAccessTokenCookie } from './cookie.helper.js';
import { verifyAccessToken } from '../../domain/token.service.js';

export const authenticateAccessToken: RequestHandler = async (
  req,
  res,
  next,
) => {
  const token = getAccessTokenCookie(req);

  if (!token) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Access token is missing');
  }

  const userId = await verifyAccessToken(token);
  if (!userId) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Access token is invalid or has expired');
  }

  res.locals.authUserId = userId;
  next();
};

// For public pages: a valid cookie identifies the user, anything else is treated as a guest.
export const readAccessTokenIfPresent: RequestHandler = async (req, res, next) => {
  const token = getAccessTokenCookie(req);
  const userId = token ? await verifyAccessToken(token) : null;
  if (userId) res.locals.authUserId = userId;
  next();
};
