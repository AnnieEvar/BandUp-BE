import { z } from 'zod';

export type StudentAnswer = { value: string } | { key: string } | { keys: string[] } | { text: string };

type QuestionForAnswer = { questionData: unknown; answerData: unknown };

const key = z.string().trim().min(1).max(10);
const keyAnswer = z.strictObject({ key });
const textAnswer = z.strictObject({ text: z.string().trim().min(1).max(200) });

function keysAnswer(max: number) {
  return z.strictObject({
    keys: z
      .array(key)
      .min(1)
      .max(max)
      .refine((keys) => new Set(keys).size === keys.length, 'Keys must be unique'),
  });
}

export function answerSchemaFor(questionType: string, question: QuestionForAnswer): z.ZodType<StudentAnswer> {
  const data = question.questionData as { selectCount?: number };
  const correct = question.answerData as { mode?: string; keys?: string[] };

  switch (questionType) {
    case 'TRUE_FALSE_NOT_GIVEN':
      return z.strictObject({ value: z.enum(['TRUE', 'FALSE', 'NOT_GIVEN']) });
    case 'YES_NO_NOT_GIVEN':
      return z.strictObject({ value: z.enum(['YES', 'NO', 'NOT_GIVEN']) });
    case 'MULTIPLE_CHOICE_MULTIPLE':
      return keysAnswer(data.selectCount ?? 1);
    case 'GAP_FILLING':
      return textAnswer;
    case 'OTHER':
      if (correct.mode === 'MULTI_KEY') return keysAnswer(correct.keys?.length ?? 1);
      if (correct.mode === 'TEXT') return textAnswer;
      return keyAnswer;
    default:
      return keyAnswer;
  }
}
