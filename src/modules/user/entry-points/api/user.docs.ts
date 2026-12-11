import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errors, ok } from '../../../../docs/common.js';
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
  },
};
