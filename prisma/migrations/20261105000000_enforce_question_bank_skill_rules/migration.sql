BEGIN;

-- Reading sections require a non-blank passage. Listening sections require a
-- non-blank audio URL. Additional skills must explicitly extend this rule.
ALTER TABLE "practice_sections"
    ADD CONSTRAINT "practice_sections_content_by_skill_check"
    CHECK (
        CASE "skill"
            WHEN 'READING' THEN NULLIF(BTRIM("content_text"), '') IS NOT NULL
            WHEN 'LISTENING' THEN NULLIF(BTRIM("audio_url"), '') IS NOT NULL
            ELSE FALSE
        END
    );

-- A section can be independent. Once it is attached to a test, its skill must
-- match the test skill. Locking the parent row also serializes attachment with
-- a concurrent attempt to change that test.
CREATE FUNCTION "check_practice_section_skill_matches_test"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    parent_skill "practice_skill";
BEGIN
    IF NEW."practice_test_id" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT "skill"
    INTO parent_skill
    FROM "practice_tests"
    WHERE "id" = NEW."practice_test_id"
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Practice test % does not exist', NEW."practice_test_id"
            USING ERRCODE = '23503';
    END IF;

    IF parent_skill <> NEW."skill" THEN
        RAISE EXCEPTION 'Section skill % must match practice test skill %', NEW."skill", parent_skill
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "practice_sections_skill_match_test_trigger"
BEFORE INSERT OR UPDATE OF "practice_test_id", "skill"
ON "practice_sections"
FOR EACH ROW
EXECUTE FUNCTION "check_practice_section_skill_matches_test"();

-- Changing a test skill while it owns sections would immediately make those
-- sections inconsistent. Detach the sections first when such a change is intentional.
CREATE FUNCTION "prevent_practice_test_skill_change_with_sections"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."skill" IS DISTINCT FROM OLD."skill"
       AND EXISTS (
           SELECT 1
           FROM "practice_sections"
           WHERE "practice_test_id" = OLD."id"
       ) THEN
        RAISE EXCEPTION 'Cannot change skill of practice test % while sections are attached', OLD."id"
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "practice_tests_protect_skill_change_trigger"
BEFORE UPDATE OF "skill"
ON "practice_tests"
FOR EACH ROW
EXECUTE FUNCTION "prevent_practice_test_skill_change_with_sections"();

COMMIT;
