import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify, errors } from 'jose';
import { env } from '../../../config/env.js';

const accessSigningKey = new TextEncoder().encode(env.jwtAccessSecret);

// Single source of truth for token lifetimes; cookies reuse these values.
export const accessTokenTtlSeconds = 15 * 60;
export const refreshTokenTtlSeconds = 3 * 24 * 60 * 60;

export async function createAccessToken(userId: string): Promise<string> {
  return new SignJWT({ tokenType: 'access' })
    .setProtectedHeader({ typ: 'JWT', alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(env.jwtIssuer)
    .setAudience(env.jwtAudience)
    .setIssuedAt()
    .setExpirationTime(`${accessTokenTtlSeconds}s`)
    .sign(accessSigningKey);
}

export async function verifyAccessToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, accessSigningKey, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      requiredClaims: ['sub', 'exp', 'tokenType'],
    });

    if (typeof payload.sub !== 'string' || payload.sub === '' || payload.tokenType !== 'access') {
      return null;
    }

    return payload.sub;
  } catch (error) {
    if (error instanceof errors.JOSEError) return null;
    throw error;
  }
}

// The refresh token is a random string, not a JWT: the sessions table decides whether it is still valid.
export function createRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
