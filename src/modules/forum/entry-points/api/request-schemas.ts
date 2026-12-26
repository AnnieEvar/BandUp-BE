import { z } from 'zod';

const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
const skill = z.enum(['WRITING', 'SPEAKING']);
const part = z.coerce.number().int().min(1).max(3);
const category = z.enum([
  'LINE_GRAPH', 'BAR_CHART', 'PIE_CHART', 'TABLE', 'MIXED_GRAPH', 'MAP', 'PROCESS',
  'AGREE_DISAGREE', 'DISCUSSION', 'ADVANTAGES_DISADVANTAGES', 'CAUSES_PROBLEMS_SOLUTIONS', 'TWO_PART_QUESTION', 'POSITIVE_NEGATIVE_DEVELOPMENT',
]);
const visibility = z.enum(['PUBLIC', 'PRIVATE']).meta({ id: 'SubmissionVisibility', description: 'PUBLIC: everyone. PRIVATE: only you (and admins).' });
const essay = z.string().trim().min(1).max(10_000).meta({ description: 'Plain text, 1-10,000 characters.' });

export const forumSectionIdParams = z.object({ sectionId: z.uuid().meta({ description: 'Forum section UUID.' }) });
export const submissionIdParams = z.object({ submissionId: z.uuid().meta({ description: 'Submission UUID.' }) });

export const listSectionsQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  part: part.optional(),
  category: category.optional(),
  done: z.enum(['true', 'false']).transform((value) => value === 'true').optional()
    .meta({ description: 'Students only: true = sections you submitted to, false = not yet. Ignored for others.' }),
});

export const listSubmissionsQuery = z.strictObject({
  page,
  pageSize,
  sectionId: z.uuid().optional(),
  skill: skill.optional(),
  part: part.optional(),
  category: category.optional(),
  sort: z.enum(['new', 'top']).default('new').meta({ description: 'new: newest first. top: most upvotes first.' }),
  graded: z.enum(['true', 'false']).transform((value) => value === 'true').optional()
    .meta({ description: 'true = graded by a teacher, false = not graded yet.' }),
});

export const mySubmissionsQuery = z.strictObject({
  page,
  pageSize,
  sectionId: z.uuid().optional(),
  skill: skill.optional(),
});

const writingAnswer = z.strictObject({ questionId: z.uuid(), content: essay });

const answer = z
  .strictObject({
    questionId: z.uuid(),
    content: essay.optional().meta({ description: 'Writing: the essay.' }),
    audioKey: z.string().max(200).optional().meta({ description: 'Speaking: the key returned by MD-02.' }),
    durationSeconds: z.int().min(0).max(600).optional().meta({ description: 'Speaking: length of the recording.' }),
    transcript: z.string().trim().min(1).max(10_000).optional().meta({ description: 'Speaking: optional transcript, display only.' }),
  })
  .meta({ id: 'SubmissionAnswerInput' });

export const createSubmissionBody = z
  .strictObject({
    visibility,
    durationSeconds: z.int().min(0).max(86_400).meta({ description: 'Measured by the browser, display only.' }),
    answers: z.array(answer).min(1).max(30).meta({ description: 'One answer for every question of the section. Writing: content. Speaking: audioKey and durationSeconds (+ transcript).' }),
  })
  .meta({ id: 'CreateSubmissionRequest' });

export const editSubmissionBody = z
  .strictObject({ answers: z.array(writingAnswer).min(1).max(30) })
  .meta({ id: 'EditSubmissionRequest', description: 'Writing only. Send every answer of the submission.' });

export const visibilityBody = z.strictObject({ visibility }).meta({ id: 'ChangeVisibilityRequest' });

const band = z.int().min(0).max(9).meta({ description: 'Whole band 0–9.' });

const scores = z
  .union([
    z.strictObject({ taskResponse: band, coherenceCohesion: band, lexicalResource: band, grammaticalRange: band })
      .meta({ id: 'WritingScores', description: 'Writing. taskResponse is shown as Task Achievement for Task 1.' }),
    z.strictObject({ fluencyCoherence: band, lexicalResource: band, grammaticalRange: band, pronunciation: band })
      .meta({ id: 'SpeakingScores', description: 'Speaking.' }),
  ])
  .meta({ description: 'The four criteria of the submission\'s skill.' });

const feedback = z.string().trim().min(1).max(6_000).meta({ description: 'Plain text, 1-6,000 characters.' });

export const gradeBody = z
  .strictObject({
    submissionEditedAt: z.iso.datetime().nullable().transform((value) => (value === null ? null : new Date(value)))
      .meta({ description: 'editedAt of the submission as you read it (null if never edited). If the author changed it since, the grading is refused.' }),
    scores,
    feedback,
  })
  .meta({ id: 'GradeSubmissionRequest' });

export const editGradingBody = z.strictObject({ scores, feedback }).meta({ id: 'EditGradingRequest' });

export const gradingQueueQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  part: part.optional(),
  sort: z.enum(['priority', 'oldest']).default('priority')
    .meta({ description: 'priority: hours waited + 12 × min(upvotes, 5), highest first. oldest: longest wait first.' }),
});

export const myGradingsQuery = z.strictObject({ page, pageSize });

export const commentIdParams = z.object({ commentId: z.uuid().meta({ description: 'Comment UUID.' }) });

const commentText = z.string().trim().min(1).max(5_000).meta({ description: 'Plain text, 1-5,000 characters.' });

export const createCommentBody = z
  .strictObject({
    content: commentText,
    parentId: z.uuid().optional().meta({ description: 'Reply to this comment (same submission).' }),
    answerId: z.uuid().optional().meta({ description: 'Top-level comment about one answer of the submission.' }),
  })
  .refine((body) => !(body.parentId && body.answerId), { message: 'Send parentId or answerId, not both', path: ['answerId'] })
  .meta({ id: 'CreateCommentRequest' });

export const editCommentBody = z.strictObject({ content: commentText }).meta({ id: 'EditCommentRequest' });

export const submitHeaders = z.object({
  'idempotency-key': z
    .uuid()
    .optional()
    .meta({ description: 'A new UUID per click on Submit, reused when retrying. The same key returns the submission already created instead of a second one.' }),
});
