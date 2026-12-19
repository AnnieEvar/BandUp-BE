import type { CookieOptions, Request, Response } from 'express';
import { env } from '../../../../config/env.js';
import { accessTokenTtlSeconds } from '../../domain/token.service.js';

export const accessCookieName = 'bandup_access';
export const refreshCookieName = 'bandup_refresh';

const accessCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.isProduction || env.cookieSameSite === 'none',
  sameSite: env.cookieSameSite,
  path: '/api',
};

const refreshCookieOptions: CookieOptions = {
  ...accessCookieOptions,
  path: '/api/v1/auth',
};

function readCookie(req: Request, name: string): string | null {
  const cookies = req.get('cookie')?.split(';') ?? [];

  for (const cookie of cookies) {
    const [cookieName, ...valueParts] = cookie.trim().split('=');

    if (cookieName === name) {
      return valueParts.join('=') || null;
    }
  }

  return null;
}

export function getAccessTokenCookie(req: Request): string | null {
  return readCookie(req, accessCookieName);
}

export function getRefreshTokenCookie(req: Request): string | null {
  return readCookie(req, refreshCookieName);
}

export function setAccessTokenCookie(res: Response, token: string): void {
  res.cookie(accessCookieName, token, {
    ...accessCookieOptions,
    maxAge: accessTokenTtlSeconds * 1000,
  });
}

// The cookie lives as long as the session: rotating the token does not extend it.
export function setRefreshTokenCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(refreshCookieName, token, {
    ...refreshCookieOptions,
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(accessCookieName, accessCookieOptions);
  res.clearCookie(refreshCookieName, refreshCookieOptions);
}
