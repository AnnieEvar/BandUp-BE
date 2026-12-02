BEGIN;

-- Soft delete keeps tests and sections restorable. A deleted row must never be
-- visible to students, so the database rejects a deleted row that is ACTIVE.
ALTER TABLE "practice_tests"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(3),
    ADD CONSTRAINT "practice_tests_deleted_inactive_check"
        CHECK ("deleted_at" IS NULL OR "status" = 'INACTIVE');

ALTER TABLE "practice_sections"
    ADD COLUMN "deleted_at" TIMESTAMPTZ(3),
    ADD CONSTRAINT "practice_sections_deleted_inactive_check"
        CHECK ("deleted_at" IS NULL OR "status" = 'INACTIVE');

COMMIT;
