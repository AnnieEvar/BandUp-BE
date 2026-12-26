import { z } from 'zod';
import { pageOf, timestamp } from '../../../../docs/common.js';

const skill = z.enum(['WRITING', 'SPEAKING']);
const sectionStatus = z.enum(['ACTIVE', 'INACTIVE']).meta({ description: 'INACTIVE = archived: readable, no new posts, comments or votes.' });

const sectionRef = z
  .strictObject({ id: z.uuid(), skill, part: z.int(), category: z.string().nullable(), title: z.string() })
  .meta({ id: 'ForumSectionRef' });

const sectionCard = {
  id: z.uuid(),
  skill,
  part: z.int(),
  category: z.string().nullable(),
  title: z.string(),
  coverImageUrl: z.string().nullable(),
  status: sectionStatus,
  publishedAt: timestamp,
  contentEditedAt: timestamp.nullable().meta({ description: 'Shown as "edited" when set.' }),
  questionCount: z.int(),
  publicSubmissionCount: z.int(),
  mySubmissionCount: z.int().nullable().meta({ description: 'null for guests and non-students.' }),
};

const question = z
  .strictObject({
    id: z.uuid(),
    questionOrder: z.int(),
    content: z.string(),
    imageUrl: z.string().nullable(),
    cueCard: z.string().nullable(),
    examinerAudioUrl: z.string().nullable(),
    timeLimitSeconds: z.int().nullable(),
  })
  .meta({ id: 'ForumQuestion' });

export const forumSectionCard = z.strictObject(sectionCard).meta({ id: 'ForumSectionCard' });

export const forumSectionView = z
  .strictObject({
    ...sectionCard,
    prepSeconds: z.int().nullable().meta({ description: 'Speaking Part 2 only: preparation before recording (60).' }),
    suggestedMinutes: z.int().nullable().meta({ description: 'Writing only: 20 (Task 1) or 40 (Task 2). The timer counts up and never submits.' }),
    questions: z.array(question),
  })
  .meta({ id: 'ForumSectionView' });

const author = z
  .strictObject({
    id: z.uuid(),
    displayName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    active: z.boolean().meta({ description: 'false = the account is closed; do not link to it.' }),
  })
  .meta({ id: 'SubmissionAuthor' });

const gradingSummary = z
  .strictObject({ overallBand: z.number(), gradedAt: timestamp })
  .nullable()
  .meta({ id: 'GradingSummary', description: 'null until a teacher grades it. A graded submission is locked.' });

const sectionSummary = z.strictObject({ id: z.uuid(), skill, part: z.int(), category: z.string().nullable(), title: z.string() });

export const grading = z
  .strictObject({
    id: z.uuid(),
    skill,
    scores: z.record(z.string(), z.int()).meta({
      description: 'Writing: taskResponse, coherenceCohesion, lexicalResource, grammaticalRange. Speaking: fluencyCoherence, lexicalResource, grammaticalRange, pronunciation.',
      example: { taskResponse: 7, coherenceCohesion: 6, lexicalResource: 7, grammaticalRange: 6 },
    }),
    overallBand: z.number().meta({ description: 'Mean of the four bands rounded to the nearest 0.5; .25 and .75 go up.', example: 6.5 }),
    feedback: z.string(),
    teacher: z.strictObject({
      id: z.uuid(),
      displayName: z.string().nullable(),
      avatarUrl: z.string().nullable(),
      active: z.boolean(),
      verified: z.boolean(),
    }),
    createdAt: timestamp,
    editedAt: timestamp.nullable(),
  })
  .meta({ id: 'Grading' });

const summaryFields = {
  id: z.uuid(),
  section: sectionRef,
  author: author.nullable().meta({ description: 'null when the submission was deleted.' }),
  visibility: z.enum(['PUBLIC', 'PRIVATE']),
  wordCount: z.int().nullable(),
  commentCount: z.int(),
  upvotes: z.int(),
  myVote: z.boolean(),
  grading: gradingSummary,
  editedAt: timestamp.nullable(),
  createdAt: timestamp,
};

export const submissionSummary = z
  .strictObject({ ...summaryFields, excerpt: z.string().nullable().meta({ description: 'First 300 characters of a Writing answer.' }) })
  .meta({ id: 'SubmissionSummary' });

const answer = z
  .strictObject({
    id: z.uuid(),
    question: z.strictObject({ id: z.uuid(), questionOrder: z.int(), content: z.string(), imageUrl: z.string().nullable() }),
    content: z.string().nullable().meta({ description: 'Writing: the essay. Speaking: the transcript, if any.' }),
    wordCount: z.int().nullable(),
    durationSeconds: z.int().nullable().meta({ description: 'Speaking: length of the recording.' }),
    audioUrl: z.string().nullable().meta({ description: 'Speaking: link to listen, valid 15 minutes. null for guests.' }),
  })
  .meta({ id: 'SubmissionAnswer' });

export const submissionDetail = z
  .strictObject({
    ...summaryFields,
    grading: grading.nullable(),
    deleted: z.boolean(),
    durationSeconds: z.int(),
    answers: z.array(answer).meta({ description: 'Empty when the submission was deleted.' }),
    permissions: z
      .strictObject({
        canEdit: z.boolean(),
        canChangeVisibility: z.boolean(),
        canDelete: z.boolean(),
        canComment: z.boolean(),
        canVote: z.boolean(),
        canGrade: z.boolean().meta({ description: 'Verified teacher, PUBLIC, not graded, section ACTIVE.' }),
        canEditGrading: z.boolean().meta({ description: 'You graded it and the section is ACTIVE.' }),
      })
      .meta({ description: 'For showing buttons. The API still checks every rule.' }),
  })
  .meta({ id: 'SubmissionDetail' });

export const gradingQueuePage = pageOf(
  z.strictObject({
    submissionId: z.uuid(),
    section: sectionSummary,
    author,
    createdAt: timestamp,
    waitingHours: z.int(),
    upvotes: z.int(),
    priority: z.int().meta({ description: 'waitingHours + 12 × min(upvotes, 5).' }),
    wordCount: z.int().nullable().meta({ description: 'Writing only.' }),
    recordingSeconds: z.int().nullable().meta({ description: 'Speaking only: total length of the recordings.' }),
  }),
  'GradingQueuePage',
);

export const myGradingPage = z
  .strictObject({
    items: z.array(z.strictObject({
    submissionId: z.uuid(),
    section: sectionSummary,
    author,
    overallBand: z.number(),
    createdAt: timestamp,
    editedAt: timestamp.nullable(),
    })),
    page: z.int().min(1),
    pageSize: z.int().min(1).max(100),
    total: z.int().min(0),
    gradedThisWeek: z.int().meta({ description: 'Since Monday 00:00, Vietnam time.' }),
  })
  .meta({ id: 'MyGradingPage' });

export const forumSectionPage = pageOf(forumSectionCard, 'ForumSectionCardPage');
export const submissionPage = pageOf(submissionSummary, 'SubmissionPage');

export const commentItem = z
  .strictObject({
    id: z.uuid(),
    submissionId: z.uuid(),
    parentId: z.uuid().nullable(),
    answerId: z.uuid().nullable(),
    author: author.nullable().meta({ description: 'null when the comment was deleted.' }),
    content: z.string().nullable().meta({ description: 'null when the comment was deleted.' }),
    deleted: z.boolean(),
    upvotes: z.int(),
    myVote: z.boolean(),
    editedAt: timestamp.nullable(),
    createdAt: timestamp,
  })
  .meta({ id: 'CommentItem' });

export const commentList = z
  .strictObject({ items: z.array(commentItem).meta({ description: 'Every comment of the submission, oldest first. Build the tree from parentId.' }) })
  .meta({ id: 'CommentList' });

export const voteResult = z.strictObject({ upvotes: z.int(), myVote: z.boolean() }).meta({ id: 'VoteResult' });
