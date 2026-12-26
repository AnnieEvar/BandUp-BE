-- CreateEnum
CREATE TYPE "teacher_application_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "teacher_verified_at" TIMESTAMPTZ(3);

ALTER TABLE "users" ADD CONSTRAINT "users_teacher_verified_check"
    CHECK ("teacher_verified_at" IS NULL OR "role" = 'TEACHER');

-- CreateTable
CREATE TABLE "teacher_applications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "teacher_application_status" NOT NULL DEFAULT 'PENDING',
    "certificate_name" VARCHAR(120) NOT NULL,
    "introduction" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "decision_reason" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_applications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "teacher_applications_status_created_at_idx" ON "teacher_applications"("status", "created_at");
CREATE INDEX "teacher_applications_user_id_created_at_idx" ON "teacher_applications"("user_id", "created_at");

-- One application waiting for review per user.
CREATE UNIQUE INDEX "teacher_applications_one_pending_key"
    ON "teacher_applications"("user_id")
    WHERE "status" = 'PENDING';

ALTER TABLE "teacher_applications" ADD CONSTRAINT "teacher_applications_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "teacher_applications" ADD CONSTRAINT "teacher_applications_text_check"
    CHECK (char_length("certificate_name") BETWEEN 1 AND 120
       AND char_length("introduction") BETWEEN 1 AND 2000
       AND ("decision_reason" IS NULL OR char_length("decision_reason") BETWEEN 1 AND 1000));

ALTER TABLE "teacher_applications" ADD CONSTRAINT "teacher_applications_decision_check"
    CHECK ((("status" = 'PENDING') = ("decided_at" IS NULL))
       AND (("status" = 'REJECTED') = ("decision_reason" IS NOT NULL)));

ALTER TABLE "teacher_applications" ADD CONSTRAINT "teacher_applications_evidence_check"
    CHECK (jsonb_typeof("evidence") = 'array' AND jsonb_array_length("evidence") BETWEEN 1 AND 3);
