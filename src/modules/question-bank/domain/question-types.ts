import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const key = z.string().trim().min(1).max(10);
const option = z.strictObject({ key, text: text(1000) });
const httpsUrl = z.url({ protocol: /^https$/ }).max(2048);
const noData = z.strictObject({});
const answerKey = z.strictObject({ key });
const accepted = z.array(text(200)).min(1).max(20);

const sharedOptions = z.strictObject({
  options: z.array(option).min(2).max(50),
  allowReuse: z.boolean(),
});

const mapOptions = z.strictObject({
  options: z.array(z.strictObject({ key, text: z.string().trim().max(1000).optional() })).min(2).max(50),
  allowReuse: z.boolean(),
});

const plainGroup = { imageUrl: httpsUrl.nullish(), sharedOptions: z.null().optional() };
const matchingGroup = { imageUrl: httpsUrl.nullish(), sharedOptions };
const mapGroup = { imageUrl: httpsUrl, sharedOptions: mapOptions };
const otherGroup = { imageUrl: httpsUrl.nullish(), sharedOptions: z.record(z.string(), z.json()).nullish() };

const otherAnswer = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('SINGLE_KEY'), key }),
  z.strictObject({ mode: z.literal('MULTI_KEY'), keys: z.array(key).min(2).max(20) }),
  z.strictObject({ mode: z.literal('TEXT'), accepted }),
]);

function question<Data extends z.ZodType, Answer extends z.ZodType>(questionData: Data, answerData: Answer) {
  return z.strictObject({
    content: text(2000),
    questionData,
    answerData,
    explanation: z.string().trim().max(5000).nullish(),
  });
}

function group<Type extends string, Fields extends z.ZodRawShape, Question extends z.ZodType>(
  questionType: Type,
  fields: Fields,
  questionSchema: Question,
) {
  return z.strictObject({
    questionType: z.literal(questionType),
    instruction: text(5000),
    content: z.json().nullish(),
    ...fields,
    questions: z.array(questionSchema).max(100).default([]),
  });
}

const groupTypes = z.discriminatedUnion('questionType', [
  group('TRUE_FALSE_NOT_GIVEN', plainGroup, question(noData, z.strictObject({ value: z.enum(['TRUE', 'FALSE', 'NOT_GIVEN']) }))),
  group('YES_NO_NOT_GIVEN', plainGroup, question(noData, z.strictObject({ value: z.enum(['YES', 'NO', 'NOT_GIVEN']) }))),
  group('MULTIPLE_CHOICE_SINGLE', plainGroup, question(z.strictObject({ options: z.array(option).min(2).max(10) }), answerKey)),
  group('MULTIPLE_CHOICE_MULTIPLE', plainGroup, question(
    z.strictObject({ options: z.array(option).min(3).max(10), selectCount: z.int().min(2).max(9) }),
    z.strictObject({ keys: z.array(key).min(2).max(9) }),
  )),
  group('MATCHING_HEADINGS', matchingGroup, question(noData, answerKey)),
  group('MATCHING_INFORMATION', matchingGroup, question(noData, answerKey)),
  group('MATCHING_FEATURES', matchingGroup, question(noData, answerKey)),
  group('MAP_DIAGRAM', mapGroup, question(noData, answerKey)),
  group('GAP_FILLING', plainGroup, question(noData, z.strictObject({ accepted }))),
  group('OTHER', otherGroup, question(z.record(z.string(), z.json()), otherAnswer)),
]);

export type GroupInput = z.infer<typeof groupTypes>;

function hasDuplicates(values: string[]) {
  return new Set(values).size !== values.length;
}

function checkAnswers(group: GroupInput, addError: (path: (string | number)[], message: string) => void) {
  switch (group.questionType) {
    case 'MULTIPLE_CHOICE_SINGLE':
      group.questions.forEach((item, index) => {
        const options = item.questionData.options.map((choice) => choice.key);
        if (hasDuplicates(options)) addError(['questions', index, 'questionData', 'options'], 'Option keys must be unique');
        if (!options.includes(item.answerData.key)) addError(['questions', index, 'answerData', 'key'], 'Answer must be one of the options');
      });
      break;

    case 'MULTIPLE_CHOICE_MULTIPLE':
      group.questions.forEach((item, index) => {
        const options = item.questionData.options.map((choice) => choice.key);
        const answers = item.answerData.keys;
        const { selectCount } = item.questionData;
        if (hasDuplicates(options)) addError(['questions', index, 'questionData', 'options'], 'Option keys must be unique');
        if (selectCount >= options.length) addError(['questions', index, 'questionData', 'selectCount'], 'selectCount must be smaller than the number of options');
        if (answers.length !== selectCount) addError(['questions', index, 'answerData', 'keys'], `Exactly ${selectCount} answers are required`);
        if (hasDuplicates(answers)) addError(['questions', index, 'answerData', 'keys'], 'Answers must not repeat');
        if (answers.some((answer) => !options.includes(answer))) addError(['questions', index, 'answerData', 'keys'], 'Every answer must be one of the options');
      });
      break;

    case 'MATCHING_HEADINGS':
    case 'MATCHING_INFORMATION':
    case 'MATCHING_FEATURES':
    case 'MAP_DIAGRAM': {
      const options = group.sharedOptions.options.map((choice) => choice.key);
      const answers = group.questions.map((item) => item.answerData.key);
      if (hasDuplicates(options)) addError(['sharedOptions', 'options'], 'Option keys must be unique');
      answers.forEach((answer, index) => {
        if (!options.includes(answer)) addError(['questions', index, 'answerData', 'key'], 'Answer must be one of the shared options');
      });
      if (!group.sharedOptions.allowReuse && hasDuplicates(answers)) {
        addError(['questions'], 'Two questions use the same answer but allowReuse is false');
      }
      break;
    }

    case 'OTHER':
      group.questions.forEach((item, index) => {
        if (item.answerData.mode === 'MULTI_KEY' && hasDuplicates(item.answerData.keys)) {
          addError(['questions', index, 'answerData', 'keys'], 'Answers must not repeat');
        }
      });
      break;
  }
}

export const groupSchema = groupTypes.superRefine((group, ctx) => {
  checkAnswers(group, (path, message) => ctx.addIssue({ code: 'custom', path, message }));
});
