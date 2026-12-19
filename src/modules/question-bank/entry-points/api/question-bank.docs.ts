import type { z } from 'zod';
import type { ZodOpenApiOperationObject, ZodOpenApiPathsObject, ZodOpenApiResponsesObject } from 'zod-openapi';
import { accessCookie, errorExample, errors, fail, ok } from '../../../../docs/common.js';
import { questionInput } from '../../domain/question-types.js';
import {
  coverBody,
  createSectionBody,
  createTestBody,
  editGroupBody,
  editQuestionBody,
  editSectionBody,
  editTestBody,
  groupBody,
  groupIdParams,
  groupOrderBody,
  importTestBody,
  importTestQuery,
  listSectionsQuery,
  listTestsQuery,
  placementBody,
  questionIdParams,
  questionOrderBody,
  sectionIdParams,
  sectionOrderBody,
  statusBody,
  testIdParams,
} from './request-schemas.js';
import { importCheck, practiceSectionDetail, practiceSectionPage, practiceTestDetail, practiceTestPage } from './response-schemas.js';

const locked = 'Conflict: RESOURCE_DELETED, CONTENT_ACTIVE (published: set INACTIVE first), STRUCTURE_LOCKED (published before: structure cannot change).';
const mediaErrors = {
  422: fail('MEDIA_INVALID: the file is missing, of the wrong type or too large.'),
  503: fail('STORAGE_NOT_CONFIGURED or STORAGE_UNAVAILABLE.'),
};

type Operation = {
  id: string;
  apiId: string;
  tag: string;
  summary: string;
  description: string;
  rules?: string;
  path?: ZodOpenApiOperationObject['requestParams'];
  body?: { schema: z.ZodType; example?: unknown };
  responses: ZodOpenApiResponsesObject;
};

// Every admin endpoint shares the same tag style, cookie and 400/401/403/500 errors.
export function admin(operation: Operation): ZodOpenApiOperationObject {
  return {
    tags: [operation.tag],
    operationId: operation.id,
    summary: `[${operation.apiId}] ${operation.summary}`,
    description: `${operation.description}\n\nRules: ${operation.rules ?? 'docs/specs/question-bank-api.md'}.`,
    security: accessCookie,
    requestParams: operation.path,
    ...(operation.body && {
      requestBody: {
        required: true,
        content: { 'application/json': { schema: operation.body.schema, example: operation.body.example } },
      },
    }),
    responses: {
      ...operation.responses,
      400: errors.validation,
      401: errors.unauthenticated,
      403: errors.notAdmin,
      500: errors.internal,
    },
  };
}

const testNotFound = fail('Practice test not found (NOT_FOUND).');
const sectionNotFound = fail('Practice section not found (NOT_FOUND).');
const groupNotFound = fail('Question group not found (NOT_FOUND).');
const questionNotFound = fail('Question not found (NOT_FOUND).');
const testOk = ok(practiceTestDetail);
const sectionOk = ok(practiceSectionDetail);
const parentSection = ok(practiceSectionDetail, 'Success. Returns the whole parent section.');

export const questionBankPaths: ZodOpenApiPathsObject = {
  '/api/v1/admin/practice-tests': {
    post: admin({
      id: 'createPracticeTest',
      apiId: 'QB-01',
      tag: 'Practice Tests',
      summary: 'Create a practice test',
      description: 'Creates a DRAFT test without sections. Attach sections with QB-14.',
      body: { schema: createTestBody, example: { title: 'Cambridge-style Reading Test 1', skill: 'READING', topic: 'Science' } },
      responses: { 201: ok(practiceTestDetail, 'Created.') },
    }),
    get: admin({
      id: 'listPracticeTests',
      apiId: 'QB-02',
      tag: 'Practice Tests',
      summary: 'List practice tests',
      description: 'Ordered by createdAt DESC then id DESC. Soft-deleted tests are hidden unless includeDeleted=true.',
      path: { query: listTestsQuery },
      responses: { 200: ok(practiceTestPage) },
    }),
  },
  '/api/v1/admin/practice-tests/import': {
    post: admin({
      id: 'importPracticeTest',
      apiId: 'QB-38',
      tag: 'Practice Tests',
      summary: 'Import a whole test (test, sections, groups, questions) in one request',
      description:
        'For the Excel import: the FE reads the workbook and sends the test as JSON. Everything is saved in one transaction as a DRAFT, or nothing is. Never publishes. Upload audio and images with MD-01 first and put their urls in the body. With dryRun=true nothing is saved: 200 means the same body would import.',
      path: { query: importTestQuery },
      body: {
        schema: importTestBody,
        example: {
          title: 'Cambridge 18 Listening Test 1',
          skill: 'LISTENING',
          source: 'Cambridge 18',
          sections: [{
            title: 'Part 1',
            audioUrl: 'https://media.bandup.example/audio/0f4c7259-5178-44f0-ba62-ad04529532ab.mp3',
            groups: [{
              questionType: 'GAP_FILLING',
              instruction: 'Write ONE WORD AND/OR A NUMBER for each answer.',
              content: { text: 'Name of the hotel: {{1}}' },
              questions: [{ content: 'Name of the hotel', questionData: {}, answerData: { accepted: ['Kingston'] } }],
            }],
          }],
        },
      },
      responses: {
        200: ok(importCheck, 'dryRun=true: the body is valid; nothing was saved.'),
        201: ok(practiceTestDetail, 'Created as DRAFT. publishCheck shows what is still missing before QB-05.'),
        422: fail(
          'BUSINESS_RULE_VIOLATION (too many sections, missing passage or audio, transcript on READING; details list every problem) or MEDIA_INVALID.',
          errorExample('BUSINESS_RULE_VIOLATION', 'The test cannot be imported', [{ path: 'sections.1.audioUrl', message: 'Required for LISTENING' }]),
        ),
        503: mediaErrors[503],
      },
    }),
  },
  '/api/v1/admin/practice-tests/{testId}': {
    get: admin({
      id: 'getPracticeTest',
      apiId: 'QB-03',
      tag: 'Practice Tests',
      summary: 'Read a practice test with its sections and publish check',
      description: 'Also returns soft-deleted tests so they can be restored. publishCheck shows what QB-05 would reject.',
      path: { path: testIdParams },
      responses: { 200: testOk, 404: testNotFound },
    }),
    patch: admin({
      id: 'updatePracticeTest',
      apiId: 'QB-04',
      tag: 'Practice Tests',
      summary: 'Update practice test details',
      description: 'title and topic: DRAFT or INACTIVE. skill: DRAFT only and without sections.',
      path: { path: testIdParams },
      body: { schema: editTestBody, example: { title: 'Reading Test 1 (2026)' } },
      responses: { 200: testOk, 404: testNotFound, 409: fail(`${locked} TEST_NOT_EMPTY.`) },
    }),
    delete: admin({
      id: 'deletePracticeTest',
      apiId: 'QB-07',
      tag: 'Practice Tests',
      summary: 'Delete a practice test',
      description: 'DRAFT: hard delete; sections return to the bank. INACTIVE: soft delete; sections stay attached. ACTIVE: refused.',
      path: { path: testIdParams },
      responses: { 204: { description: 'Deleted.' }, 404: testNotFound, 409: fail('Conflict: RESOURCE_DELETED, STATUS_CONFLICT.') },
    }),
  },
  '/api/v1/admin/practice-tests/{testId}/status': {
    put: admin({
      id: 'changePracticeTestStatus',
      apiId: 'QB-05',
      tag: 'Practice Tests',
      summary: 'Publish or unpublish a practice test',
      description:
        'Changes the test AND all its sections together. ACTIVE needs 3 READING / 4 LISTENING sections, groups with questions and exactly 40 question units. INACTIVE → ACTIVE regrades every submitted attempt. Setting the current status changes nothing.',
      path: { path: testIdParams },
      body: { schema: statusBody, example: { status: 'ACTIVE' } },
      responses: {
        200: testOk,
        404: testNotFound,
        409: fail('Conflict: RESOURCE_DELETED, INVALID_STATUS_TRANSITION.'),
        422: fail(
          'Publish requirements are not met (PUBLISH_REQUIREMENTS_NOT_MET); details lists every failing requirement.',
          errorExample('PUBLISH_REQUIREMENTS_NOT_MET', 'The test is not ready to publish', [
            { code: 'SECTION_COUNT_INVALID', path: 'sections', message: 'A READING test needs exactly 3 sections, found 1' },
          ]),
        ),
      },
    }),
  },
  '/api/v1/admin/practice-tests/{testId}/section-order': {
    put: admin({
      id: 'reorderPracticeTestSections',
      apiId: 'QB-06',
      tag: 'Practice Tests',
      summary: 'Reorder the sections of a practice test',
      description: 'DRAFT tests only. sectionIds must contain exactly the attached sections.',
      path: { path: testIdParams },
      body: { schema: sectionOrderBody },
      responses: { 200: testOk, 404: testNotFound, 409: fail(locked), 422: fail('The list does not match the attached sections (ORDER_SET_MISMATCH).') },
    }),
  },
  '/api/v1/admin/practice-tests/{testId}/restore': {
    post: admin({
      id: 'restorePracticeTest',
      apiId: 'QB-08',
      tag: 'Practice Tests',
      summary: 'Restore a soft-deleted practice test',
      description: 'The restored test is INACTIVE.',
      path: { path: testIdParams },
      responses: { 200: testOk, 404: testNotFound, 409: fail('The test is not deleted (RESOURCE_NOT_DELETED).') },
    }),
  },
  '/api/v1/admin/practice-tests/{testId}/cover': {
    put: admin({
      id: 'changePracticeTestCover',
      apiId: 'QB-26',
      tag: 'Practice Tests',
      summary: 'Set or remove the cover image',
      description: 'Allowed in every status: a cover is not exam content, so no regrading and no status change. Send null to remove it.',
      rules: 'docs/specs/media-upload.md',
      path: { path: testIdParams },
      body: { schema: coverBody, example: { coverImageUrl: 'https://pub-xxxx.r2.dev/images/3f2a9c1e-0000-4000-8000-000000000000.webp' } },
      responses: { 200: testOk, 404: testNotFound, 409: fail('Deleted (RESOURCE_DELETED).'), ...mediaErrors },
    }),
  },
  '/api/v1/admin/practice-sections': {
    post: admin({
      id: 'createPracticeSection',
      apiId: 'QB-09',
      tag: 'Practice Sections',
      summary: 'Create a practice section, optionally with groups and questions',
      description: 'Creates a DRAFT standalone section in one transaction. Body limit: 1 MB.',
      body: {
        schema: createSectionBody,
        example: {
          title: 'Reading Passage 1',
          skill: 'READING',
          contentText: 'The history of glass…',
          groups: [
            {
              questionType: 'MULTIPLE_CHOICE_SINGLE',
              instruction: 'Choose the correct letter, A, B or C.',
              questions: [
                {
                  content: 'Where was glass first made?',
                  questionData: { options: [{ key: 'A', text: 'Egypt' }, { key: 'B', text: 'Syria' }, { key: 'C', text: 'Rome' }] },
                  answerData: { key: 'B' },
                  explanation: 'Paragraph A, line 2.',
                },
              ],
            },
          ],
        },
      },
      responses: {
        201: ok(practiceSectionDetail, 'Created.'),
        422: fail('BUSINESS_RULE_VIOLATION (READING without passage, LISTENING without audio) or MEDIA_INVALID.'),
        503: mediaErrors[503],
      },
    }),
    get: admin({
      id: 'listPracticeSections',
      apiId: 'QB-10',
      tag: 'Practice Sections',
      summary: 'List practice sections',
      description: 'Ordered by createdAt DESC then id DESC. Soft-deleted sections are hidden unless includeDeleted=true.',
      path: { query: listSectionsQuery },
      responses: { 200: ok(practiceSectionPage) },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}': {
    get: admin({
      id: 'getPracticeSection',
      apiId: 'QB-11',
      tag: 'Practice Sections',
      summary: 'Read a practice section with groups, questions and answers',
      description: 'Includes answerData, explanation, units, editMode and publishCheck. Also returns soft-deleted sections.',
      path: { path: sectionIdParams },
      responses: { 200: sectionOk, 404: sectionNotFound },
    }),
    patch: admin({
      id: 'updatePracticeSection',
      apiId: 'QB-12',
      tag: 'Practice Sections',
      summary: 'Update practice section details',
      description: 'title, contentText, audioUrl: content. skill: structure (DRAFT only, standalone only).',
      path: { path: sectionIdParams },
      body: { schema: editSectionBody, example: { title: 'Reading Passage 1: Glass' } },
      responses: {
        200: sectionOk,
        404: sectionNotFound,
        409: fail(locked),
        422: fail('SKILL_MISMATCH (attached to a test), BUSINESS_RULE_VIOLATION (READING without passage, LISTENING without audio) or MEDIA_INVALID.'),
        503: mediaErrors[503],
      },
    }),
    delete: admin({
      id: 'deletePracticeSection',
      apiId: 'QB-16',
      tag: 'Practice Sections',
      summary: 'Delete a practice section',
      description: 'DRAFT: hard delete with groups and questions. INACTIVE: soft delete. Refused while ACTIVE or attached to a test.',
      path: { path: sectionIdParams },
      responses: {
        204: { description: 'Deleted.' },
        404: sectionNotFound,
        409: fail('Conflict: RESOURCE_DELETED, STATUS_CONFLICT, SECTION_ATTACHED.'),
      },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}/status': {
    put: admin({
      id: 'changePracticeSectionStatus',
      apiId: 'QB-13',
      tag: 'Practice Sections',
      summary: 'Publish or unpublish a section for standalone practice',
      description:
        'Standalone sections only; a section inside a test follows the test status (QB-05). ACTIVE needs at least one group and one question per group. INACTIVE → ACTIVE regrades every submitted attempt.',
      path: { path: sectionIdParams },
      body: { schema: statusBody, example: { status: 'ACTIVE' } },
      responses: {
        200: sectionOk,
        404: sectionNotFound,
        409: fail('Conflict: RESOURCE_DELETED, SECTION_ATTACHED, INVALID_STATUS_TRANSITION.'),
        422: fail('Publish requirements are not met (PUBLISH_REQUIREMENTS_NOT_MET).'),
      },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}/placement': {
    put: admin({
      id: 'placePracticeSection',
      apiId: 'QB-14',
      tag: 'Practice Sections',
      summary: 'Attach, detach or move a section within practice tests',
      description: 'Both tests must be DRAFT; the section must not be ACTIVE. The old test closes its gap.',
      path: { path: sectionIdParams },
      body: { schema: placementBody, example: { practiceTestId: '0f4c7259-5178-44f0-ba62-ad04529532ab' } },
      responses: {
        200: sectionOk,
        404: fail('Section or target test not found (NOT_FOUND).'),
        409: fail(locked),
        422: fail('SKILL_MISMATCH or TEST_FULL.'),
      },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}/group-order': {
    put: admin({
      id: 'reorderQuestionGroups',
      apiId: 'QB-15',
      tag: 'Practice Sections',
      summary: 'Reorder the groups of a section',
      description: 'Structure change (DRAFT only).',
      path: { path: sectionIdParams },
      body: { schema: groupOrderBody },
      responses: { 200: sectionOk, 404: sectionNotFound, 409: fail(locked), 422: fail('ORDER_SET_MISMATCH.') },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}/restore': {
    post: admin({
      id: 'restorePracticeSection',
      apiId: 'QB-17',
      tag: 'Practice Sections',
      summary: 'Restore a soft-deleted practice section',
      description: 'The restored section is INACTIVE and standalone.',
      path: { path: sectionIdParams },
      responses: { 200: sectionOk, 404: sectionNotFound, 409: fail('The section is not deleted (RESOURCE_NOT_DELETED).') },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}/cover': {
    put: admin({
      id: 'changePracticeSectionCover',
      apiId: 'QB-27',
      tag: 'Practice Sections',
      summary: 'Set or remove the cover image',
      description: 'Allowed in every status: a cover is not exam content, so no regrading and no status change. Send null to remove it.',
      rules: 'docs/specs/media-upload.md',
      path: { path: sectionIdParams },
      body: { schema: coverBody, example: { coverImageUrl: 'https://pub-xxxx.r2.dev/images/3f2a9c1e-0000-4000-8000-000000000000.webp' } },
      responses: { 200: sectionOk, 404: sectionNotFound, 409: fail('Deleted (RESOURCE_DELETED).'), ...mediaErrors },
    }),
  },
  '/api/v1/admin/practice-sections/{sectionId}/groups': {
    post: admin({
      id: 'createQuestionGroup',
      apiId: 'QB-18',
      tag: 'Question Groups',
      summary: 'Add a question group with optional questions',
      description: 'Appended after the last group. Structure change (DRAFT only).',
      path: { path: sectionIdParams },
      body: {
        schema: groupBody,
        example: {
          questionType: 'MATCHING_HEADINGS',
          instruction: 'Choose the correct heading for each paragraph.',
          sharedOptions: { options: [{ key: 'i', text: 'Early uses' }, { key: 'ii', text: 'Modern production' }], allowReuse: false },
          questions: [{ content: 'Paragraph A', questionData: {}, answerData: { key: 'i' } }],
        },
      },
      responses: { 201: ok(practiceSectionDetail, 'Created. Returns the whole parent section.'), 404: sectionNotFound, 409: fail(locked), ...mediaErrors },
    }),
  },
  '/api/v1/admin/question-groups/{groupId}': {
    patch: admin({
      id: 'updateQuestionGroup',
      apiId: 'QB-19',
      tag: 'Question Groups',
      summary: 'Update a question group',
      description: 'questionType is structure and needs an empty group; other fields are content.',
      path: { path: groupIdParams },
      body: { schema: editGroupBody, example: { instruction: 'Choose ONE heading for each paragraph.' } },
      responses: { 200: parentSection, 404: groupNotFound, 409: fail(`${locked} GROUP_NOT_EMPTY.`), ...mediaErrors },
    }),
    delete: admin({
      id: 'deleteQuestionGroup',
      apiId: 'QB-21',
      tag: 'Question Groups',
      summary: 'Delete an unlocked question group',
      description: 'Hard delete with its questions; later groups move up. Structure change (DRAFT only).',
      path: { path: groupIdParams },
      responses: { 200: parentSection, 404: groupNotFound, 409: fail(locked) },
    }),
  },
  '/api/v1/admin/question-groups/{groupId}/question-order': {
    put: admin({
      id: 'reorderQuestions',
      apiId: 'QB-20',
      tag: 'Question Groups',
      summary: 'Reorder the questions of a group',
      description: 'Structure change (DRAFT only).',
      path: { path: groupIdParams },
      body: { schema: questionOrderBody },
      responses: { 200: parentSection, 404: groupNotFound, 409: fail(locked), 422: fail('ORDER_SET_MISMATCH.') },
    }),
  },
  '/api/v1/admin/question-groups/{groupId}/questions': {
    post: admin({
      id: 'createQuestion',
      apiId: 'QB-22',
      tag: 'Questions',
      summary: 'Add a question to a group',
      description: 'Appended at the end of the group and checked together with the other questions. Structure change (DRAFT only).',
      path: { path: groupIdParams },
      body: { schema: questionInput, example: { content: 'Glass was first made in Egypt.', questionData: {}, answerData: { value: 'NOT_GIVEN' } } },
      responses: { 201: ok(practiceSectionDetail, 'Created. Returns the whole parent section.'), 404: groupNotFound, 409: fail(locked) },
    }),
  },
  '/api/v1/admin/questions/{questionId}': {
    patch: admin({
      id: 'updateQuestion',
      apiId: 'QB-23',
      tag: 'Questions',
      summary: 'Update a question or its answer key',
      description:
        'All fields are content (DRAFT or INACTIVE). After publishing, a change may not alter the number of units. Answer changes are regraded when the content is published again.',
      path: { path: questionIdParams },
      body: { schema: editQuestionBody, example: { answerData: { value: 'FALSE' }, explanation: 'Paragraph C contradicts this.' } },
      responses: { 200: parentSection, 404: questionNotFound, 409: fail(locked) },
    }),
    delete: admin({
      id: 'deleteQuestion',
      apiId: 'QB-24',
      tag: 'Questions',
      summary: 'Delete an unlocked question',
      description: 'Hard delete; later questions move up. Structure change (DRAFT only).',
      path: { path: questionIdParams },
      responses: { 200: parentSection, 404: questionNotFound, 409: fail(locked) },
    }),
  },
};
