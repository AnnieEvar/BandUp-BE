import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errors, fail, ok } from '../../../../docs/common.js';
import { uploadBody } from './request-schemas.js';
import { uploadResponse } from './response-schemas.js';

export const mediaPaths: ZodOpenApiPathsObject = {
  '/api/v1/admin/uploads': {
    post: {
      tags: ['Media'],
      operationId: 'createUpload',
      summary: '[MD-01] Get a presigned URL to upload a file',
      description:
        'Does not receive the file. Returns a presigned PUT URL (5 minutes) and the public url of the future file. The browser uploads straight to storage, then sends `url` when saving the section, group or cover.\n\nRules: docs/specs/media-upload.md.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: uploadBody, example: { kind: 'AUDIO', contentType: 'audio/mp4', size: 5159525 } } },
      },
      responses: {
        201: ok(uploadResponse, 'Created.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.notAdmin,
        500: errors.internal,
        503: fail('Storage is not configured (STORAGE_NOT_CONFIGURED).'),
      },
    },
  },
};
