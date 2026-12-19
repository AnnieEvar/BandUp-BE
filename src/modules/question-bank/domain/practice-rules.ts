import { AppError } from '../../../shared/errors/app-error.js';

type Status = 'DRAFT' | 'ACTIVE' | 'INACTIVE';
type Skill = 'READING' | 'LISTENING';

export type EditMode = 'FULL' | 'CONTENT_ONLY' | 'NONE';

type QuestionForCount = { questionData: unknown; answerData: unknown };
type GroupForCount = { questionType: string; content?: unknown; questions: QuestionForCount[] };

// {{n}} in the group content marks where question n of the group (1-based, questionOrder) is answered.
const blankMarker = /\{\{\s*(\d+)\s*\}\}/g;

function collectStrings(value: unknown, found: string[]) {
  if (typeof value === 'string') found.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, found));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => collectStrings(item, found));
  return found;
}

export function findBlankMarkers(content: unknown) {
  return collectStrings(content, []).flatMap((text) => [...text.matchAll(blankMarker)].map((match) => Number(match[1])));
}

export const sectionsPerTest: Record<Skill, number> = { READING: 3, LISTENING: 4 };
export const questionsPerTest = 40;

export function getEditMode(status: Status, testStatus?: Status): EditMode {
  if (status === 'ACTIVE' || testStatus === 'ACTIVE') return 'NONE';
  if (status === 'DRAFT' && (testStatus === undefined || testStatus === 'DRAFT')) return 'FULL';
  return 'CONTENT_ONLY';
}

export function checkCanEdit(mode: EditMode, change: 'content' | 'structure') {
  if (mode === 'NONE') {
    throw new AppError(409, 'CONTENT_ACTIVE', 'Content is published; set it INACTIVE before editing');
  }
  if (mode === 'CONTENT_ONLY' && change === 'structure') {
    throw new AppError(409, 'STRUCTURE_LOCKED', 'Content was published before; only text, answers and explanations can change');
  }
}

export function checkNotDeleted(item: { deletedAt: Date | null }) {
  if (item.deletedAt) {
    throw new AppError(409, 'RESOURCE_DELETED', 'This item has been deleted; restore it first');
  }
}

export function checkStatusChange(from: Status, to: Status) {
  const allowed = (from === 'DRAFT' && to === 'ACTIVE')
    || (from === 'ACTIVE' && to === 'INACTIVE')
    || (from === 'INACTIVE' && to === 'ACTIVE');

  if (!allowed) {
    throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Status cannot change from ${from} to ${to}`);
  }
}

export function checkSameIds(currentIds: string[], newIds: string[]) {
  const same = currentIds.length === newIds.length
    && new Set(newIds).size === newIds.length
    && newIds.every((id) => currentIds.includes(id));

  if (!same) {
    throw new AppError(422, 'ORDER_SET_MISMATCH', 'The list must contain every current item exactly once');
  }
}

export function countQuestion(questionType: string, question: QuestionForCount) {
  const data = question.questionData as { selectCount?: number };
  const answer = question.answerData as { mode?: string; keys?: string[] };

  if (questionType === 'MULTIPLE_CHOICE_MULTIPLE') return data.selectCount ?? 1;
  if (questionType === 'OTHER' && answer.mode === 'MULTI_KEY') return answer.keys?.length ?? 1;
  return 1;
}

export function countQuestions(groups: GroupForCount[]) {
  let total = 0;
  for (const group of groups) {
    for (const question of group.questions) {
      total += countQuestion(group.questionType, question);
    }
  }
  return total;
}

export function findSectionProblems(groups: GroupForCount[], path = '') {
  const problems = [];

  if (groups.length === 0) {
    problems.push({ code: 'SECTION_HAS_NO_GROUPS', path: `${path}groups`, message: 'Section has no question groups' });
  }
  groups.forEach((group, index) => {
    if (group.questions.length === 0) {
      problems.push({ code: 'GROUP_HAS_NO_QUESTIONS', path: `${path}groups.${index}`, message: `Group ${index + 1} has no questions` });
    }

    const markers = findBlankMarkers(group.content);
    const wrong = markers.filter((n, position) => n < 1 || n > group.questions.length || markers.indexOf(n) !== position);
    if (wrong.length > 0) {
      problems.push({
        code: 'BLANK_MARKER_INVALID',
        path: `${path}groups.${index}.content`,
        message: `Group ${index + 1}: {{${wrong[0]}}} does not match a question of the group, or appears twice`,
      });
    }
  });

  return problems;
}

export function findTestProblems(skill: Skill, sections: { groups: GroupForCount[] }[]) {
  const problems = [];

  if (sections.length !== sectionsPerTest[skill]) {
    problems.push({
      code: 'SECTION_COUNT_INVALID',
      path: 'sections',
      message: `A ${skill} test needs exactly ${sectionsPerTest[skill]} sections, found ${sections.length}`,
    });
  }

  sections.forEach((section, index) => {
    problems.push(...findSectionProblems(section.groups, `sections.${index}.`));
  });

  const total = sections.reduce((sum, section) => sum + countQuestions(section.groups), 0);
  if (total !== questionsPerTest) {
    problems.push({
      code: 'QUESTION_COUNT_INVALID',
      path: 'sections',
      message: `A test needs exactly ${questionsPerTest} questions, found ${total}`,
    });
  }

  return problems;
}

export function toPublishCheck(problems: { code: string; path: string; message: string }[]) {
  return { ready: problems.length === 0, issues: problems };
}

export function checkSkillContent(
  skill: Skill,
  contentText: string | null | undefined,
  audioUrl: string | null | undefined,
  transcript: string | null | undefined,
  path = '',
) {
  if (skill === 'READING' && !contentText) {
    throw new AppError(422, 'BUSINESS_RULE_VIOLATION', 'A READING section needs a passage', [
      { path: `${path}contentText`, message: 'Required for READING' },
    ]);
  }
  if (skill === 'LISTENING' && !audioUrl) {
    throw new AppError(422, 'BUSINESS_RULE_VIOLATION', 'A LISTENING section needs audio', [
      { path: `${path}audioUrl`, message: 'Required for LISTENING' },
    ]);
  }
  if (skill === 'READING' && transcript) {
    throw new AppError(422, 'BUSINESS_RULE_VIOLATION', 'Only a LISTENING section has a transcript', [
      { path: `${path}transcript`, message: 'Not allowed for READING' },
    ]);
  }
}
