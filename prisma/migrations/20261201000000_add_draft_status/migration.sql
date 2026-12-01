BEGIN;

-- Lifecycle: DRAFT (never published) -> ACTIVE (published) <-> INACTIVE (maintenance).
-- PostgreSQL cannot use a newly added enum value in the same transaction, so
-- each enum is rebuilt and the column converted. Existing INACTIVE rows that are
-- not deleted were never published under the previous model, so they become DRAFT.

ALTER TABLE "practice_tests" DROP CONSTRAINT "practice_tests_deleted_inactive_check";
ALTER TABLE "practice_sections" DROP CONSTRAINT "practice_sections_deleted_inactive_check";

ALTER TABLE "practice_tests" ALTER COLUMN "status" DROP DEFAULT;
CREATE TYPE "practice_test_status_new" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');
ALTER TABLE "practice_tests" ALTER COLUMN "status" TYPE "practice_test_status_new"
USING (
    CASE WHEN "status" = 'INACTIVE' AND "deleted_at" IS NULL THEN 'DRAFT' ELSE "status"::text END
)::"practice_test_status_new";
DROP TYPE "practice_test_status";
ALTER TYPE "practice_test_status_new" RENAME TO "practice_test_status";
ALTER TABLE "practice_tests" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

ALTER TABLE "practice_sections" ALTER COLUMN "status" DROP DEFAULT;
CREATE TYPE "practice_section_status_new" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');
ALTER TABLE "practice_sections" ALTER COLUMN "status" TYPE "practice_section_status_new"
USING (
    CASE WHEN "status" = 'INACTIVE' AND "deleted_at" IS NULL THEN 'DRAFT' ELSE "status"::text END
)::"practice_section_status_new";
DROP TYPE "practice_section_status";
ALTER TYPE "practice_section_status_new" RENAME TO "practice_section_status";
ALTER TABLE "practice_sections" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

-- Only published content is soft-deleted (drafts are hard-deleted), and a
-- deleted row must never be visible to students.
ALTER TABLE "practice_tests" ADD CONSTRAINT "practice_tests_deleted_inactive_check"
    CHECK ("deleted_at" IS NULL OR "status" = 'INACTIVE');
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_deleted_inactive_check"
    CHECK ("deleted_at" IS NULL OR "status" = 'INACTIVE');

COMMIT;
