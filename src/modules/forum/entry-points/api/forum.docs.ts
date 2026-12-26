import type { ZodOpenApiOperationObject, ZodOpenApiPathsObject, ZodOpenApiResponsesObject } from 'zod-openapi';
import type { z } from 'zod';
import { accessCookie, errors, fail, ok, publicAccess } from '../../../../docs/common.js';
import {
  commentIdParams,
  createCommentBody,
  createSubmissionBody,
  editCommentBody,
  editGradingBody,
  editSubmissionBody,
  gradeBody,
  gradingQueueQuery,
  myGradingsQuery,
  forumSectionIdParams,
  listSectionsQuery,
  listSubmissionsQuery,
  mySubmissionsQuery,
  submissionIdParams,
  visibilityBody,
  submitHeaders,
} from './request-schemas.js';
import {
  commentItem,
  commentList,
  forumSectionPage,
  forumSectionView,
  grading,
  gradingQueuePage,
  myGradingPage,
  submissionDetail,
  submissionPage,
  voteResult,
} from './response-schemas.js';

type Operation = {
  id: string;
  apiId: string;
  summary: string;
  description: string;
  isPublic?: boolean;
  tag?: string;
  params?: ZodOpenApiOperationObject['requestParams'];
  body?: { schema: z.ZodType; example?: unknown };
  responses: ZodOpenApiResponsesObject;
};

function forum(operation: Operation): ZodOpenApiOperationObject {
  return {
    tags: [operation.tag ?? 'Forum'],
    operationId: operation.id,
    summary: `[${operation.apiId}] ${operation.summary}`,
    description: `${operation.description}\n\nRules: docs/specs/${operation.tag === 'Grading' ? 'grading' : 'forum'}.md.`,
    security: operation.isPublic ? publicAccess : accessCookie,
    requestParams: operation.params,
    ...(operation.body && {
      requestBody: {
        required: true,
        content: { 'application/json': { schema: operation.body.schema, example: operation.body.example } },
      },
    }),
    responses: {
      ...operation.responses,
      400: errors.validation,
      ...(!operation.isPublic && { 401: errors.unauthenticated, 403: fail('FORBIDDEN (not allowed) or ORIGIN_NOT_ALLOWED.') }),
      500: errors.internal,
    },
  };
}

const publicNote = 'Guests can call it. With a valid access cookie the response also has your own data (mySubmissionCount, myVote).';
const sectionNotFound = fail('Section not found or still DRAFT (NOT_FOUND).');
const submissionNotFound = fail('Submission not found, or you cannot see it (NOT_FOUND).');
const deleted = fail('CONTENT_DELETED (the submission was deleted) or SUBMISSION_LOCKED (a teacher graded it).');
const teacherOnly = fail('Not a TEACHER (FORBIDDEN), the teacher application is not approved (TEACHER_NOT_APPROVED), or ORIGIN_NOT_ALLOWED.');
const gradingExample = {
  submissionEditedAt: null,
  scores: { taskResponse: 7, coherenceCohesion: 6, lexicalResource: 7, grammaticalRange: 6 },
  feedback: 'Bố cục rõ, có quan điểm xuyên suốt. Đoạn 2 thiếu ví dụ cụ thể.',
};
const detailOk = ok(submissionDetail);

export const forumPaths: ZodOpenApiPathsObject = {
  '/api/v1/forum/sections': {
    get: forum({
      id: 'listForumSectionCards',
      apiId: 'FO-01',
      summary: 'List published sections',
      description: `ACTIVE and archived (INACTIVE) sections, newest first.\n\n${publicNote}`,
      isPublic: true,
      params: { query: listSectionsQuery },
      responses: { 200: ok(forumSectionPage) },
    }),
  },
  '/api/v1/forum/sections/{sectionId}': {
    get: forum({
      id: 'getForumSectionView',
      apiId: 'FO-02',
      summary: 'Read a section with its questions',
      description: `Prompts, images, cue cards, examiner audio and time limits, plus prepSeconds / suggestedMinutes.\n\n${publicNote}`,
      isPublic: true,
      params: { path: forumSectionIdParams },
      responses: { 200: ok(forumSectionView), 404: sectionNotFound },
    }),
  },
  '/api/v1/forum/sections/{sectionId}/submissions': {
    post: forum({
      id: 'createSubmission',
      apiId: 'FO-03',
      summary: 'Submit an answer (STUDENT)',
      description: 'Answer every question of the section. Needs a display name (PATCH /users/me). Writing: content. Speaking: upload the recordings with MD-02 first, then send each audioKey and durationSeconds; the files are checked in storage before saving.\n\nSend an Idempotency-Key header so a retry after a timeout does not post twice: the same key returns the first submission with 200, even if it was deleted since.',
      params: { path: forumSectionIdParams, header: submitHeaders },
      body: {
        schema: createSubmissionBody,
        example: { visibility: 'PUBLIC', durationSeconds: 2280, answers: [{ questionId: '00000000-0000-4000-8000-000000000001', content: 'In recent years...' }] },
      },
      responses: {
        200: ok(submissionDetail, 'A retry with an Idempotency-Key already used for this section: the submission created the first time.'),
        201: ok(submissionDetail, 'Created.'),
        429: errors.rateLimited,
        404: sectionNotFound,
        409: fail('SECTION_ARCHIVED (the section is INACTIVE), AUDIO_ALREADY_USED (a recording belongs to another submission) or IDEMPOTENCY_KEY_REUSED (the key was used for another section).'),
        422: fail('DISPLAY_NAME_REQUIRED, or MEDIA_INVALID (a recording is missing, of the wrong type or over 3 MB).'),
        503: fail('STORAGE_NOT_CONFIGURED or STORAGE_UNAVAILABLE (Speaking only).'),
      },
    }),
  },
  '/api/v1/forum/submissions': {
    get: forum({
      id: 'listSubmissions',
      apiId: 'FO-04',
      summary: 'Public feed of submissions',
      description: `PUBLIC, not deleted. Filter by section, skill, part, category; sort new or top.\n\n${publicNote}`,
      isPublic: true,
      params: { query: listSubmissionsQuery },
      responses: { 200: ok(submissionPage) },
    }),
  },
  '/api/v1/forum/me/submissions': {
    get: forum({
      id: 'listMySubmissions',
      apiId: 'FO-05',
      summary: 'My submissions (STUDENT)',
      description: 'Every submission of yours that is not deleted, PRIVATE included, newest first.',
      params: { query: mySubmissionsQuery },
      responses: { 200: ok(submissionPage) },
    }),
  },
  '/api/v1/forum/submissions/{submissionId}': {
    get: forum({
      id: 'getSubmission',
      apiId: 'FO-06',
      summary: 'Read a submission',
      description: `PUBLIC: everyone. PRIVATE: the author and admins. A deleted submission is still returned with deleted = true and no content.\n\n${publicNote}`,
      isPublic: true,
      params: { path: submissionIdParams },
      responses: { 200: detailOk, 404: submissionNotFound },
    }),
    patch: forum({
      id: 'editSubmission',
      apiId: 'FO-07',
      summary: 'Edit your Writing answers',
      description: 'Author only. Shows "edited" afterwards.',
      params: { path: submissionIdParams },
      body: { schema: editSubmissionBody },
      responses: {
        200: detailOk,
        404: submissionNotFound,
        409: fail('CONTENT_DELETED, SECTION_ARCHIVED or SUBMISSION_LOCKED (a teacher graded it).'),
        422: fail('NOT_EDITABLE: Speaking submissions cannot be edited.'),
        429: errors.rateLimited,
      },
    }),
    delete: forum({
      id: 'deleteSubmission',
      apiId: 'FO-09',
      summary: 'Delete your submission',
      description: 'Author only. Soft delete: it leaves every list; its comments stay. No restore.',
      params: { path: submissionIdParams },
      responses: { 204: { description: 'Deleted.' }, 404: submissionNotFound, 409: deleted },
    }),
  },
  '/api/v1/forum/submissions/{submissionId}/visibility': {
    put: forum({
      id: 'changeSubmissionVisibility',
      apiId: 'FO-08',
      summary: 'Make your submission public or private',
      description: 'Author only. Allowed even when the section is archived.',
      params: { path: submissionIdParams },
      body: { schema: visibilityBody, example: { visibility: 'PRIVATE' } },
      responses: { 200: detailOk, 404: submissionNotFound, 409: deleted },
    }),
  },
  '/api/v1/forum/submissions/{submissionId}/grading': {
    post: forum({
      id: 'gradeSubmission',
      apiId: 'GR-02',
      summary: 'Grade a submission (verified TEACHER)',
      description: 'PUBLIC, not deleted, section ACTIVE, not graded yet: one grading per submission. Whole bands 0–9 on the four criteria of the skill; the BE computes overallBand. Send the submission\'s editedAt as you read it: if the author changed it since, the grading is refused. The submission is then locked and the author gets an email.',
      tag: 'Grading',
      params: { path: submissionIdParams },
      body: { schema: gradeBody, example: gradingExample },
      responses: {
        201: ok(grading, 'Graded.'),
        403: teacherOnly,
        404: submissionNotFound,
        409: fail('ALREADY_GRADED, SUBMISSION_CHANGED (reload and grade again), CONTENT_DELETED or SECTION_ARCHIVED.'),
        429: errors.rateLimited,
      },
    }),
    put: forum({
      id: 'editGrading',
      apiId: 'GR-03',
      summary: 'Change your grading',
      description: 'Only the teacher who graded it, while the section is ACTIVE. The BE recomputes overallBand, sets editedAt and emails the author again.',
      tag: 'Grading',
      params: { path: submissionIdParams },
      body: { schema: editGradingBody, example: { scores: gradingExample.scores, feedback: gradingExample.feedback } },
      responses: {
        200: ok(grading),
        403: teacherOnly,
        404: fail('Submission not found, you cannot see it, or it has no grading (NOT_FOUND).'),
        409: fail('SECTION_ARCHIVED.'),
        429: errors.rateLimited,
      },
    }),
  },
  '/api/v1/teacher/grading-queue': {
    get: forum({
      id: 'listGradingQueue',
      apiId: 'GR-01',
      summary: 'Submissions waiting for a grading (verified TEACHER)',
      description: 'PUBLIC, not deleted, not graded, section ACTIVE, author ACTIVE. Ranked by priority = hours waited + 12 × min(upvotes, 5): upvotes move a submission up, and every submission still rises as it waits. total is the number waiting.',
      tag: 'Grading',
      params: { query: gradingQueueQuery },
      responses: { 200: ok(gradingQueuePage), 403: teacherOnly },
    }),
  },
  '/api/v1/teacher/gradings': {
    get: forum({
      id: 'listMyGradings',
      apiId: 'GR-04',
      summary: 'Submissions you graded (verified TEACHER)',
      description: 'Newest first, with how many you graded this week (from Monday, Vietnam time).',
      tag: 'Grading',
      params: { query: myGradingsQuery },
      responses: { 200: ok(myGradingPage), 403: teacherOnly },
    }),
  },
  '/api/v1/forum/submissions/{submissionId}/comments': {
    get: forum({
      id: 'listComments',
      apiId: 'FO-10',
      summary: 'Comments of a submission',
      description: `Flat list, oldest first, deleted ones included (content and author null). Build the tree from parentId.\n\n${publicNote}`,
      isPublic: true,
      params: { path: submissionIdParams },
      responses: { 200: ok(commentList), 404: submissionNotFound },
    }),
    post: forum({
      id: 'createComment',
      apiId: 'FO-11',
      summary: 'Comment or reply',
      description: 'Anyone logged in who can see the submission, except admins. Needs a display name. parentId replies to a comment; answerId points a top-level comment at one answer.',
      params: { path: submissionIdParams },
      body: { schema: createCommentBody, example: { content: 'Your overview is clear.' } },
      responses: {
        201: ok(commentItem, 'Created.'),
        404: submissionNotFound,
        409: fail('CONTENT_DELETED (submission or parent comment) or SECTION_ARCHIVED.'),
        422: fail('DISPLAY_NAME_REQUIRED.'),
        429: errors.rateLimited,
      },
    }),
  },
  '/api/v1/forum/comments/{commentId}': {
    patch: forum({
      id: 'editComment',
      apiId: 'FO-13',
      summary: 'Edit your comment',
      description: 'Author only. Shows "edited" afterwards.',
      params: { path: commentIdParams },
      body: { schema: editCommentBody, example: { content: 'Fixed typo.' } },
      responses: { 200: ok(commentItem), 404: fail('Comment not found, or you cannot see it (NOT_FOUND).'), 409: fail('CONTENT_DELETED or SECTION_ARCHIVED.') },
    }),
    delete: forum({
      id: 'deleteComment',
      apiId: 'FO-14',
      summary: 'Delete your comment',
      description: 'Author only. It stays in the tree as "[deleted]" so the replies keep their place. Allowed when the section is archived.',
      params: { path: commentIdParams },
      responses: { 204: { description: 'Deleted.' }, 404: fail('Comment not found, or you cannot see it (NOT_FOUND).'), 409: fail('CONTENT_DELETED.') },
    }),
  },
  '/api/v1/forum/submissions/{submissionId}/vote': {
    put: forum({
      id: 'upvoteSubmission',
      apiId: 'FO-15',
      summary: 'Upvote a submission',
      description: 'Not your own. Voting twice keeps one vote.',
      params: { path: submissionIdParams },
      responses: { 200: ok(voteResult), 404: submissionNotFound, 409: fail('CONTENT_DELETED or SECTION_ARCHIVED.'), 429: errors.rateLimited },
    }),
    delete: forum({
      id: 'removeSubmissionVote',
      apiId: 'FO-15',
      summary: 'Remove your upvote from a submission',
      description: 'Removing a vote you never gave changes nothing.',
      params: { path: submissionIdParams },
      responses: { 200: ok(voteResult), 404: submissionNotFound, 409: fail('CONTENT_DELETED or SECTION_ARCHIVED.'), 429: errors.rateLimited },
    }),
  },
  '/api/v1/forum/comments/{commentId}/vote': {
    put: forum({
      id: 'upvoteComment',
      apiId: 'FO-16',
      summary: 'Upvote a comment',
      description: 'Not your own. Voting twice keeps one vote.',
      params: { path: commentIdParams },
      responses: { 200: ok(voteResult), 404: fail('Comment not found, or you cannot see it (NOT_FOUND).'), 409: fail('CONTENT_DELETED or SECTION_ARCHIVED.'), 429: errors.rateLimited },
    }),
    delete: forum({
      id: 'removeCommentVote',
      apiId: 'FO-16',
      summary: 'Remove your upvote from a comment',
      description: 'Removing a vote you never gave changes nothing.',
      params: { path: commentIdParams },
      responses: { 200: ok(voteResult), 404: fail('Comment not found, or you cannot see it (NOT_FOUND).'), 409: fail('CONTENT_DELETED or SECTION_ARCHIVED.'), 429: errors.rateLimited },
    }),
  },
};
