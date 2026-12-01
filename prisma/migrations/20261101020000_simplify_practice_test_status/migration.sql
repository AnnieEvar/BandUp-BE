BEGIN;

-- Unpublished tests remain unavailable after removing the DRAFT state.
UPDATE "practice_tests"
SET "status" = 'INACTIVE', "updated_at" = CURRENT_TIMESTAMP
WHERE "status" = 'DRAFT';

ALTER TABLE "practice_tests" ALTER COLUMN "status" DROP DEFAULT;
CREATE TYPE "practice_test_status_new" AS ENUM ('ACTIVE', 'INACTIVE');
ALTER TABLE "practice_tests" ALTER COLUMN "status" TYPE "practice_test_status_new"
USING ("status"::text::"practice_test_status_new");
DROP TYPE "practice_test_status";
ALTER TYPE "practice_test_status_new" RENAME TO "practice_test_status";
ALTER TABLE "practice_tests" ALTER COLUMN "status" SET DEFAULT 'INACTIVE';

COMMIT;
