import { prisma } from '../../../prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { GroupInput } from '../domain/question-types.js';

type QuestionInput = GroupInput['questions'][number];

function json(value: unknown) {
  return (value ?? Prisma.DbNull) as Prisma.InputJsonValue;
}

function questionData(question: QuestionInput) {
  return {
    content: question.content,
    questionData: question.questionData as Prisma.InputJsonValue,
    answerData: question.answerData as Prisma.InputJsonValue,
    explanation: question.explanation ?? null,
  };
}

export function groupData(group: GroupInput, groupOrder: number) {
  return {
    groupOrder,
    questionType: group.questionType,
    instruction: group.instruction,
    content: json(group.content),
    imageUrl: group.imageUrl ?? null,
    sharedOptions: json(group.sharedOptions),
    questions: {
      create: group.questions.map((question, index) => ({ questionOrder: index + 1, ...questionData(question) })),
    },
  };
}

export function groupOrderUpdates(groupIds: string[]) {
  return [
    ...groupIds.map((id, index) => prisma.questionGroup.update({ where: { id }, data: { groupOrder: 1000 + index } })),
    ...groupIds.map((id, index) => prisma.questionGroup.update({ where: { id }, data: { groupOrder: index + 1 } })),
  ];
}

function questionOrderUpdates(questionIds: string[]) {
  return [
    ...questionIds.map((id, index) => prisma.question.update({ where: { id }, data: { questionOrder: 1000 + index } })),
    ...questionIds.map((id, index) => prisma.question.update({ where: { id }, data: { questionOrder: index + 1 } })),
  ];
}

export async function findGroupById(id: string) {
  return prisma.questionGroup.findUnique({
    where: { id },
    select: {
      id: true,
      sectionId: true,
      questionType: true,
      instruction: true,
      content: true,
      imageUrl: true,
      sharedOptions: true,
      section: {
        select: { status: true, deletedAt: true, practiceTest: { select: { status: true } } },
      },
      questions: {
        orderBy: { questionOrder: 'asc' },
        select: { id: true, content: true, questionData: true, answerData: true, explanation: true },
      },
    },
  });
}

export async function findQuestionById(id: string) {
  return prisma.question.findUnique({ where: { id }, select: { id: true, groupId: true } });
}

export async function insertGroup(sectionId: string, group: GroupInput, groupOrder: number) {
  return prisma.questionGroup.create({ data: { sectionId, ...groupData(group, groupOrder) } });
}

export async function updateGroup(id: string, group: GroupInput) {
  return prisma.questionGroup.update({
    where: { id },
    data: {
      questionType: group.questionType,
      instruction: group.instruction,
      content: json(group.content),
      imageUrl: group.imageUrl ?? null,
      sharedOptions: json(group.sharedOptions),
    },
  });
}

export async function deleteGroup(id: string, remainingGroupIds: string[]) {
  return prisma.$transaction([
    prisma.question.deleteMany({ where: { groupId: id } }),
    prisma.questionGroup.delete({ where: { id } }),
    ...groupOrderUpdates(remainingGroupIds),
  ]);
}

export async function saveQuestionOrder(questionIds: string[]) {
  return prisma.$transaction(questionOrderUpdates(questionIds));
}

export async function insertQuestion(groupId: string, question: QuestionInput, questionOrder: number) {
  return prisma.question.create({ data: { groupId, questionOrder, ...questionData(question) } });
}

export async function updateQuestion(id: string, question: QuestionInput) {
  return prisma.question.update({ where: { id }, data: questionData(question) });
}

export async function deleteQuestion(id: string, remainingQuestionIds: string[]) {
  return prisma.$transaction([
    prisma.question.delete({ where: { id } }),
    ...questionOrderUpdates(remainingQuestionIds),
  ]);
}
