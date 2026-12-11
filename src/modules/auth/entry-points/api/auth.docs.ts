import { z } from 'zod';
import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { errorExample, errors, fail, message, ok } from '../../../../docs/common.js';
import { loginBody, registerBody } from './request-schemas.js';
import { authUser } from './response-schemas.js';

const userExample = { id: 'b2fbc8dc-014f-4a4e-87f6-4f582b883712', email: 'student@example.com', role: 'STUDENT', status: 'ACTIVE' };
const credentialsExample = { email: 'student@example.com', password: 'example-password' };
const noStore = z.string().meta({ description: 'Authentication responses must not be cached.', example: 'no-store' });

export const authPaths: ZodOpenApiPathsObject = {
  '/api/v1/auth/register': {
    post: {
      tags: ['Auth'],
      operationId: 'registerUser',
      summary: 'Register an active student account',
      description:
        'Trims and lowercases the email, hashes the password with Argon2, and creates an ACTIVE STUDENT. A role supplied in the body is ignored. Registration does not set authentication cookies; call login next.',
      requestBody: { required: true, content: { 'application/json': { schema: registerBody, example: credentialsExample } } },
      responses: {
        201: ok(authUser, 'Account created.', userExample),
        400: errors.validation,
        403: errors.origin,
        409: fail('The normalized email is already registered (EMAIL_TAKEN).', errorExample('EMAIL_TAKEN', 'A user with this email already exists')),
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
  '/api/v1/auth/login': {
    post: {
      tags: ['Auth'],
      operationId: 'loginUser',
      summary: 'Log in and set authentication cookies',
      description:
        'Checks email, password and account availability. Sets bandup_access for 15 minutes (Path=/api) and bandup_refresh for 3 days (Path=/api/v1/auth). Both cookies are HttpOnly; Secure is enabled in production. The JSON response contains user information only.',
      requestBody: { required: true, content: { 'application/json': { schema: loginBody, example: credentialsExample } } },
      responses: {
        200: {
          ...ok(authUser, 'Logged in. The browser stores both cookies.', userExample),
          headers: z.object({
            'Set-Cookie': z.string().meta({
              description: 'Two Set-Cookie headers: bandup_access (Max-Age=900, Path=/api) and bandup_refresh (Max-Age=259200, Path=/api/v1/auth).',
              example: 'bandup_access=<access-token>; Max-Age=900; Path=/api; HttpOnly; SameSite=Lax',
            }),
            'Cache-Control': noStore,
          }),
        },
        400: errors.validation,
        401: fail('Invalid credentials or account unavailable (INVALID_CREDENTIALS).', errorExample('INVALID_CREDENTIALS', 'Invalid email or password')),
        403: errors.origin,
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
  '/api/v1/auth/refresh': {
    post: {
      tags: ['Auth'],
      operationId: 'refreshAccessToken',
      summary: 'Issue a new access cookie',
      description:
        'Reads bandup_refresh, verifies it and checks the account in the database, then sets a new access cookie. The refresh token is not rotated and its 3-day expiry is not extended.',
      security: [{ RefreshCookie: [] }],
      responses: {
        200: {
          ...ok(message, 'New access cookie issued.', { message: 'Access token refreshed' }),
          headers: z.object({
            'Set-Cookie': z.string().meta({ example: 'bandup_access=<new-access-token>; Max-Age=900; Path=/api; HttpOnly; SameSite=Lax' }),
            'Cache-Control': noStore,
          }),
        },
        401: fail(
          'Refresh cookie missing, invalid or expired, or account unavailable (UNAUTHENTICATED).',
          errorExample('UNAUTHENTICATED', 'Refresh token is invalid or has expired'),
        ),
        403: errors.origin,
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
  '/api/v1/auth/logout': {
    post: {
      tags: ['Auth'],
      operationId: 'logoutUser',
      summary: 'Clear both authentication cookies',
      description:
        'Works even without a valid token. Tokens are stateless: a copied token is not revoked server-side and stays usable until it expires.',
      responses: {
        200: ok(message, 'Cookies cleared.', { message: 'Logged out successfully' }),
        403: errors.origin,
      },
    },
  },
};
