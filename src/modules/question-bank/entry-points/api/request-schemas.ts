import { z } from 'zod';
import { groupSchema } from '../../domain/question-types.js';

const title = z.string().trim().min(1).max(200);
const skill = z.enum(['READING', 'LISTENING']);
const topic = z.string().trim().min(1).max(100).nullable();
const contentText = z.string().trim().min(1).max(50_000).nullable();
const mediaUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .nullable()
  .meta({ description: 'The url returned by MD-01. 400 if it is not our storage, 422 MEDIA_INVALID if the file is missing, of the wrong type or too large.' });
const notEmpty = (body: object) => Object.keys(body).length > 0;
const childIds = z.array(z.uuid()).meta({ description: 'Exactly the current children, in the new order.' });

export const testIdParams = z.object({ testId: z.uuid().meta({ description: 'Practice test UUID.' }) });
export const sectionIdParams = z.object({ sectionId: z.uuid().meta({ description: 'Practice section UUID.' }) });
export const groupIdParams = z.object({ groupId: z.uuid().meta({ description: 'Question group UUID.' }) });
export const questionIdParams = z.object({ questionId: z.uuid().meta({ description: 'Question UUID.' }) });

const listQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  skill: skill.optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']).optional(),
  q: z.string().trim().min(1).max(100).optional().meta({ description: 'Case-insensitive title search.' }),
  includeDeleted: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
};

export const listTestsQuery = z.strictObject(listQuery);

export const listSectionsQuery = z.strictObject({
  ...listQuery,
  placement: z.enum(['ALL', 'STANDALONE', 'ATTACHED']).default('ALL'),
  practiceTestId: z.uuid().optional().meta({ description: 'Only sections attached to this test.' }),
});

export const statusBody = z
  .strictObject({
    status: z.enum(['ACTIVE', 'INACTIVE']).meta({ description: 'DRAFT→ACTIVE, ACTIVE→INACTIVE, INACTIVE→ACTIVE. Nothing returns to DRAFT.' }),
  })
  .meta({ id: 'ChangeStatusRequest' });

export const coverBody = z.strictObject({ coverImageUrl: mediaUrl }).meta({ id: 'CoverRequest' });

export const createTestBody = z.strictObject({ title, skill, topic: topic.optional() }).meta({ id: 'CreatePracticeTestRequest' });

export const editTestBody = z
  .strictObject({ title: title.optional(), skill: skill.optional(), topic: topic.optional() })
  .refine(notEmpty, 'Send at least one field')
  .meta({ id: 'UpdatePracticeTestRequest', description: 'Send at least one field.' });

export const sectionOrderBody = z.strictObject({ sectionIds: childIds }).meta({ id: 'SectionOrderRequest' });

export const createSectionBody = z
  .strictObject({
    title,
    skill,
    contentText: contentText.optional(),
    audioUrl: mediaUrl.optional(),
    groups: z.array(groupSchema).max(50).optional().meta({ description: 'Stored in array order (groupOrder 1..n).' }),
  })
  .meta({ id: 'CreatePracticeSectionRequest', description: 'READING needs contentText; LISTENING needs audioUrl.' });

export const editSectionBody = z
  .strictObject({
    title: title.optional(),
    skill: skill.optional(),
    contentText: contentText.optional(),
    audioUrl: mediaUrl.optional(),
  })
  .refine(notEmpty, 'Send at least one field')
  .meta({ id: 'UpdatePracticeSectionRequest', description: 'Send at least one field.' });

export const placementBody = z
  .strictObject({ practiceTestId: z.uuid().nullable() })
  .meta({
    id: 'PlacementRequest',
    description: 'A test id attaches (or moves) the section as the last section of that test; null detaches it.',
  });

export const groupBody = groupSchema;

export const groupOrderBody = z.strictObject({ groupIds: childIds }).meta({ id: 'GroupOrderRequest' });

export const editGroupBody = z
  .strictObject({
    questionType: z.string().optional().meta({ description: 'Only while the group has no questions.' }),
    instruction: z.unknown().optional().meta({ description: 'Text, 1–5000 characters.' }),
    content: z.unknown().optional().meta({ description: 'Display-only JSON, or null.' }),
    imageUrl: z.unknown().optional().meta({ description: 'The url returned by MD-01, or null. Required for MAP_DIAGRAM.' }),
    sharedOptions: z.unknown().optional().meta({ description: 'Options shared by the group (MATCHING_*, MAP_DIAGRAM), or null.' }),
  })
  .refine(notEmpty, 'Send at least one field')
  .meta({
    id: 'UpdateQuestionGroupRequest',
    description: 'Merged into the stored group (missing = keep, null = clear), then the whole group is checked against its questionType.',
  });

export const questionOrderBody = z.strictObject({ questionIds: childIds }).meta({ id: 'QuestionOrderRequest' });

export const editQuestionBody = z
  .strictObject({
    content: z.unknown().optional().meta({ description: 'Question text, 1–2000 characters.' }),
    questionData: z.unknown().optional().meta({ description: 'Shape follows the group questionType.' }),
    answerData: z.unknown().optional().meta({ description: 'Shape follows the group questionType.' }),
    explanation: z.unknown().optional().meta({ description: 'Text or null.' }),
  })
  .refine(notEmpty, 'Send at least one field')
  .meta({
    id: 'UpdateQuestionRequest',
    description: 'Merged into the stored question, then checked against the group questionType.',
  });
