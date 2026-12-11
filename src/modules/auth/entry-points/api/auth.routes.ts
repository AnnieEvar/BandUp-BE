import { Router } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  loginUser,
  refreshAccessToken,
  registerUser,
} from '../../domain/auth.service.js';
import {
  clearAuthCookies,
  getRefreshTokenCookie,
  setAccessTokenCookie,
  setRefreshTokenCookie,
} from './cookie.helper.js';
import { authRateLimiter } from './rate-limit.middleware.js';
import { loginBody, registerBody } from './request-schemas.js';

export const authRouter = Router();

authRouter.post('/register', authRateLimiter, async (req, res) => {
  const { email, password } = parseInput(registerBody, req.body ?? {});
  const user = await registerUser(email, password);
  if (user === null) {
    throw new AppError(409, 'EMAIL_TAKEN', 'A user with this email already exists');
  }

  res.status(201).json(user);
});

authRouter.post('/login', authRateLimiter, async (req, res) => {
  const { email, password } = parseInput(loginBody, req.body ?? {});
  const loginResult = await loginUser(email, password);
  if (loginResult === null) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const { accessToken, refreshToken, ...user } = loginResult;
  setAccessTokenCookie(res, accessToken);
  setRefreshTokenCookie(res, refreshToken);
  res.set('Cache-Control', 'no-store').json(user);
});

authRouter.post('/refresh', authRateLimiter, async (req, res) => {
  const refreshToken = getRefreshTokenCookie(req);
  if (!refreshToken) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token is missing');
  }

  const accessToken = await refreshAccessToken(refreshToken);
  if (!accessToken) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token is invalid or has expired');
  }

  setAccessTokenCookie(res, accessToken);
  res.set('Cache-Control', 'no-store').json({ message: 'Access token refreshed' });
});

authRouter.post('/logout', (_req, res) => {
  clearAuthCookies(res);
  res.status(200).json({ message: 'Logged out successfully' });
});
