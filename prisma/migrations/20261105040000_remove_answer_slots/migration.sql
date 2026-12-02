BEGIN;

DROP TRIGGER IF EXISTS "question_groups_protect_answer_slots_trigger"
ON "question_groups";

DROP TRIGGER IF EXISTS "questions_answer_slots_match_type_trigger"
ON "questions";

DROP FUNCTION IF EXISTS "check_group_questions_before_type_change"();
DROP FUNCTION IF EXISTS "check_question_answer_slots_match_group_type"();
DROP FUNCTION IF EXISTS "is_answer_slots_allowed_for_question_type"(
    "question_type",
    INTEGER
);

ALTER TABLE "questions"
    DROP CONSTRAINT IF EXISTS "questions_answer_slots_check",
    DROP COLUMN IF EXISTS "answer_slots";

COMMIT;
