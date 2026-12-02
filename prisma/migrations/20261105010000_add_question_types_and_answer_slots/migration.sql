BEGIN;

-- Supported IELTS-style question types. The application still validates the
-- JSON shape required by each type.
CREATE TYPE "question_type" AS ENUM (
    'TRUE_FALSE_NOT_GIVEN',
    'YES_NO_NOT_GIVEN',
    'MULTIPLE_CHOICE_MULTIPLE',
    'MULTIPLE_CHOICE_SINGLE',
    'MATCHING_HEADINGS',
    'MATCHING_INFORMATION',
    'MATCHING_FEATURES',
    'GAP_FILLING',
    'MAP_DIAGRAM',
    'OTHER'
);

ALTER TABLE "question_groups"
    ALTER COLUMN "question_type" TYPE "question_type"
    USING ("question_type"::"question_type");

-- A logical question normally occupies one displayed question number. A
-- multiple-answer item such as 21-22 occupies two answer slots.
ALTER TABLE "questions"
    ADD COLUMN "answer_slots" INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT "questions_answer_slots_check" CHECK ("answer_slots" > 0);

-- Keep the compatibility matrix in one reusable database function. Both lists
-- are explicit so a future skill or question type requires a deliberate update.
CREATE FUNCTION "is_question_type_allowed_for_skill"(
    input_skill "practice_skill",
    input_type "question_type"
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
    SELECT CASE input_skill
        WHEN 'READING' THEN input_type IN (
            'TRUE_FALSE_NOT_GIVEN',
            'YES_NO_NOT_GIVEN',
            'MULTIPLE_CHOICE_MULTIPLE',
            'MULTIPLE_CHOICE_SINGLE',
            'MATCHING_HEADINGS',
            'MATCHING_INFORMATION',
            'MATCHING_FEATURES',
            'GAP_FILLING',
            'MAP_DIAGRAM',
            'OTHER'
        )
        WHEN 'LISTENING' THEN input_type IN (
            'MULTIPLE_CHOICE_MULTIPLE',
            'MULTIPLE_CHOICE_SINGLE',
            'MATCHING_INFORMATION',
            'GAP_FILLING',
            'MAP_DIAGRAM',
            'OTHER'
        )
        ELSE FALSE
    END;
$$;

-- QuestionGroup does not store a duplicated skill. Read it from the owning
-- section and reject combinations outside the compatibility matrix.
CREATE FUNCTION "check_question_group_type_matches_section_skill"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    parent_skill "practice_skill";
BEGIN
    SELECT "skill"
    INTO parent_skill
    FROM "practice_sections"
    WHERE "id" = NEW."section_id"
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Practice section % does not exist', NEW."section_id"
            USING ERRCODE = '23503';
    END IF;

    IF NOT "is_question_type_allowed_for_skill"(parent_skill, NEW."question_type") THEN
        RAISE EXCEPTION 'Question type % is not supported for section skill %', NEW."question_type", parent_skill
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "question_groups_type_match_skill_trigger"
BEFORE INSERT OR UPDATE OF "section_id", "question_type"
ON "question_groups"
FOR EACH ROW
EXECUTE FUNCTION "check_question_group_type_matches_section_skill"();

-- An independent section may change skill only when every existing group is
-- also valid for the new skill. Attached sections remain subject to the
-- existing test/section skill trigger as well.
CREATE FUNCTION "check_section_groups_before_skill_change"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."skill" IS DISTINCT FROM OLD."skill"
       AND EXISTS (
           SELECT 1
           FROM "question_groups"
           WHERE "section_id" = OLD."id"
             AND NOT "is_question_type_allowed_for_skill"(
                 NEW."skill",
                 "question_type"
             )
       ) THEN
        RAISE EXCEPTION 'Section % contains question types that are not supported for skill %', OLD."id", NEW."skill"
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "practice_sections_protect_question_types_trigger"
BEFORE UPDATE OF "skill"
ON "practice_sections"
FOR EACH ROW
EXECUTE FUNCTION "check_section_groups_before_skill_change"();

COMMIT;
