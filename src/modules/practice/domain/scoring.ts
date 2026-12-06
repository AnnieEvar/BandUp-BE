import type { StudentAnswer } from './answer-types.js';

type Skill = 'READING' | 'LISTENING';
type AnswerKey = { value?: string; key?: string; keys?: string[]; accepted?: string[] };

export const timeLimits: Record<Skill, { min: number; max: number; step: number; default: number }> = {
  READING: { min: 50, max: 70, step: 5, default: 60 },
  LISTENING: { min: 30, max: 50, step: 5, default: 40 },
};

// [lowest number of correct answers, band], from the highest band down.
const bandTables: Record<Skill, [number, number][]> = {
  LISTENING: [
    [39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5],
    [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1], [0, 0],
  ],
  READING: [
    [39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5],
    [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1], [0, 0],
  ],
};

export function toBand(skill: Skill, score: number) {
  const row = bandTables[skill].find(([lowest]) => score >= lowest);
  return row ? row[1] : 0;
}

function normalize(text: string) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function gradeAnswer(answerData: unknown, answer: StudentAnswer) {
  const correct = answerData as AnswerKey;

  if ('value' in answer) return answer.value === correct.value ? 1 : 0;
  if ('key' in answer) return answer.key === correct.key ? 1 : 0;
  if ('keys' in answer) return answer.keys.filter((key) => correct.keys?.includes(key)).length;
  return correct.accepted?.some((accepted) => normalize(accepted) === normalize(answer.text)) ? 1 : 0;
}
