import { createDocument, type ZodOpenApiPathsObject } from 'zod-openapi';
import { authPaths } from '../modules/auth/entry-points/api/auth.docs.js';
import { mediaPaths } from '../modules/media/entry-points/api/media.docs.js';
import { practicePaths } from '../modules/practice/entry-points/api/practice.docs.js';
import { forumSectionPaths } from '../modules/question-bank/entry-points/api/forum-section.docs.js';
import { forumPaths } from '../modules/forum/entry-points/api/forum.docs.js';
import { questionBankPaths } from '../modules/question-bank/entry-points/api/question-bank.docs.js';
import { userPaths } from '../modules/user/entry-points/api/user.docs.js';
import { teacherApplicationPaths } from '../modules/teacher/entry-points/api/teacher-application.docs.js';
import { message, ok } from './common.js';

const systemPaths: ZodOpenApiPathsObject = {
  '/': {
    get: {
      tags: ['System'],
      operationId: 'getApiStatus',
      summary: 'Check API availability',
      responses: { 200: ok(message, 'The HTTP server is running. This does not check the database.', { message: 'BandUp API is running' }) },
    },
  },
};

export const apiPaths: ZodOpenApiPathsObject = {
  ...systemPaths,
  ...authPaths,
  ...userPaths,
  ...teacherApplicationPaths,
  ...questionBankPaths,
  ...forumSectionPaths,
  ...mediaPaths,
  ...practicePaths,
  ...forumPaths,
};

export const openapiDocument = createDocument({
  openapi: '3.1.0',
  info: {
    title: 'BandUp API',
    version: '0.2.0',
    description: [
      'Generated from the Zod schemas in src/modules/*/entry-points/api. Business rules are in docs/specs.',
      'To test authentication here, call POST /api/v1/auth/register if needed, then POST /api/v1/auth/login. The browser keeps the HttpOnly cookies and sends them with the next requests. Do not paste cookie values into the Authorize dialog.',
      'Refresh is explicit: call POST /api/v1/auth/refresh when the access cookie has expired.',
    ].join('\n\n'),
  },
  servers: [
    { url: '/', description: 'Current backend origin (recommended for Swagger UI)' },
    { url: 'http://localhost:3000', description: 'Local development server' },
  ],
  tags: [
    { name: 'System', description: 'API availability.' },
    { name: 'Auth', description: 'Register, log in, refresh access, log out, change or reset the password.' },
    { name: 'Users', description: 'Read and change the authenticated user profile and avatar.' },
    { name: 'Admin Users', description: 'List accounts and deactivate or reactivate them. Admin only.' },
    { name: 'Teacher Applications', description: 'Upload evidence and apply to become a verified teacher (TE-02 – TE-04). TEACHER only.' },
    { name: 'Admin Teacher Applications', description: 'Review, approve or reject teacher applications (TE-05 – TE-07). Admin only.' },
    { name: 'Practice Tests', description: 'Full tests (QB-01 – QB-08, QB-26). Admin only.' },
    { name: 'Practice Sections', description: 'Reading passages and listening parts (QB-09 – QB-17, QB-27). Admin only.' },
    { name: 'Question Groups', description: 'Groups of questions sharing one type and instruction (QB-18 – QB-21). Admin only.' },
    { name: 'Questions', description: 'Questions and answer keys (QB-22 – QB-24). Admin only.' },
    { name: 'Forum Sections', description: 'Writing tasks and Speaking parts for the forum (QB-28 – QB-37). Admin only.' },
    { name: 'Media', description: 'Upload audio and images (MD-01, admin) and Speaking recordings (MD-02, student).' },
    { name: 'Forum', description: 'Writing and Speaking posts: sections, submissions, comments, votes (FO-01 – FO-16). Public reads; posting needs a STUDENT account.' },
    { name: 'Grading', description: 'Teachers grade Writing and Speaking submissions (GR-01 – GR-04). Verified TEACHER only.' },
    { name: 'Practice', description: 'Student catalog (public) and attempts (STUDENT only) (PR-01 – PR-09).' },
  ],
  components: {
    securitySchemes: {
      AccessCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'bandup_access',
        description: 'HttpOnly access JWT, valid for 15 minutes. Set by login or refresh.',
      },
      RefreshCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'bandup_refresh',
        description: 'HttpOnly random session token, replaced on every refresh; the session lasts 3 days from login. Sent only to /api/v1/auth paths.',
      },
    },
  },
  paths: apiPaths,
}, {
  // Drop details that only add noise to Swagger.
  override: ({ jsonSchema }) => {
    if (jsonSchema.format === 'uuid') delete jsonSchema.pattern;
    if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
    if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
  },
});
