-- Rename the existing column without changing account IDs or deleting data.
ALTER TABLE "users" RENAME COLUMN "user_id" TO "id";
