import type { RequestHandler } from 'express';
import { env } from '../../../../config/env.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export const requireTrustedOrigin: RequestHandler = (req, res, next) => {
  if (safeMethods.has(req.method)) {
    next();
    return;
  }

  const origin = req.get('Origin');

  if (!origin || !env.trustedOrigins.includes(origin)) {
    res.status(403).json({
      message: 'Request origin is not allowed',
    });
    return;
  }

  next();
};
