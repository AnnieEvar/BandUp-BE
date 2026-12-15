import { AppError } from '../../../shared/errors/app-error.js';

type Skill = 'WRITING' | 'SPEAKING';
type Status = 'DRAFT' | 'ACTIVE' | 'INACTIVE';
type Section = { skill: Skill; part: number };
type QuestionFields = {
  imageUrl?: string | null;
  cueCard?: string | null;
  examinerAudioUrl?: string | null;
  timeLimitSeconds?: number | null;
};

export const writingCategories: Record<number, string[]> = {
  1: ['LINE_GRAPH', 'BAR_CHART', 'PIE_CHART', 'TABLE', 'MIXED_GRAPH', 'MAP', 'PROCESS'],
  2: ['AGREE_DISAGREE', 'DISCUSSION', 'ADVANTAGES_DISADVANTAGES', 'CAUSES_PROBLEMS_SOLUTIONS', 'TWO_PART_QUESTION', 'POSITIVE_NEGATIVE_DEVELOPMENT'],
};

export const speakingTimeLimits: Record<number, number> = { 1: 35, 2: 120, 3: 35 };

export function hasSingleQuestion(section: Section) {
  return section.skill === 'WRITING' || section.part === 2;
}

export function checkSectionShape(section: Section & { category?: string | null }) {
  const problems = [];

  if (section.skill === 'WRITING') {
    if (section.part !== 1 && section.part !== 2) {
      problems.push({ path: 'part', message: 'Writing has Task 1 and Task 2 only' });
    } else if (!section.category || !writingCategories[section.part].includes(section.category)) {
      problems.push({ path: 'category', message: `Task ${section.part} needs one of: ${writingCategories[section.part].join(', ')}` });
    }
  } else if (section.category) {
    problems.push({ path: 'category', message: 'Speaking sections have no category' });
  }

  if (problems.length > 0) throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', problems);
}

export function checkQuestionFields(section: Section, question: QuestionFields) {
  const problems = [];

  if (section.skill === 'WRITING') {
    if (question.examinerAudioUrl) problems.push({ path: 'examinerAudioUrl', message: 'Writing questions have no audio' });
    if (question.cueCard) problems.push({ path: 'cueCard', message: 'Writing questions have no cue card' });
    if (question.timeLimitSeconds != null) problems.push({ path: 'timeLimitSeconds', message: 'Writing questions have no time limit' });
    if (section.part === 2 && question.imageUrl) problems.push({ path: 'imageUrl', message: 'Task 2 has no image' });
  } else {
    if (question.imageUrl) problems.push({ path: 'imageUrl', message: 'Speaking questions have no image' });
    if (section.part !== 2 && question.cueCard) problems.push({ path: 'cueCard', message: 'Only Part 2 has a cue card' });
  }

  if (problems.length > 0) throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', problems);
}

export function findForumPublishProblems(section: Section & { questions: QuestionFields[] }) {
  const problems = [];
  const { questions } = section;

  if (questions.length === 0) {
    problems.push({ code: 'NO_QUESTIONS', path: 'questions', message: 'The section has no questions' });
  } else if (hasSingleQuestion(section) && questions.length !== 1) {
    problems.push({ code: 'QUESTION_COUNT_INVALID', path: 'questions', message: 'This section needs exactly one question' });
  }

  questions.forEach((question, index) => {
    const path = `questions.${index}`;
    if (section.skill === 'WRITING' && section.part === 1 && !question.imageUrl) {
      problems.push({ code: 'IMAGE_MISSING', path, message: 'Task 1 needs a chart image' });
    }
    if (section.skill === 'SPEAKING' && !question.examinerAudioUrl) {
      problems.push({ code: 'AUDIO_MISSING', path, message: `Question ${index + 1} has no examiner audio` });
    }
    if (section.skill === 'SPEAKING' && section.part === 2 && !question.cueCard) {
      problems.push({ code: 'CUE_CARD_MISSING', path, message: 'Part 2 needs a cue card' });
    }
  });

  return problems;
}

export function checkStructureEditable(status: Status) {
  if (status !== 'DRAFT') {
    throw new AppError(409, 'SECTION_NOT_DRAFT', 'The section was published; only its content can change');
  }
}
