import { Router } from 'express';
import { AppError } from '../../../../shared/errors/app-error.js';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  changePassword,
  loginUser,
  logoutSession,
  refreshSession,
  registerUser,
} from '../../domain/auth.service.js';
import { confirmPasswordReset, requestPasswordReset } from '../../domain/password.service.js';
import { authenticateAccessToken } from './authentication.middleware.js';
import {
  clearAuthCookies,
  getRefreshTokenCookie,
  setAccessTokenCookie,
  setRefreshTokenCookie,
} from './cookie.helper.js';
import { perUserLimit } from '../../../../middlewares/per-user-rate-limit.middleware.js';
import { refreshLimiter, signInLimiter } from './rate-limit.middleware.js';
import {
  changePasswordBody,
  loginBody,
  passwordResetBody,
  passwordResetConfirmBody,
  registerBody,
  registerTeacherBody,
} from './request-schemas.js';

export const authRouter = Router();

authRouter.post('/register', signInLimiter, async (req, res) => {
  const { email, password } = parseInput(registerBody, req.body ?? {});
  const user = await registerUser(email, password);
  if (user === null) {
    throw new AppError(409, 'EMAIL_TAKEN', 'A user with this email already exists');
  }

  res.status(201).json(user);
});

authRouter.post('/register-teacher', signInLimiter, async (req, res) => {
  const { email, password, displayName } = parseInput(registerTeacherBody, req.body ?? {});
  const user = await registerUser(email, password, { displayName });
  if (user === null) {
    throw new AppError(409, 'EMAIL_TAKEN', 'A user with this email already exists');
  }

  res.status(201).json(user);
});

authRouter.post('/login', signInLimiter, async (req, res) => {
  const { email, password } = parseInput(loginBody, req.body ?? {});
  const loginResult = await loginUser(email, password);
  if (loginResult === null) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  setAccessTokenCookie(res, loginResult.accessToken);
  setRefreshTokenCookie(res, loginResult.refresh.token, loginResult.refresh.expiresAt);
  res.set('Cache-Control', 'no-store').json(loginResult.user);
});

authRouter.post('/refresh', refreshLimiter, async (req, res) => {
  const refreshToken = getRefreshTokenCookie(req);
  if (!refreshToken) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token is missing');
  }

  const result = await refreshSession(refreshToken);
  if (!result) {
    clearAuthCookies(res);
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token is invalid or has expired');
  }

  setAccessTokenCookie(res, result.accessToken);
  if (result.refresh) setRefreshTokenCookie(res, result.refresh.token, result.refresh.expiresAt);
  res.set('Cache-Control', 'no-store').json({ message: 'Access token refreshed' });
});

authRouter.post('/logout', async (req, res) => {
  await logoutSession(getRefreshTokenCookie(req));
  clearAuthCookies(res);
  res.status(200).json({ message: 'Logged out successfully' });
});

authRouter.put('/password', authenticateAccessToken, perUserLimit(5), async (req, res) => {
  const { currentPassword, newPassword } = parseInput(changePasswordBody, req.body ?? {});
  await changePassword(res.locals.authUserId!, currentPassword, newPassword, getRefreshTokenCookie(req));
  res.status(204).end();
});

authRouter.post('/password-reset', signInLimiter, async (req, res) => {
  const { email } = parseInput(passwordResetBody, req.body ?? {});
  await requestPasswordReset(email);
  res.status(202).json({ message: 'If an account uses this email, a reset link has been sent' });
});

authRouter.post('/password-reset/confirm', signInLimiter, async (req, res) => {
  const { token, newPassword } = parseInput(passwordResetConfirmBody, req.body ?? {});
  await confirmPasswordReset(token, newPassword);
  res.status(204).end();
});
