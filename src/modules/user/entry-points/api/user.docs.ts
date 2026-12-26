import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errorExample, errors, fail, ok } from '../../../../docs/common.js';
import { uploadResponse } from '../../../media/entry-points/api/response-schemas.js';
import { avatarUploadBody, editProfileBody, learningTargetsBody, listUsersQuery, userIdParams, userStatusBody } from './request-schemas.js';
import { adminUser, adminUserPage, learningTargets, userProfile } from './response-schemas.js';

const mediaInvalid = fail(
  'The avatar file is missing, of the wrong type or larger than 2 MB (MEDIA_INVALID).',
  errorExample('MEDIA_INVALID', 'The file cannot be used', [{ path: 'avatarUrl', message: 'File not found in storage' }]),
);

export const userPaths: ZodOpenApiPathsObject = {
  '/api/v1/users/me': {
    get: {
      tags: ['Users'],
      operationId: 'getMyProfile',
      summary: 'Read the current user profile',
      description: 'Reads the current profile from the database. Deleted or deactivated accounts are rejected.',
      security: accessCookie,
      responses: {
        200: ok(userProfile, 'Current profile.'),
        401: errors.unauthenticated,
        500: errors.internal,
      },
    },
    patch: {
      tags: ['Users'],
      operationId: 'editMyProfile',
      summary: 'Change the current user display name or avatar',
      description:
        'The forum requires a display name before posting or commenting. avatarUrl must come from POST /users/me/avatar-upload of the same account; null removes the avatar.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: editProfileBody, example: { displayName: 'Quoc An' } } },
      },
      responses: {
        200: ok(userProfile, 'Updated profile.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.origin,
        422: mediaInvalid,
        500: errors.internal,
        503: fail('Storage is not configured or unavailable (STORAGE_NOT_CONFIGURED, STORAGE_UNAVAILABLE).'),
      },
    },
  },
  '/api/v1/users/me/avatar-upload': {
    post: {
      tags: ['Users'],
      operationId: 'createAvatarUpload',
      summary: 'Get a presigned URL to upload an avatar',
      description:
        'Like MD-01 but for any logged-in user: JPEG, PNG or WebP up to 2 MB, stored in the public bucket under the user id. PUT the file within 5 minutes, then send `url` as avatarUrl in PATCH /users/me.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: avatarUploadBody, example: { contentType: 'image/jpeg', size: 120000 } } },
      },
      responses: {
        201: ok(uploadResponse, 'Created.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.origin,
        429: errors.rateLimited,
        500: errors.internal,
        503: fail('Storage is not configured (STORAGE_NOT_CONFIGURED).'),
      },
    },
  },
  '/api/v1/users/me/learning-targets': {
    get: {
      tags: ['Users'],
      operationId: 'getLearningTargets',
      summary: 'Read my target bands and exam date (LT-01, STUDENT)',
      description: 'Before the first save every field is null. Rules: docs/specs/learning-targets.md.',
      security: accessCookie,
      responses: {
        200: ok(learningTargets, 'Current targets.'),
        401: errors.unauthenticated,
        403: fail('Not a STUDENT (FORBIDDEN).'),
        500: errors.internal,
      },
    },
    put: {
      tags: ['Users'],
      operationId: 'changeLearningTargets',
      summary: 'Set my target bands and exam date (LT-02, STUDENT)',
      description: 'Replaces every target. The exam date cannot be before today (Vietnam time); a saved date that has passed is still returned.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: learningTargetsBody,
            example: { bands: { overall: 7, listening: 7.5, reading: 7.5, writing: 6.5, speaking: 6.5 }, examDate: '2027-03-20' },
          },
        },
      },
      responses: {
        200: ok(learningTargets, 'Saved targets.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: fail('Not a STUDENT (FORBIDDEN), or ORIGIN_NOT_ALLOWED.'),
        429: errors.rateLimited,
        500: errors.internal,
      },
    },
  },
  '/api/v1/admin/users': {
    get: {
      tags: ['Admin Users'],
      operationId: 'listUsers',
      summary: 'List accounts',
      description: 'Newest first. Deleted accounts are not listed.',
      security: accessCookie,
      requestParams: { query: listUsersQuery },
      responses: {
        200: ok(adminUserPage, 'One page of accounts.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.notAdmin,
        500: errors.internal,
      },
    },
  },
  '/api/v1/admin/users/{userId}/status': {
    put: {
      tags: ['Admin Users'],
      operationId: 'changeUserStatus',
      summary: 'Deactivate or reactivate an account',
      description:
        'DEACTIVATED revokes every session of the account and blocks login (403 ACCOUNT_DEACTIVATED). Routes re-read the account on each request, so its access cookie stops working at once (it is treated as a guest on public pages). Forum posts and comments stay. Sending the current status changes nothing.',
      security: accessCookie,
      requestParams: { path: userIdParams },
      requestBody: {
        required: true,
        content: { 'application/json': { schema: userStatusBody, example: { status: 'DEACTIVATED' } } },
      },
      responses: {
        200: ok(adminUser, 'The account after the change.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.notAdmin,
        404: fail('No such account, or it was deleted (NOT_FOUND).'),
        409: fail('The account is an ADMIN (ADMIN_PROTECTED).', errorExample('ADMIN_PROTECTED', 'Admin accounts cannot be deactivated')),
        500: errors.internal,
      },
    },
  },
};
