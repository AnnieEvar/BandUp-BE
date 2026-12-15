import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errors, ok } from '../../../../docs/common.js';
import { editProfileBody } from './request-schemas.js';
import { userProfile } from './response-schemas.js';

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
      summary: 'Change the current user display name',
      description: 'The forum requires a display name before posting or commenting.',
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
        500: errors.internal,
      },
    },
  },
};
