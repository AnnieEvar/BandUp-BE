import { z } from 'zod';
import { groupSchema } from '../../domain/question-types.js';

const title = z.string().trim().min(1).max(200);
const skill = z.enum(['READING', 'LISTENING']);
const topic = z.string().trim().min(1).max(100).nullable();
const contentText = z.string().trim().min(1).max(50_000).nullable();
const mediaUrl = z.url({ protocol: /^https$/ }).max(2048).nullable();
const notEmpty = (body: object) => Object.keys(body).length > 0;

export const testIdParams = z.object({ testId: z.uuid() });
export const sectionIdParams = z.object({ sectionId: z.uuid() });
export const groupIdParams = z.object({ groupId: z.uuid() });
export const questionIdParams = z.object({ questionId: z.uuid() });

const listQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  skill: skill.optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  includeDeleted: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
};

export const listTestsQuery = z.strictObject(listQuery);

export const listSectionsQuery = z.strictObject({
  ...listQuery,
  placement: z.enum(['ALL', 'STANDALONE', 'ATTACHED']).default('ALL'),
  practiceTestId: z.uuid().optional(),
});

export const statusBody = z.strictObject({ status: z.enum(['ACTIVE', 'INACTIVE']) });

export const coverBody = z.strictObject({ coverImageUrl: mediaUrl });

export const createTestBody = z.strictObject({ title, skill, topic: topic.optional() });

export const editTestBody = z
  .strictObject({ title: title.optional(), skill: skill.optional(), topic: topic.optional() })
  .refine(notEmpty, 'Send at least one field');

export const sectionOrderBody = z.strictObject({ sectionIds: z.array(z.uuid()) });

export const createSectionBody = z.strictObject({
  title,
  skill,
  contentText: contentText.optional(),
  audioUrl: mediaUrl.optional(),
  groups: z.array(groupSchema).max(50).optional(),
});

export const editSectionBody = z
  .strictObject({
    title: title.optional(),
    skill: skill.optional(),
    contentText: contentText.optional(),
    audioUrl: mediaUrl.optional(),
  })
  .refine(notEmpty, 'Send at least one field');

export const placementBody = z.strictObject({ practiceTestId: z.uuid().nullable() });

export const groupBody = groupSchema;

export const groupOrderBody = z.strictObject({ groupIds: z.array(z.uuid()) });

export const editGroupBody = z
  .strictObject({
    questionType: z.string().optional(),
    instruction: z.unknown().optional(),
    content: z.unknown().optional(),
    imageUrl: z.unknown().optional(),
    sharedOptions: z.unknown().optional(),
  })
  .refine(notEmpty, 'Send at least one field');

export const questionOrderBody = z.strictObject({ questionIds: z.array(z.uuid()) });

export const editQuestionBody = z
  .strictObject({
    content: z.unknown().optional(),
    questionData: z.unknown().optional(),
    answerData: z.unknown().optional(),
    explanation: z.unknown().optional(),
  })
  .refine(notEmpty, 'Send at least one field');
