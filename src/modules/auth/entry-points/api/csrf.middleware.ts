import type { RequestHandler } from 'express';
import { env } from '../../../../config/env.js';
import { AppError } from '../../../../shared/errors/app-error.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export const requireTrustedOrigin: RequestHandler = (req, _res, next) => {
  if (safeMethods.has(req.method)) {
    next();
    return;
  }

  const origin = req.get('Origin');

  if (!origin || !env.trustedOrigins.includes(origin)) {
    throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed');
  }

  next();
};
