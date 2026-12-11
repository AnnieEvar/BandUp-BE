import { z } from 'zod';
import { QuestionType } from '../../../../generated/prisma/enums.js';

const skill = z.enum(['READING', 'LISTENING']);
const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
const search = z.string().trim().min(1).max(100);

export const testIdParams = z.object({ testId: z.uuid() });
export const sectionIdParams = z.object({ sectionId: z.uuid() });
export const attemptIdParams = z.object({ attemptId: z.uuid() });

export const listTestsQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  q: search.optional().meta({ description: 'Search in title and topic.' }),
});

export const listSectionsQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  q: search.optional().meta({ description: 'Search in title.' }),
  part: z.coerce
    .number()
    .int()
    .min(1)
    .max(4)
    .optional()
    .meta({ description: 'Position inside its test: Reading 1–3, Listening 1–4. Only sections that belong to a test match.' }),
  questionType: z.enum(QuestionType).optional().meta({ description: 'Sections with at least one group of this type.' }),
});

export const listAttemptsQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  mode: z.enum(['TEST', 'SECTION']).optional(),
});

export const startAttemptBody = z
  .union([
    z.strictObject({
      practiceTestId: z.uuid(),
      timeLimitMinutes: z.int().optional().meta({
        description: 'Multiple of 5 within the skill range (Reading 50–70, Listening 30–50). Omitted = default.',
        example: 60,
      }),
    }),
    z.strictObject({ sectionId: z.uuid() }),
  ])
  .meta({ id: 'StartAttemptRequest', description: 'Send exactly one of practiceTestId or sectionId.' });

const anchor = z
  .strictObject({
    startXPath: z.string().min(1).max(2000),
    startOffset: z.int().min(0),
    endXPath: z.string().min(1).max(2000),
    endOffset: z.int().min(0),
  })
  .meta({ id: 'AnnotationAnchor', description: 'XPath to a DOM text node + character offset, made by the FE. The BE only checks the shape.' });

const annotation = z
  .strictObject({
    sectionId: z.uuid(),
    type: z.enum(['HIGHLIGHT', 'NOTE']),
    selectedText: z.string().min(1),
    content: z.string().trim().min(1).optional(),
    anchor,
  })
  .superRefine((value, ctx) => {
    if (value.type === 'NOTE' && value.content === undefined) {
      ctx.addIssue({ code: 'custom', path: ['content'], message: 'A note needs content' });
    }
    if (value.type === 'HIGHLIGHT' && value.content !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['content'], message: 'A highlight has no content' });
    }
  })
  .meta({ id: 'AnnotationInput', description: 'NOTE needs content; HIGHLIGHT has no content. sectionId must belong to the attempt.' });

const answer = z.record(z.string(), z.unknown()).meta({
  description:
    'One shape per question type: { value } for TRUE_FALSE_NOT_GIVEN / YES_NO_NOT_GIVEN, { keys } for MULTIPLE_CHOICE_MULTIPLE and OTHER MULTI_KEY, { text } for GAP_FILLING and OTHER TEXT, { key } for the rest. A wrong shape returns 400.',
  example: { value: 'TRUE' },
});

export const submitAttemptBody = z
  .strictObject({
    answers: z
      .array(z.strictObject({ questionId: z.uuid(), answer }))
      .max(200)
      .meta({ description: 'Blank questions are left out. Each questionId belongs to the attempt and appears once.' }),
    annotations: z.array(annotation),
  })
  .meta({ id: 'SubmitAttemptRequest' });

export const annotationsBody = z
  .strictObject({ annotations: z.array(annotation).meta({ description: 'Replaces every annotation of the attempt. [] clears them.' }) })
  .meta({ id: 'ReplaceAnnotationsRequest' });
