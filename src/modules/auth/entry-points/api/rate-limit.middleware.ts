import { rateLimit } from 'express-rate-limit';

const fifteenMinutes = 15 * 60 * 1000;

// Counts per IP, so TRUST_PROXY must match the proxies in front of the API (docs/specs/deploy.md 3.3).
export function ipLimit(maxPer15Minutes: number) {
  return rateLimit({
    windowMs: fifteenMinutes,
    limit: maxPer15Minutes,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests from this IP, please try again after 15 minutes',
        details: [],
      },
    },
  });
}

export const signInLimiter = ipLimit(50);

// Refresh runs on its own every ~15 minutes per tab; with its own counter it cannot use up the sign-in quota.
export const refreshLimiter = ipLimit(300);
