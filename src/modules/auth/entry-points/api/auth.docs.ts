import { z } from 'zod';
import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errorExample, errors, fail, message, ok } from '../../../../docs/common.js';
import { changePasswordBody, loginBody, passwordResetBody, passwordResetConfirmBody, registerBody, registerTeacherBody } from './request-schemas.js';
import { authUser } from './response-schemas.js';

const userExample = { id: 'b2fbc8dc-014f-4a4e-87f6-4f582b883712', email: 'student@example.com', role: 'STUDENT', status: 'ACTIVE', teacherStatus: null, verified: false };
const teacherExample = { id: '0f7e3c2a-5b1d-4c8e-9a6f-2d4b8e1c7a90', email: 'teacher@example.com', role: 'TEACHER', status: 'ACTIVE', teacherStatus: 'NONE', verified: false };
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
  '/api/v1/auth/register-teacher': {
    post: {
      tags: ['Auth'],
      operationId: 'registerTeacher',
      summary: 'Register a teacher account (TE-01)',
      description:
        'Same as register, but creates an ACTIVE TEACHER with a display name and teacherStatus NONE. The account cannot use teacher features until an admin approves an application: log in, then upload evidence (TE-02) and apply (TE-03). One email is one account with one role.',
      requestBody: {
        required: true,
        content: { 'application/json': { schema: registerTeacherBody, example: { email: 'teacher@example.com', password: 'example-password', displayName: 'Cô Lan IELTS' } } },
      },
      responses: {
        201: ok(authUser, 'Account created.', teacherExample),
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
        'Checks email and password, then starts a session. Sets bandup_access for 15 minutes (Path=/api) and bandup_refresh for 3 days (Path=/api/v1/auth). Both cookies are HttpOnly; Secure is enabled in production. The JSON response contains user information only. A deactivated account with the right password gets 403 ACCOUNT_DEACTIVATED.',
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
        401: fail('Wrong email or password, or the account was deleted (INVALID_CREDENTIALS).', errorExample('INVALID_CREDENTIALS', 'Invalid email or password')),
        403: fail(
          'The password is right but an admin deactivated the account (ACCOUNT_DEACTIVATED), or the Origin is not trusted (ORIGIN_NOT_ALLOWED).',
          errorExample('ACCOUNT_DEACTIVATED', 'This account has been deactivated'),
        ),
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
        'Reads bandup_refresh, checks its session and the account, then sets a new access cookie and a new bandup_refresh (rotation). The session still ends 3 days after login. Sending a refresh token that was already replaced logs that session out, unless it arrives within 30 seconds of the rotation (two tabs refreshing together); then only a new access cookie is set. On 401 both cookies are cleared.',
      security: [{ RefreshCookie: [] }],
      responses: {
        200: {
          ...ok(message, 'New access cookie issued.', { message: 'Access token refreshed' }),
          headers: z.object({
            'Set-Cookie': z.string().meta({
              description: 'bandup_access, and usually a new bandup_refresh with the remaining session lifetime as Max-Age.',
              example: 'bandup_access=<new-access-token>; Max-Age=900; Path=/api; HttpOnly; SameSite=Lax',
            }),
            'Cache-Control': noStore,
          }),
        },
        401: fail(
          'Refresh cookie missing, unknown, expired, revoked or reused, or account unavailable (UNAUTHENTICATED).',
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
        'Ends the session of bandup_refresh on the server and clears both cookies. Works even without a valid token. An access token already issued stays valid until it expires (at most 15 minutes).',
      responses: {
        200: ok(message, 'Cookies cleared.', { message: 'Logged out successfully' }),
        403: errors.origin,
        500: errors.internal,
      },
    },
  },
  '/api/v1/auth/password': {
    put: {
      tags: ['Auth'],
      operationId: 'changePassword',
      summary: 'Change the password of the current account',
      description:
        'Needs the access cookie and the current password. Every other session of the account is logged out; the session of this browser (its bandup_refresh) is kept.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: changePasswordBody, example: { currentPassword: 'old-password', newPassword: 'new-password' } } },
      },
      responses: {
        204: { description: 'Password changed. No body.' },
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.origin,
        422: fail('The current password is not correct (WRONG_PASSWORD).', errorExample('WRONG_PASSWORD', 'The current password is not correct', [{ path: 'currentPassword', message: 'Not correct' }])),
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
  '/api/v1/auth/password-reset': {
    post: {
      tags: ['Auth'],
      operationId: 'requestPasswordReset',
      summary: 'Email a link to set a new password',
      description:
        'Always 202, whether or not the email has an account, so nobody can learn which emails are registered. For an ACTIVE account the BE emails a link to {APP_URL}/reset-password?token=…, valid for 30 minutes and once. At most one email per account every 5 minutes; a new link replaces the previous one. Deactivated or deleted accounts get no email.',
      requestBody: { required: true, content: { 'application/json': { schema: passwordResetBody, example: { email: 'student@example.com' } } } },
      responses: {
        202: ok(message, 'Accepted. The same answer for every email.', { message: 'If an account uses this email, a reset link has been sent' }),
        400: errors.validation,
        403: errors.origin,
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
  '/api/v1/auth/password-reset/confirm': {
    post: {
      tags: ['Auth'],
      operationId: 'confirmPasswordReset',
      summary: 'Set a new password with the token from the email',
      description:
        'Sets the new password, uses up the token and logs the account out of every device. Log in again with the new password afterwards.',
      requestBody: {
        required: true,
        content: { 'application/json': { schema: passwordResetConfirmBody, example: { token: '<token from the link>', newPassword: 'new-password-123' } } },
      },
      responses: {
        204: { description: 'Password changed. No body.' },
        400: fail(
          'Invalid body (VALIDATION_FAILED), or the token is unknown, expired or already used (RESET_TOKEN_INVALID).',
          errorExample('RESET_TOKEN_INVALID', 'This reset link is invalid or has expired', [{ path: 'token', message: 'Invalid or expired' }]),
        ),
        403: errors.origin,
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
};
