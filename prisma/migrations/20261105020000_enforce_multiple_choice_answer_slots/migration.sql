BEGIN;

CREATE FUNCTION "is_answer_slots_allowed_for_question_type"(
    input_type "question_type",
    input_slots INTEGER
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
    SELECT CASE input_type
        WHEN 'MULTIPLE_CHOICE_MULTIPLE' THEN input_slots >= 2
        WHEN 'MULTIPLE_CHOICE_SINGLE' THEN input_slots = 1
        ELSE TRUE
    END;
$$;

-- Validate a Question against the type owned by its QuestionGroup.
CREATE FUNCTION "check_question_answer_slots_match_group_type"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    parent_type "question_type";
BEGIN
    SELECT "question_type"
    INTO parent_type
    FROM "question_groups"
    WHERE "id" = NEW."group_id"
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Question group % does not exist', NEW."group_id"
            USING ERRCODE = '23503';
    END IF;

    IF NOT "is_answer_slots_allowed_for_question_type"(parent_type, NEW."answer_slots") THEN
        RAISE EXCEPTION 'Answer slots % are not valid for question type %', NEW."answer_slots", parent_type
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "questions_answer_slots_match_type_trigger"
BEFORE INSERT OR UPDATE OF "group_id", "answer_slots"
ON "questions"
FOR EACH ROW
EXECUTE FUNCTION "check_question_answer_slots_match_group_type"();

-- Protect existing Questions when an editor changes their group's type.
CREATE FUNCTION "check_group_questions_before_type_change"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."question_type" IS DISTINCT FROM OLD."question_type"
       AND EXISTS (
           SELECT 1
           FROM "questions"
           WHERE "group_id" = OLD."id"
             AND NOT "is_answer_slots_allowed_for_question_type"(
                 NEW."question_type",
                 "answer_slots"
             )
       ) THEN
        RAISE EXCEPTION 'Question group % contains answer slots that are not valid for type %', OLD."id", NEW."question_type"
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "question_groups_protect_answer_slots_trigger"
BEFORE UPDATE OF "question_type"
ON "question_groups"
FOR EACH ROW
EXECUTE FUNCTION "check_group_questions_before_type_change"();

COMMIT;
