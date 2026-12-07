import { countQuestion } from '../../question-bank/domain/practice-rules.js';
import { findSubmittedAttempts, saveRegrade, type RegradeResult } from '../data-access/attempt.repository.js';
import { findSectionContent, findTestContent } from '../data-access/catalog.repository.js';
import type { StudentAnswer } from './answer-types.js';
import { gradeAnswer, toBand } from './scoring.js';

type Skill = 'READING' | 'LISTENING';
type RegradeSection = {
  id: string;
  groups: { questionType: string; questions: { id: string; questionData: unknown; answerData: unknown }[] }[];
};

// Grades every submitted attempt again with the current answer keys.
// Publishing a test also regrades section attempts of its sections.
async function regrade(skill: Skill, sections: RegradeSection[], practiceTestId: string | null) {
  const keys = new Map<string, unknown>();
  const unitsBySection = new Map<string, number>();

  for (const section of sections) {
    let units = 0;
    for (const group of section.groups) {
      for (const question of group.questions) {
        units += countQuestion(group.questionType, question);
        keys.set(question.id, question.answerData);
      }
    }
    unitsBySection.set(section.id, units);
  }
  const testUnits = [...unitsBySection.values()].reduce((sum, units) => sum + units, 0);

  const attempts = await findSubmittedAttempts(practiceTestId, [...unitsBySection.keys()]);
  const results: RegradeResult[] = [];

  for (const attempt of attempts) {
    const answers = attempt.answers.map((answer) => ({
      id: answer.id,
      oldScore: answer.score,
      score: gradeAnswer(keys.get(answer.questionId) ?? {}, answer.answerData as StudentAnswer),
    }));
    const score = answers.reduce((sum, answer) => sum + answer.score, 0);
    const maxScore = attempt.sectionId ? unitsBySection.get(attempt.sectionId)! : testUnits;
    const band = attempt.practiceTestId ? toBand(skill, score) : null;

    const changed = answers.filter((answer) => answer.score !== answer.oldScore);
    if (changed.length === 0 && score === attempt.score && maxScore === attempt.maxScore) continue;

    results.push({ attemptId: attempt.id, score, maxScore, band, answers: changed });
  }

  await saveRegrade(results);
}

export async function regradeTest(practiceTestId: string) {
  const test = await findTestContent(practiceTestId);
  if (test) await regrade(test.skill, test.sections, practiceTestId);
}

export async function regradeSection(sectionId: string) {
  const section = await findSectionContent(sectionId);
  if (section) await regrade(section.skill, [section], null);
}
