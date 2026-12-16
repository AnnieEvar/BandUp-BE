import { rateLimit } from 'express-rate-limit';

// Counts per account, so it must run after authenticateAccessToken. Off in tests unless enabled.
export function perUserLimit(maxPerMinute: number, enabled = process.env.NODE_ENV !== 'test') {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: maxPerMinute,
    keyGenerator: (_req, res) => res.locals.authUserId as string,
    skip: () => !enabled,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please slow down', details: [] } },
  });
}
