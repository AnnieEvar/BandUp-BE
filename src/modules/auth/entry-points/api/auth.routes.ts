import { Router } from 'express';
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

export const authRouter = Router();

const minimumPasswordLength = 8;
const maximumPasswordLength = 128;

function isRegistrationEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length <= 255 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  );
}

function isRegistrationPassword(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= minimumPasswordLength &&
    value.length <= maximumPasswordLength
  );
}

function isLoginPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maximumPasswordLength;
}

authRouter.post('/register', authRateLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};

  if (
    !isRegistrationEmail(email) ||
    !isRegistrationPassword(password)
  ) {
    res.status(400).json({
      message: 'A valid email and a password between 8 and 128 characters are required',
    });
    return;
  }

  const user = await registerUser(email, password);
  if (user === null) {
    res.status(409).json({ message: 'A user with this email already exists' });
    return;
  }

  res.status(201).json(user);
});

authRouter.post('/login', authRateLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || email.length > 255 || !isLoginPassword(password)) {
    res.status(400).json({ message: 'A valid email and password are required' });
    return;
  }

  const loginResult = await loginUser(email, password);
  if (loginResult === null) {
    res.status(401).json({ message: 'Invalid email or password' });
    return;
  }

  const { accessToken, refreshToken, ...user } = loginResult;
  setAccessTokenCookie(res, accessToken);
  setRefreshTokenCookie(res, refreshToken);
  res.set('Cache-Control', 'no-store').json(user);
});

authRouter.post('/refresh', authRateLimiter, async (req, res) => {
  const refreshToken = getRefreshTokenCookie(req);
  if (!refreshToken) {
    res.status(401).json({ message: 'Refresh token is missing' });
    return;
  }

  const accessToken = await refreshAccessToken(refreshToken);
  if (!accessToken) {
    res.status(401).json({ message: 'Refresh token is invalid or has expired' });
    return;
  }

  setAccessTokenCookie(res, accessToken);
  res.set('Cache-Control', 'no-store').json({ message: 'Access token refreshed' });
});

authRouter.post('/logout', (_req, res) => {
  clearAuthCookies(res);
  res.status(200).json({ message: 'Logged out successfully' });
});
