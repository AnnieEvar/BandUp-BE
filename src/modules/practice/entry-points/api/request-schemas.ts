import { z } from 'zod';
import { QuestionType } from '../../../../generated/prisma/enums.js';

const skill = z.enum(['READING', 'LISTENING']);
const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
const search = z.string().trim().min(1).max(100);

export const testIdParams = z.object({ testId: z.uuid() });
export const sectionIdParams = z.object({ sectionId: z.uuid() });
export const attemptIdParams = z.object({ attemptId: z.uuid() });

export const listTestsQuery = z.strictObject({ page, pageSize, skill: skill.optional(), q: search.optional() });

export const listSectionsQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  q: search.optional(),
  part: z.coerce.number().int().min(1).max(4).optional(),
  questionType: z.enum(QuestionType).optional(),
});

export const listAttemptsQuery = z.strictObject({
  page,
  pageSize,
  skill: skill.optional(),
  mode: z.enum(['TEST', 'SECTION']).optional(),
});

export const startAttemptBody = z.union([
  z.strictObject({ practiceTestId: z.uuid(), timeLimitMinutes: z.int().optional() }),
  z.strictObject({ sectionId: z.uuid() }),
]);

const anchor = z.strictObject({
  startXPath: z.string().min(1).max(2000),
  startOffset: z.int().min(0),
  endXPath: z.string().min(1).max(2000),
  endOffset: z.int().min(0),
});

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
  });

export const submitAttemptBody = z.strictObject({
  answers: z.array(z.strictObject({ questionId: z.uuid(), answer: z.record(z.string(), z.unknown()) })).max(200),
  annotations: z.array(annotation),
});

export const annotationsBody = z.strictObject({ annotations: z.array(annotation) });
