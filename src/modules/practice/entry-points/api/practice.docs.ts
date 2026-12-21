import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errorExample, errors, fail, ok, publicAccess } from '../../../../docs/common.js';
import {
  analysisQuery,
  annotationsBody,
  attemptIdParams,
  listAttemptsQuery,
  listSectionsQuery,
  listSourcesQuery,
  listTestsQuery,
  sectionIdParams,
  startAttemptBody,
  submitAttemptBody,
  testIdParams,
} from './request-schemas.js';
import {
  activeAttemptList,
  attemptAnalysis,
  annotationList,
  attempt,
  attemptHistoryPage,
  attemptInProgress,
  attemptResult,
  sourceList,
  studentSection,
  studentSectionPage,
  studentTestDetail,
  studentTestPage,
} from './response-schemas.js';

const rules = 'Rules: docs/specs/practice-api.md.';
const catalogNote = 'Public: guests can call it. With a valid access cookie, myLastAttempt holds the user’s latest submitted result.';
const studentOnly = 'STUDENT accounts only.';
const notFound = fail(
  'Not found, not ACTIVE (browse/start), or the attempt belongs to another user (NOT_FOUND).',
  errorExample('NOT_FOUND', 'Attempt not found'),
);
const forbidden = fail('Not a STUDENT account (FORBIDDEN), or the Origin is not trusted for a write (ORIGIN_NOT_ALLOWED).');
const conflict = fail(
  'ATTEMPT_SUBMITTED (submit twice) or ATTEMPT_IN_PROGRESS (PUT annotations before submit).',
  errorExample('ATTEMPT_SUBMITTED', 'Attempt was already submitted'),
);
const attemptErrors = { 400: errors.validation, 401: errors.unauthenticated, 403: forbidden, 500: errors.internal };

export const practicePaths: ZodOpenApiPathsObject = {
  '/api/v1/practice/tests': {
    get: {
      tags: ['Practice'],
      operationId: 'listStudentTests',
      summary: '[PR-01] List ACTIVE practice tests',
      description: `Only ACTIVE, not deleted tests, newest first.\n\n${catalogNote}\n\n${rules}`,
      security: publicAccess,
      requestParams: { query: listTestsQuery },
      responses: { 200: ok(studentTestPage), 400: errors.validation, 500: errors.internal },
    },
  },
  '/api/v1/practice/tests/{testId}': {
    get: {
      tags: ['Practice'],
      operationId: 'getStudentTest',
      summary: '[PR-02] Get an ACTIVE practice test',
      description: `Test info, its parts in order and the countdown choices. No questions, no answers.\n\n${catalogNote}\n\n${rules}`,
      security: publicAccess,
      requestParams: { path: testIdParams },
      responses: { 200: ok(studentTestDetail), 400: errors.validation, 404: notFound, 500: errors.internal },
    },
  },
  '/api/v1/practice/sections': {
    get: {
      tags: ['Practice'],
      operationId: 'listStudentSections',
      summary: '[PR-03] List ACTIVE sections',
      description: `Sections inside a test share its status. Filter by skill, part, question types and sources; repeat a parameter to match any of several values.\n\n${catalogNote}\n\n${rules}`,
      security: publicAccess,
      requestParams: { query: listSectionsQuery },
      responses: { 200: ok(studentSectionPage), 400: errors.validation, 500: errors.internal },
    },
  },
  '/api/v1/practice/sources': {
    get: {
      tags: ['Practice'],
      operationId: 'listSources',
      summary: '[PR-10] List the sources of ACTIVE tests',
      description: `The values to offer in the source filter of PR-01 and PR-03.\n\n${rules}`,
      security: publicAccess,
      requestParams: { query: listSourcesQuery },
      responses: { 200: ok(sourceList), 400: errors.validation, 500: errors.internal },
    },
  },
  '/api/v1/practice/sections/{sectionId}': {
    get: {
      tags: ['Practice'],
      operationId: 'getStudentSection',
      summary: '[PR-04] Get an ACTIVE section',
      description: `Same fields as one PR-03 item. No questions, no answers.\n\n${catalogNote}\n\n${rules}`,
      security: publicAccess,
      requestParams: { path: sectionIdParams },
      responses: { 200: ok(studentSection), 400: errors.validation, 404: notFound, 500: errors.internal },
    },
  },
  '/api/v1/practice/attempts': {
    post: {
      tags: ['Practice'],
      operationId: 'startAttempt',
      summary: '[PR-05] Start an attempt',
      description: `${studentOnly} The target must be ACTIVE. Deletes the user’s IN_PROGRESS attempt on the same target, then starts a new one. Returns the content without answers.\n\n${rules}`,
      security: accessCookie,
      requestBody: { required: true, content: { 'application/json': { schema: startAttemptBody, example: { practiceTestId: '0f4c7259-5178-44f0-ba62-ad04529532ab', timeLimitMinutes: 60 } } } },
      responses: { 201: ok(attemptInProgress, 'Created.'), 404: notFound, ...attemptErrors },
    },
    get: {
      tags: ['Practice'],
      operationId: 'listAttempts',
      summary: '[PR-08] List my submitted attempts',
      description: `${studentOnly} Only SUBMITTED attempts of the current user, newest first. Filters are applied before paging, so total counts every match.\n\n${rules}`,
      security: accessCookie,
      requestParams: { query: listAttemptsQuery },
      responses: { 200: ok(attemptHistoryPage), ...attemptErrors },
    },
  },
  '/api/v1/practice/attempts/active': {
    get: {
      tags: ['Practice'],
      operationId: 'listActiveAttempts',
      summary: '[PR-11] List my unfinished attempts',
      description: `${studentOnly} Every IN_PROGRESS attempt of the current user (at most one per test or section), newest first. Answers are not stored before submit, so resuming with PR-06 restores the clock and content, not the answers.\n\n${rules}`,
      security: accessCookie,
      responses: { 200: ok(activeAttemptList), ...attemptErrors },
    },
  },
  '/api/v1/practice/attempts/analysis': {
    get: {
      tags: ['Practice'],
      operationId: 'analyseAttempts',
      summary: '[PR-12] Correct, incorrect and unanswered by question type and by part',
      description: `${studentOnly} Counts every SUBMITTED attempt of the current user for one skill (full tests and single parts), in units, with current scores.\n\n${rules}`,
      security: accessCookie,
      requestParams: { query: analysisQuery },
      responses: { 200: ok(attemptAnalysis), ...attemptErrors },
    },
  },
  '/api/v1/practice/attempts/{attemptId}': {
    get: {
      tags: ['Practice'],
      operationId: 'getAttempt',
      summary: '[PR-06] Get an attempt',
      description: `${studentOnly} IN_PROGRESS: same as PR-05 (used after a page reload). SUBMITTED: review with answers, explanations, your answers, scores and annotations.\n\n${rules}`,
      security: accessCookie,
      requestParams: { path: attemptIdParams },
      responses: { 200: ok(attempt), 404: notFound, ...attemptErrors },
    },
  },
  '/api/v1/practice/attempts/{attemptId}/submit': {
    post: {
      tags: ['Practice'],
      operationId: 'submitAttempt',
      summary: '[PR-07] Submit and grade an attempt',
      description: `${studentOnly} Sends all answers and annotations at once. Never rejected for being late; still accepted if the content became INACTIVE. The BE grades.\n\n${rules}`,
      security: accessCookie,
      requestParams: { path: attemptIdParams },
      requestBody: { required: true, content: { 'application/json': { schema: submitAttemptBody } } },
      responses: { 200: ok(attemptResult, 'Graded.'), 404: notFound, 409: conflict, ...attemptErrors },
    },
  },
  '/api/v1/practice/attempts/{attemptId}/annotations': {
    put: {
      tags: ['Practice'],
      operationId: 'replaceAnnotations',
      summary: '[PR-09] Replace highlights and notes',
      description: `${studentOnly} Only after submit. Replaces every annotation of the attempt in one transaction.\n\n${rules}`,
      security: accessCookie,
      requestParams: { path: attemptIdParams },
      requestBody: { required: true, content: { 'application/json': { schema: annotationsBody } } },
      responses: { 200: ok(annotationList, 'Saved.'), 404: notFound, 409: conflict, ...attemptErrors },
    },
  },
};
