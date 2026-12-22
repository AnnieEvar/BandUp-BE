import { z } from 'zod';
import { anyJson, pageOf, timestamp } from '../../../../docs/common.js';
import { coverImageUrl, questionType, skill } from '../../../question-bank/entry-points/api/response-schemas.js';

const mode = z.enum(['TEST', 'SECTION']).meta({ id: 'AttemptMode', description: 'TEST = full test, SECTION = one section.' });
const band = z.number().nullable().meta({ description: 'Academic band; null for a section attempt.', example: 7 });

const lastTestAttempt = z
  .strictObject({ id: z.uuid(), band: z.number().meta({ example: 6.5 }), submittedAt: timestamp })
  .nullable()
  .meta({ id: 'LastTestAttempt', description: 'Latest SUBMITTED full-test attempt of the logged-in user. null for guests or when never submitted.' });

const lastSectionAttempt = z
  .strictObject({
    id: z.uuid(),
    score: z.int().meta({ example: 9 }),
    maxScore: z.int().meta({ example: 13 }),
    submittedAt: timestamp,
  })
  .nullable()
  .meta({
    id: 'LastSectionAttempt',
    description: 'Latest SUBMITTED section-practice attempt (full tests are not counted). null for guests or when never practised.',
  });

const testInfo = {
  id: z.uuid(),
  skill,
  title: z.string().meta({ example: 'Cambridge 18 Test 1' }),
  topic: z.string().nullable(),
  source: z.string().nullable().meta({ example: 'Cambridge 18' }),
  coverImageUrl,
  createdAt: timestamp,
  totalQuestions: z.int().meta({ example: 40 }),
};

export const studentTestSummary = z
  .strictObject({ ...testInfo, myLastAttempt: lastTestAttempt })
  .meta({ id: 'StudentTestSummary' });

export const studentTestDetail = z
  .strictObject({
    ...testInfo,
    sections: z.array(
      z.strictObject({
        id: z.uuid(),
        part: z.int().min(1).max(4),
        title: z.string(),
        coverImageUrl,
        totalQuestions: z.int(),
        questionTypes: z.array(questionType),
      }),
    ),
    timeLimit: z
      .strictObject({ min: z.int(), max: z.int(), step: z.int(), default: z.int() })
      .meta({ description: 'Choices for the countdown picker. Reading 50–70 (default 60), Listening 30–50 (default 40).' }),
    myLastAttempt: lastTestAttempt,
  })
  .meta({ id: 'StudentTestDetail' });

export const studentSection = z
  .strictObject({
    id: z.uuid(),
    skill,
    title: z.string(),
    coverImageUrl,
    part: z.int().min(1).max(4).nullable().meta({ description: 'null for a standalone section.' }),
    practiceTest: z.strictObject({ id: z.uuid(), title: z.string() }).nullable().meta({ description: 'null for a standalone section.' }),
    totalQuestions: z.int(),
    questionTypes: z.array(questionType),
    myLastAttempt: lastSectionAttempt,
  })
  .meta({ id: 'StudentSectionSummary' });

const question = {
  id: z.uuid(),
  number: z.int().min(1).meta({ description: 'IELTS question number, continuous across parts. A question worth 2 takes two numbers.' }),
  units: z.int().min(1),
  content: z.string(),
  questionData: anyJson('Type-specific data, e.g. options.'),
};

const reviewQuestion = {
  ...question,
  answerData: anyJson('The answer key.'),
  explanation: z.string().nullable(),
  yourAnswer: anyJson('What the student sent, or null when left blank.'),
  score: z.int().min(0),
};

function contentWith<Question extends z.ZodRawShape, Extra extends z.ZodRawShape>(questionFields: Question, sectionExtra: Extra, id: string) {
  return z
    .strictObject({
      sections: z.array(
        z.strictObject({
          id: z.uuid(),
          part: z.int().nullable(),
          skill,
          title: z.string(),
          contentText: z.string().nullable(),
          audioUrl: z.string().nullable(),
          ...sectionExtra,
          groups: z.array(
            z.strictObject({
              id: z.uuid(),
              questionType,
              instruction: z.string(),
              content: anyJson('Display-only JSON, or null. {{n}} in a string marks where question n of this group (1-based) goes.'),
              imageUrl: z.string().nullable(),
              sharedOptions: anyJson('Options shared by the group, or null.'),
              questions: z.array(z.strictObject(questionFields)),
            }),
          ),
        }),
      ),
    })
    .meta({ id });
}

const annotation = z
  .strictObject({
    id: z.uuid(),
    sectionId: z.uuid(),
    type: z.enum(['HIGHLIGHT', 'NOTE']),
    selectedText: z.string(),
    content: z.string().nullable(),
    anchor: anyJson('The anchor sent with AnnotationInput.'),
    createdAt: timestamp,
  })
  .meta({ id: 'Annotation' });

const targetIds = {
  practiceTestId: z.uuid().nullable().meta({ description: 'Set for a full-test attempt. Use it to retake the same test.' }),
  sectionId: z.uuid().nullable().meta({ description: 'Set for a section attempt. Use it to retake the same section.' }),
};

export const attemptInProgress = z
  .strictObject({
    id: z.uuid(),
    status: z.literal('IN_PROGRESS'),
    mode,
    ...targetIds,
    startedAt: timestamp,
    timeLimitMinutes: z.int().nullable(),
    deadlineAt: timestamp.nullable().meta({ description: 'startedAt + timeLimitMinutes; null for a section. The FE submits at this time.' }),
    content: contentWith(question, {}, 'PracticeContent').meta({ description: 'Never contains answerData, explanation or transcript.' }),
  })
  .meta({ id: 'AttemptInProgress' });

export const attemptResult = z
  .strictObject({
    id: z.uuid(),
    status: z.literal('SUBMITTED'),
    mode,
    ...targetIds,
    startedAt: timestamp,
    submittedAt: timestamp,
    durationSeconds: z.int(),
    timeLimitMinutes: z.int().nullable(),
    score: z.int(),
    maxScore: z.int(),
    band,
    content: contentWith(
      reviewQuestion,
      { transcript: z.string().nullable().meta({ description: 'Listening transcript, or null.' }) },
      'ReviewContent',
    ),
    annotations: z.array(annotation),
  })
  .meta({ id: 'AttemptResult' });

export const attempt = z.discriminatedUnion('status', [attemptInProgress, attemptResult]);

const target = z
  .strictObject({
    id: z.uuid().meta({ description: 'The test id (TEST) or section id (SECTION).' }),
    title: z.string(),
    part: z.int().nullable(),
    practiceTestTitle: z.string().nullable(),
  })
  .meta({ id: 'AttemptTarget' });

const historyItem = z
  .strictObject({
    id: z.uuid(),
    mode,
    skill,
    target,
    score: z.int(),
    maxScore: z.int(),
    band,
    correct: z.int().min(0).meta({ description: 'Equals score. Counted in units: a "Choose TWO" question is 2.' }),
    incorrect: z.int().min(0),
    unanswered: z.int().min(0).meta({ description: 'correct + incorrect + unanswered = maxScore.' }),
    durationSeconds: z.int(),
    submittedAt: timestamp,
  })
  .meta({ id: 'AttemptHistoryItem' });

export const studentTestPage = pageOf(studentTestSummary, 'StudentTestPage');
export const studentSectionPage = pageOf(studentSection, 'StudentSectionPage');
export const attemptHistoryPage = pageOf(historyItem, 'AttemptHistoryPage');
export const annotationList = z.strictObject({ annotations: z.array(annotation) }).meta({ id: 'AnnotationList' });

export const activeAttemptList = z
  .strictObject({
    items: z.array(
      z.strictObject({
        id: z.uuid(),
        mode,
        skill,
        target,
        startedAt: timestamp,
        timeLimitMinutes: z.int().nullable(),
        deadlineAt: timestamp.nullable(),
      }),
    ),
  })
  .meta({ id: 'ActiveAttemptList' });

export const sourceList = z
  .strictObject({ items: z.array(z.string()).meta({ description: 'Sorted, without duplicates.', example: ['Cambridge 18', 'Cambridge 19'] }) })
  .meta({ id: 'SourceList' });

const tally = {
  total: z.int().min(0).meta({ description: 'Units: a "Choose TWO" question is 2.' }),
  correct: z.int().min(0),
  incorrect: z.int().min(0),
  unanswered: z.int().min(0),
  accuracy: z.number().min(0).max(1).nullable().meta({ description: 'correct / total, 3 decimals; null when total is 0.', example: 0.775 }),
};

export const attemptAnalysis = z
  .strictObject({
    skill,
    attempts: z.int().min(0).meta({ description: 'Submitted attempts counted.' }),
    questionTypes: z
      .array(z.strictObject({ questionType, ...tally }))
      .meta({ description: 'Weakest first (lowest accuracy).' }),
    parts: z
      .array(z.strictObject({ part: z.int().min(1).max(4).nullable().meta({ description: 'Position in the test; null for standalone sections.' }), ...tally }))
      .meta({ description: 'Ordered by part, null last.' }),
  })
  .meta({ id: 'AttemptAnalysis' });
