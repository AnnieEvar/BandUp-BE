BEGIN;

-- Existing pending accounts can sign in under the new registration flow.
UPDATE "users"
SET "status" = 'ACTIVE', "updated_at" = CURRENT_TIMESTAMP
WHERE "status" = 'PENDING_VERIFICATION';

CREATE TYPE "user_status_new" AS ENUM ('ACTIVE', 'DEACTIVATED');
ALTER TABLE "users" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "status" TYPE "user_status_new"
USING ("status"::text::"user_status_new");
ALTER TYPE "user_status" RENAME TO "user_status_old";
ALTER TYPE "user_status_new" RENAME TO "user_status";
DROP TYPE "user_status_old";
ALTER TABLE "users" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';

ALTER TABLE "users" DROP COLUMN "email_verified_at";

COMMIT;
