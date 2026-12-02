BEGIN;

-- Question types are shared by all practice skills. Skill-specific behavior is
-- handled by the application and the JSON payload instead of a database matrix.
DROP TRIGGER IF EXISTS "question_groups_type_match_skill_trigger"
ON "question_groups";

DROP TRIGGER IF EXISTS "practice_sections_protect_question_types_trigger"
ON "practice_sections";

DROP FUNCTION IF EXISTS "check_question_group_type_matches_section_skill"();
DROP FUNCTION IF EXISTS "check_section_groups_before_skill_change"();
DROP FUNCTION IF EXISTS "is_question_type_allowed_for_skill"(
    "practice_skill",
    "question_type"
);

COMMIT;
