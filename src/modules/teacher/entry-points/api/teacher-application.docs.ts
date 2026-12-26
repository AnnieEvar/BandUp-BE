import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { accessCookie, errorExample, errors, fail, ok } from '../../../../docs/common.js';
import { applicationBody, applicationIdParams, decisionBody, evidenceUploadBody, listApplicationsQuery } from './request-schemas.js';
import { adminApplication, adminApplicationPage, evidenceUploadResponse, myApplication } from './response-schemas.js';

const notTeacher = fail('Not a TEACHER account (FORBIDDEN), or the Origin is not trusted for a write (ORIGIN_NOT_ALLOWED).');
const cannotApply = fail(
  'An application is already waiting (APPLICATION_PENDING), or the account is already verified (ALREADY_APPROVED).',
  errorExample('APPLICATION_PENDING', 'An application is already waiting for review'),
);
const storageMissing = fail('Private storage is not configured or unavailable (STORAGE_NOT_CONFIGURED, STORAGE_UNAVAILABLE).');
const notFound = fail('No such application, or the applicant was deleted (NOT_FOUND).');

export const teacherApplicationPaths: ZodOpenApiPathsObject = {
  '/api/v1/teacher-application/uploads': {
    post: {
      tags: ['Teacher Applications'],
      operationId: 'createEvidenceUploads',
      summary: 'Get presigned URLs to upload evidence files (TE-02)',
      description:
        'PDF, JPEG or PNG up to 5 MB each, 1–3 files, stored in the private bucket under the user id. PUT each file within 15 minutes, then send the keys in TE-03.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: evidenceUploadBody, example: { files: [{ contentType: 'application/pdf', size: 412000 }] } } },
      },
      responses: {
        201: ok(evidenceUploadResponse, 'Created.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: notTeacher,
        409: cannotApply,
        429: errors.rateLimited,
        500: errors.internal,
        503: storageMissing,
      },
    },
  },
  '/api/v1/teacher-application': {
    post: {
      tags: ['Teacher Applications'],
      operationId: 'submitTeacherApplication',
      summary: 'Apply, or apply again after a rejection (TE-03)',
      description:
        'Creates a PENDING application; earlier ones stay as history. Each key must be the applicant\'s own: a new one from TE-02 or one kept from an earlier application. Content type and size are read from storage.',
      security: accessCookie,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: applicationBody,
            example: {
              certificateName: 'Nguyễn Thị Lan',
              introduction: 'IELTS 8.0 (2025), CELTA 2024, 3 năm dạy Writing. File 1 là TRF, file 2 là CELTA.',
              files: [
                { key: 'teacher-evidence/<userId>/<uuid>.pdf', name: 'ielts-trf.pdf', kind: 'LANGUAGE_CERTIFICATE' },
                { key: 'teacher-evidence/<userId>/<uuid>.jpg', name: 'celta.jpg' },
              ],
            },
          },
        },
      },
      responses: {
        201: ok(myApplication, 'The new application, with the earlier ones as history.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: notTeacher,
        409: cannotApply,
        422: fail('A file is missing, of the wrong type or larger than 5 MB (MEDIA_INVALID).'),
        429: errors.rateLimited,
        500: errors.internal,
        503: storageMissing,
      },
    },
    get: {
      tags: ['Teacher Applications'],
      operationId: 'getMyTeacherApplication',
      summary: 'Read my latest application and its history (TE-04)',
      security: accessCookie,
      responses: {
        200: ok(myApplication, 'Latest application.'),
        401: errors.unauthenticated,
        403: notTeacher,
        404: fail('No application yet (NOT_FOUND).'),
        500: errors.internal,
      },
    },
  },
  '/api/v1/admin/teacher-applications': {
    get: {
      tags: ['Admin Teacher Applications'],
      operationId: 'listTeacherApplications',
      summary: 'List teacher applications (TE-05)',
      security: accessCookie,
      requestParams: { query: listApplicationsQuery },
      responses: {
        200: ok(adminApplicationPage, 'One page of applications.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.notAdmin,
        500: errors.internal,
      },
    },
  },
  '/api/v1/admin/teacher-applications/{applicationId}': {
    get: {
      tags: ['Admin Teacher Applications'],
      operationId: 'getTeacherApplication',
      summary: 'Read an application with download links for its files (TE-06)',
      security: accessCookie,
      requestParams: { path: applicationIdParams },
      responses: {
        200: ok(adminApplication, 'The application.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.notAdmin,
        404: notFound,
        500: errors.internal,
        503: storageMissing,
      },
    },
  },
  '/api/v1/admin/teacher-applications/{applicationId}/decision': {
    put: {
      tags: ['Admin Teacher Applications'],
      operationId: 'decideTeacherApplication',
      summary: 'Approve or reject an application (TE-07)',
      description:
        'Only a PENDING application can be decided. Approving gives the account the verified badge. The applicant gets an email either way; a rejection email includes the reason.',
      security: accessCookie,
      requestParams: { path: applicationIdParams },
      requestBody: {
        required: true,
        content: { 'application/json': { schema: decisionBody, example: { decision: 'REJECTED', reason: 'Ảnh TRF bị mờ, không đọc được điểm' } } },
      },
      responses: {
        200: ok(adminApplication, 'The application after the decision.'),
        400: errors.validation,
        401: errors.unauthenticated,
        403: errors.notAdmin,
        404: notFound,
        409: fail('The application is no longer PENDING (APPLICATION_DECIDED).', errorExample('APPLICATION_DECIDED', 'This application has already been decided')),
        500: errors.internal,
        503: storageMissing,
      },
    },
  },
};
