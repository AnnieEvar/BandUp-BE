import { z } from 'zod';
import { groupSchema } from '../../domain/question-types.js';

const title = z.string().trim().min(1).max(200);
const skill = z.enum(['READING', 'LISTENING']);
const topic = z.string().trim().min(1).max(100).nullable();
const source = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .nullable()
  .meta({ description: 'Where the test comes from, e.g. "Cambridge 18". Free text; students filter by the exact value.' });
const transcript = z
  .string()
  .trim()
  .min(1)
  .max(50_000)
  .nullable()
  .meta({ description: 'LISTENING only. Plain text; students see it only when reviewing a submitted attempt.' });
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

export const createTestBody = z
  .strictObject({ title, skill, topic: topic.optional(), source: source.optional() })
  .meta({ id: 'CreatePracticeTestRequest' });

export const editTestBody = z
  .strictObject({ title: title.optional(), skill: skill.optional(), topic: topic.optional(), source: source.optional() })
  .refine(notEmpty, 'Send at least one field')
  .meta({ id: 'UpdatePracticeTestRequest', description: 'Send at least one field.' });

export const sectionOrderBody = z.strictObject({ sectionIds: childIds }).meta({ id: 'SectionOrderRequest' });

export const createSectionBody = z
  .strictObject({
    title,
    skill,
    contentText: contentText.optional(),
    audioUrl: mediaUrl.optional(),
    transcript: transcript.optional(),
    groups: z.array(groupSchema).max(50).optional().meta({ description: 'Stored in array order (groupOrder 1..n).' }),
  })
  .meta({ id: 'CreatePracticeSectionRequest', description: 'READING needs contentText; LISTENING needs audioUrl.' });

export const editSectionBody = z
  .strictObject({
    title: title.optional(),
    skill: skill.optional(),
    contentText: contentText.optional(),
    audioUrl: mediaUrl.optional(),
    transcript: transcript.optional(),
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

const forumSkill = z.enum(['WRITING', 'SPEAKING']);
const forumPart = z.int().min(1).max(3).meta({ description: 'Writing: 1 = Task 1, 2 = Task 2. Speaking: Part 1-3.' });
const writingCategory = z
  .enum([
    'LINE_GRAPH', 'BAR_CHART', 'PIE_CHART', 'TABLE', 'MIXED_GRAPH', 'MAP', 'PROCESS',
    'AGREE_DISAGREE', 'DISCUSSION', 'ADVANTAGES_DISADVANTAGES', 'CAUSES_PROBLEMS_SOLUTIONS', 'TWO_PART_QUESTION', 'POSITIVE_NEGATIVE_DEVELOPMENT',
  ])
  .meta({ id: 'WritingCategory', description: 'Writing only. Task 1: the 7 chart types. Task 2: the 6 essay types.' });

export const forumSectionIdParams = z.object({ sectionId: z.uuid().meta({ description: 'Forum section UUID.' }) });
export const forumQuestionIdParams = z.object({ questionId: z.uuid().meta({ description: 'Forum question UUID.' }) });

export const listForumSectionsQuery = z.strictObject({
  page: listQuery.page,
  pageSize: listQuery.pageSize,
  skill: forumSkill.optional(),
  part: z.coerce.number().int().min(1).max(3).optional(),
  category: writingCategory.optional(),
  status: listQuery.status,
  q: listQuery.q,
});

export const createForumSectionBody = z
  .strictObject({
    skill: forumSkill,
    part: forumPart,
    title,
    category: writingCategory.nullable().optional(),
    coverImageUrl: mediaUrl.optional(),
  })
  .meta({ id: 'CreateForumSectionRequest', description: 'Writing needs a category matching its task; Speaking has none.' });

export const editForumSectionBody = z
  .strictObject({
    skill: forumSkill.optional(),
    part: forumPart.optional(),
    title: title.optional(),
    category: writingCategory.nullable().optional(),
    coverImageUrl: mediaUrl.optional(),
  })
  .refine(notEmpty, 'Send at least one field')
  .meta({ id: 'UpdateForumSectionRequest', description: 'skill and part change only while DRAFT. Send at least one field.' });

const forumQuestionFields = {
  content: z.string().trim().min(1).max(5_000).meta({ description: 'Writing prompt, Speaking question, or the Part 2 topic.' }),
  imageUrl: mediaUrl.optional().meta({ description: 'Writing Task 1 chart (MD-01, IMAGE).' }),
  cueCard: z.string().trim().min(1).max(1_000).nullable().optional().meta({ description: 'Speaking Part 2 only: one point per line.' }),
  examinerAudioUrl: mediaUrl.optional().meta({ description: 'Speaking only: the examiner reading the question (MD-01, AUDIO).' }),
  timeLimitSeconds: z.int().min(10).max(600).optional().meta({ description: 'Speaking only. Default 35 (Part 1, 3) or 120 (Part 2).' }),
};

export const createForumQuestionBody = z.strictObject(forumQuestionFields).meta({ id: 'CreateForumQuestionRequest' });

export const editForumQuestionBody = z
  .strictObject({ ...forumQuestionFields, content: forumQuestionFields.content.optional() })
  .refine(notEmpty, 'Send at least one field')
  .meta({ id: 'UpdateForumQuestionRequest', description: 'Send at least one field.' });

const importSection = z
  .strictObject({
    title,
    contentText: contentText.optional(),
    audioUrl: mediaUrl.optional(),
    transcript: transcript.optional(),
    groups: z.array(groupSchema).max(50).default([]).meta({ description: 'Stored in array order (groupOrder 1..n).' }),
  })
  .meta({ id: 'ImportPracticeSectionInput', description: 'Same fields as QB-09 without skill: every section takes the skill of the test.' });

export const importTestBody = z
  .strictObject({
    title,
    skill,
    topic: topic.optional(),
    source: source.optional(),
    sections: z.array(importSection).min(1).max(4).meta({ description: 'Parts in order: section i becomes part i+1. At most 3 for READING, 4 for LISTENING.' }),
  })
  .meta({ id: 'ImportPracticeTestRequest' });

export const importTestQuery = z.strictObject({
  dryRun: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true')
    .meta({ description: 'true = only check, save nothing.' }),
});
