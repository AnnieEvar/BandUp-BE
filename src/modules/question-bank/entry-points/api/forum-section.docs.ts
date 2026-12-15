import type { ZodOpenApiPathsObject } from 'zod-openapi';
import { errorExample, fail, ok } from '../../../../docs/common.js';
import { admin } from './question-bank.docs.js';
import {
  createForumQuestionBody,
  createForumSectionBody,
  editForumQuestionBody,
  editForumSectionBody,
  forumQuestionIdParams,
  forumSectionIdParams,
  listForumSectionsQuery,
  questionOrderBody,
  statusBody,
} from './request-schemas.js';
import { forumSectionDetail, forumSectionPage } from './response-schemas.js';

const tag = 'Forum Sections';
const rules = 'docs/specs/forum.md';
const sectionOk = ok(forumSectionDetail);
const sectionNotFound = fail('Forum section not found (NOT_FOUND).');
const questionNotFound = fail('Forum question not found (NOT_FOUND).');
const notDraft = fail('SECTION_NOT_DRAFT: the section was published, so its structure cannot change.');
const mediaErrors = {
  422: fail('MEDIA_INVALID: the file is missing, of the wrong type or too large.'),
  503: fail('STORAGE_NOT_CONFIGURED or STORAGE_UNAVAILABLE.'),
};

export const forumSectionPaths: ZodOpenApiPathsObject = {
  '/api/v1/admin/forum-sections': {
    post: admin({
      id: 'createForumSection',
      apiId: 'QB-28',
      tag,
      rules,
      summary: 'Create a Writing task or Speaking part (DRAFT)',
      description: 'Writing: part 1 or 2 with a matching category. Speaking: part 1-3, no category.',
      body: { schema: createForumSectionBody, example: { skill: 'WRITING', part: 2, title: 'Science vs social subjects', category: 'DISCUSSION' } },
      responses: { 201: ok(forumSectionDetail, 'Created.'), ...mediaErrors },
    }),
    get: admin({
      id: 'listForumSections',
      apiId: 'QB-29',
      tag,
      rules,
      summary: 'List forum sections',
      description: 'Newest first. Filter by skill, part, category, status and title.',
      path: { query: listForumSectionsQuery },
      responses: { 200: ok(forumSectionPage) },
    }),
  },
  '/api/v1/admin/forum-sections/{sectionId}': {
    get: admin({
      id: 'getForumSection',
      apiId: 'QB-30',
      tag,
      rules,
      summary: 'Read a forum section with its questions',
      description: 'Includes submissionCount and publishCheck.',
      path: { path: forumSectionIdParams },
      responses: { 200: sectionOk, 404: sectionNotFound },
    }),
    patch: admin({
      id: 'updateForumSection',
      apiId: 'QB-31',
      tag,
      rules,
      summary: 'Edit a forum section',
      description: 'title, category and coverImageUrl change in any status. skill and part change only while DRAFT; skill only when there are no questions.',
      path: { path: forumSectionIdParams },
      body: { schema: editForumSectionBody, example: { title: 'New title' } },
      responses: { 200: sectionOk, 404: sectionNotFound, 409: fail('SECTION_NOT_DRAFT or SECTION_NOT_EMPTY.'), ...mediaErrors },
    }),
    delete: admin({
      id: 'deleteForumSection',
      apiId: 'QB-33',
      tag,
      rules,
      summary: 'Delete a DRAFT forum section',
      description: 'Deletes the section and its questions. A published section cannot be deleted.',
      path: { path: forumSectionIdParams },
      responses: { 204: { description: 'Deleted.' }, 404: sectionNotFound, 409: notDraft },
    }),
  },
  '/api/v1/admin/forum-sections/{sectionId}/status': {
    put: admin({
      id: 'changeForumSectionStatus',
      apiId: 'QB-32',
      tag,
      rules,
      summary: 'Publish or archive a forum section',
      description: 'DRAFT→ACTIVE, ACTIVE↔INACTIVE. ACTIVE needs publishCheck.ready. INACTIVE keeps the section readable but locks every interaction.',
      path: { path: forumSectionIdParams },
      body: { schema: statusBody, example: { status: 'ACTIVE' } },
      responses: {
        200: sectionOk,
        404: sectionNotFound,
        409: fail('INVALID_STATUS_TRANSITION.'),
        422: fail(
          'PUBLISH_CHECK_FAILED; details lists every failing requirement.',
          errorExample('PUBLISH_CHECK_FAILED', 'The section is not ready to publish', [
            { code: 'IMAGE_MISSING', path: 'questions.0', message: 'Task 1 needs a chart image' },
          ]),
        ),
      },
    }),
  },
  '/api/v1/admin/forum-sections/{sectionId}/questions': {
    post: admin({
      id: 'addForumQuestion',
      apiId: 'QB-34',
      tag,
      rules,
      summary: 'Add a question at the end (DRAFT only)',
      description: 'Writing sections and Speaking Part 2 hold exactly one question. Speaking gets timeLimitSeconds 35 or 120 when omitted.',
      path: { path: forumSectionIdParams },
      body: { schema: createForumQuestionBody, example: { content: 'Some people think that science subjects are more important. Discuss both views.' } },
      responses: {
        201: ok(forumSectionDetail, 'Created. Returns the whole section.'),
        404: sectionNotFound,
        409: notDraft,
        422: fail('SECTION_FULL, or MEDIA_INVALID for the image or audio.'),
        503: mediaErrors[503],
      },
    }),
  },
  '/api/v1/admin/forum-sections/{sectionId}/question-order': {
    put: admin({
      id: 'reorderForumQuestions',
      apiId: 'QB-37',
      tag,
      rules,
      summary: 'Reorder questions (DRAFT only)',
      description: 'questionIds must list every current question exactly once.',
      path: { path: forumSectionIdParams },
      body: { schema: questionOrderBody },
      responses: { 200: sectionOk, 404: sectionNotFound, 409: notDraft, 422: fail('ORDER_SET_MISMATCH.') },
    }),
  },
  '/api/v1/admin/forum-questions/{questionId}': {
    patch: admin({
      id: 'updateForumQuestion',
      apiId: 'QB-35',
      tag,
      rules,
      summary: 'Edit a question in any status',
      description: 'Content, image, cue card, audio and time limit. After publishing, the section shows "edited".',
      path: { path: forumQuestionIdParams },
      body: { schema: editForumQuestionBody, example: { content: 'Fixed typo.' } },
      responses: { 200: ok(forumSectionDetail, 'Success. Returns the whole section.'), 404: questionNotFound, ...mediaErrors },
    }),
    delete: admin({
      id: 'deleteForumQuestion',
      apiId: 'QB-36',
      tag,
      rules,
      summary: 'Delete a question (DRAFT only)',
      description: 'Later questions move up one place.',
      path: { path: forumQuestionIdParams },
      responses: { 200: ok(forumSectionDetail, 'Success. Returns the whole section.'), 404: questionNotFound, 409: notDraft },
    }),
  },
};
