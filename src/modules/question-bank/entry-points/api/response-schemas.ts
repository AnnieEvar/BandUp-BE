import { z } from 'zod';
import { anyJson, pageOf, timestamp } from '../../../../docs/common.js';
import { QuestionType } from '../../../../generated/prisma/enums.js';

export const skill = z.enum(['READING', 'LISTENING']).meta({ id: 'PracticeSkill' });

export const questionType = z.enum(QuestionType).meta({ id: 'QuestionType' });

export const contentStatus = z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']).meta({
  id: 'ContentStatus',
  description:
    'DRAFT: never published, hidden, fully editable. ACTIVE: visible to students, not editable. INACTIVE: hidden for maintenance (text, answers and explanations only).',
});

const editMode = z.enum(['FULL', 'CONTENT_ONLY', 'NONE']).meta({
  id: 'EditMode',
  description: 'FULL: everything editable (draft). CONTENT_ONLY: text, answers and explanations only. NONE: published or deleted.',
});

export const coverImageUrl = z.string().nullable().meta({ description: 'Public URL of the cover image (uploaded via MD-01). null = no cover.' });

const deletedAt = timestamp.nullable().meta({ description: 'Soft-deletion time. null when not deleted.' });

export const publishCheck = z
  .strictObject({
    ready: z.boolean(),
    issues: z.array(
      z.strictObject({
        code: z.enum(['SECTION_HAS_NO_GROUPS', 'GROUP_HAS_NO_QUESTIONS', 'SECTION_COUNT_INVALID', 'QUESTION_COUNT_INVALID', 'BLANK_MARKER_INVALID']),
        path: z.string().meta({ example: 'sections.1.groups.0' }),
        message: z.string(),
      }),
    ),
  })
  .meta({ id: 'PublishCheck', description: 'What publishing would reject right now.' });

const testRef = z.strictObject({ id: z.uuid(), title: z.string(), status: contentStatus }).meta({ id: 'TestRef' });

const questionDetail = z
  .strictObject({
    id: z.uuid(),
    questionOrder: z.int().min(1),
    content: z.string(),
    questionData: anyJson('Type-specific data, e.g. options.'),
    answerData: anyJson('The answer key.'),
    explanation: z.string().nullable(),
  })
  .meta({ id: 'QuestionDetail' });

const groupDetail = z
  .strictObject({
    id: z.uuid(),
    groupOrder: z.int().min(1),
    questionType,
    instruction: z.string(),
    content: anyJson('Display-only JSON, or null. {{n}} in a string marks the blank of question n of this group.'),
    imageUrl: z.string().nullable(),
    sharedOptions: anyJson('Options shared by the group, or null.'),
    questions: z.array(questionDetail),
  })
  .meta({ id: 'QuestionGroupDetail' });

const testSummaryFields = {
  id: z.uuid(),
  title: z.string(),
  skill,
  topic: z.string().nullable(),
  source: z.string().nullable().meta({ example: 'Cambridge 18' }),
  coverImageUrl,
  status: contentStatus,
  deletedAt,
  createdAt: timestamp,
  updatedAt: timestamp,
};

export const practiceTestSummary = z
  .strictObject({ ...testSummaryFields, sectionCount: z.int().min(0) })
  .meta({ id: 'PracticeTestSummary' });

export const practiceTestDetail = z
  .strictObject({
    ...testSummaryFields,
    sections: z
      .array(z.strictObject({ id: z.uuid(), title: z.string(), status: contentStatus, sectionOrder: z.int().min(1), units: z.int().min(0) }))
      .meta({ description: 'Ordered by sectionOrder (1..k without gaps).' }),
    totalUnits: z.int().min(0),
    editMode,
    publishCheck,
  })
  .meta({ id: 'PracticeTestDetail' });

const sectionSummaryFields = {
  id: z.uuid(),
  title: z.string(),
  skill,
  coverImageUrl,
  status: contentStatus,
  sectionOrder: z.int().min(1).nullable(),
  deletedAt,
  createdAt: timestamp,
  updatedAt: timestamp,
  practiceTest: testRef.nullable().meta({ description: 'The test this section belongs to, or null when standalone.' }),
};

export const practiceSectionSummary = z
  .strictObject({ ...sectionSummaryFields, groupCount: z.int().min(0) })
  .meta({ id: 'PracticeSectionSummary' });

export const practiceSectionDetail = z
  .strictObject({
    ...sectionSummaryFields,
    practiceTestId: z.uuid().nullable(),
    contentText: z.string().nullable(),
    audioUrl: z.string().nullable(),
    transcript: z.string().nullable(),
    groups: z.array(groupDetail),
    totalUnits: z.int().min(0),
    editMode,
    publishCheck,
  })
  .meta({ id: 'PracticeSectionDetail' });

export const practiceTestPage = pageOf(practiceTestSummary, 'PracticeTestPage');
export const practiceSectionPage = pageOf(practiceSectionSummary, 'PracticeSectionPage');

const forumSkill = z.enum(['WRITING', 'SPEAKING']).meta({ id: 'ForumSkill' });

const forumPublishCheck = z
  .strictObject({
    ready: z.boolean(),
    issues: z.array(
      z.strictObject({
        code: z.enum(['NO_QUESTIONS', 'QUESTION_COUNT_INVALID', 'IMAGE_MISSING', 'AUDIO_MISSING', 'CUE_CARD_MISSING']),
        path: z.string().meta({ example: 'questions.0' }),
        message: z.string(),
      }),
    ),
  })
  .meta({ id: 'ForumPublishCheck', description: 'What publishing would reject right now.' });

const forumSectionFields = {
  id: z.uuid(),
  skill: forumSkill,
  part: z.int().min(1).max(3),
  category: z.string().nullable(),
  title: z.string(),
  coverImageUrl,
  status: contentStatus,
  publishedAt: timestamp.nullable(),
  contentEditedAt: timestamp.nullable().meta({ description: 'Last content change after publishing. Shown as "edited".' }),
  createdAt: timestamp,
  updatedAt: timestamp,
};

const forumQuestionDetail = z
  .strictObject({
    id: z.uuid(),
    questionOrder: z.int().min(1),
    content: z.string(),
    imageUrl: z.string().nullable(),
    cueCard: z.string().nullable(),
    examinerAudioUrl: z.string().nullable(),
    timeLimitSeconds: z.int().nullable(),
  })
  .meta({ id: 'ForumQuestionDetail' });

export const forumSectionSummary = z
  .strictObject({ ...forumSectionFields, questionCount: z.int().min(0) })
  .meta({ id: 'ForumSectionSummary' });

export const forumSectionDetail = z
  .strictObject({
    ...forumSectionFields,
    questions: z.array(forumQuestionDetail),
    submissionCount: z.int().min(0),
    publishCheck: forumPublishCheck,
  })
  .meta({ id: 'ForumSectionDetail' });

export const forumSectionPage = pageOf(forumSectionSummary, 'ForumSectionPage');

export const importCheck = z
  .strictObject({
    valid: z.literal(true).meta({ description: 'Always true: an invalid body gets 400 or 422 instead.' }),
    publishCheck: publishCheck.meta({ description: 'What publishing the imported test would still reject. Importing works anyway.' }),
  })
  .meta({ id: 'ImportCheck' });
