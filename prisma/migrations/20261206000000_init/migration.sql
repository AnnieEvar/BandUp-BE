-- Squashed on 2026-12-06 from the 17 earlier migrations (see git history).
BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('ADMIN', 'TEACHER', 'STUDENT');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "practice_skill" AS ENUM ('READING', 'LISTENING');

-- CreateEnum
CREATE TYPE "practice_test_status" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "practice_section_status" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "question_type" AS ENUM ('TRUE_FALSE_NOT_GIVEN', 'YES_NO_NOT_GIVEN', 'MULTIPLE_CHOICE_MULTIPLE', 'MULTIPLE_CHOICE_SINGLE', 'MATCHING_HEADINGS', 'MATCHING_INFORMATION', 'MATCHING_FEATURES', 'GAP_FILLING', 'MAP_DIAGRAM', 'OTHER');

-- CreateEnum
CREATE TYPE "practice_attempt_status" AS ENUM ('IN_PROGRESS', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "annotation_type" AS ENUM ('HIGHLIGHT', 'NOTE');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "display_name" VARCHAR(100),
    "avatar_url" TEXT,
    "role" "user_role" NOT NULL DEFAULT 'STUDENT',
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_tests" (
    "id" UUID NOT NULL,
    "skill" "practice_skill" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "topic" VARCHAR(100),
    "status" "practice_test_status" NOT NULL DEFAULT 'DRAFT',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "practice_tests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_sections" (
    "id" UUID NOT NULL,
    "practice_test_id" UUID,
    "section_order" INTEGER,
    "skill" "practice_skill" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content_text" TEXT,
    "audio_url" TEXT,
    "status" "practice_section_status" NOT NULL DEFAULT 'DRAFT',
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "practice_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_groups" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "group_order" INTEGER NOT NULL,
    "question_type" "question_type" NOT NULL,
    "instruction" TEXT NOT NULL,
    "content" JSONB,
    "image_url" TEXT,
    "shared_options" JSONB,

    CONSTRAINT "question_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "question_order" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "question_data" JSONB NOT NULL,
    "answer_data" JSONB NOT NULL,
    "explanation" TEXT,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "practice_test_id" UUID,
    "section_id" UUID,
    "status" "practice_attempt_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "time_limit_minutes" INTEGER,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(3),
    "score" INTEGER,
    "max_score" INTEGER,
    "band" DECIMAL(2,1),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "practice_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_answers" (
    "id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "answer_data" JSONB NOT NULL,
    "score" INTEGER NOT NULL,

    CONSTRAINT "practice_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_annotations" (
    "id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "annotation_type" "annotation_type" NOT NULL,
    "selected_text" TEXT NOT NULL,
    "content" TEXT,
    "anchor" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practice_annotations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "practice_sections_practice_test_id_section_order_key" ON "practice_sections"("practice_test_id", "section_order");

-- CreateIndex
CREATE UNIQUE INDEX "question_groups_section_id_group_order_key" ON "question_groups"("section_id", "group_order");

-- CreateIndex
CREATE UNIQUE INDEX "questions_group_id_question_order_key" ON "questions"("group_id", "question_order");

-- CreateIndex
CREATE INDEX "practice_attempts_user_id_submitted_at_idx" ON "practice_attempts"("user_id", "submitted_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "practice_answers_attempt_id_question_id_key" ON "practice_answers"("attempt_id", "question_id");

-- CreateIndex
CREATE INDEX "practice_annotations_attempt_id_idx" ON "practice_annotations"("attempt_id");

-- AddForeignKey
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_practice_test_id_fkey" FOREIGN KEY ("practice_test_id") REFERENCES "practice_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_groups" ADD CONSTRAINT "question_groups_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "practice_sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "question_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_practice_test_id_fkey" FOREIGN KEY ("practice_test_id") REFERENCES "practice_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "practice_sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_answers" ADD CONSTRAINT "practice_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "practice_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_answers" ADD CONSTRAINT "practice_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_annotations" ADD CONSTRAINT "practice_annotations_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "practice_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_annotations" ADD CONSTRAINT "practice_annotations_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "practice_sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Rules Prisma cannot express in schema.prisma
-- ---------------------------------------------------------------------------

-- Question bank: positions start at 1.
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_order_check"
    CHECK ("section_order" > 0);
ALTER TABLE "question_groups" ADD CONSTRAINT "question_groups_order_check"
    CHECK ("group_order" > 0);
ALTER TABLE "questions" ADD CONSTRAINT "questions_order_check"
    CHECK ("question_order" > 0);

-- A section is either standalone (both null) or placed in a test (both set).
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_placement_check"
    CHECK (("practice_test_id" IS NULL) = ("section_order" IS NULL));

-- READING needs a passage, LISTENING needs audio.
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_content_by_skill_check"
    CHECK (
        CASE "skill"
            WHEN 'READING' THEN NULLIF(BTRIM("content_text"), '') IS NOT NULL
            WHEN 'LISTENING' THEN NULLIF(BTRIM("audio_url"), '') IS NOT NULL
            ELSE FALSE
        END
    );

-- Only published content is soft-deleted, and a deleted row is never visible to students.
ALTER TABLE "practice_tests" ADD CONSTRAINT "practice_tests_deleted_inactive_check"
    CHECK ("deleted_at" IS NULL OR "status" = 'INACTIVE');
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_deleted_inactive_check"
    CHECK ("deleted_at" IS NULL OR "status" = 'INACTIVE');

-- A section placed in a test must have the test's skill.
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
BEFORE INSERT OR UPDATE OF "practice_test_id", "skill" ON "practice_sections"
FOR EACH ROW EXECUTE FUNCTION "check_practice_section_skill_matches_test"();

-- A test's skill cannot change while sections are attached.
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
BEFORE UPDATE OF "skill" ON "practice_tests"
FOR EACH ROW EXECUTE FUNCTION "prevent_practice_test_skill_change_with_sections"();

-- Practice: exactly one target, a full test or a single section.
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_one_target_check"
    CHECK (("practice_test_id" IS NULL) <> ("section_id" IS NULL));

-- A time limit only exists for full tests and is a multiple of 5 minutes.
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_time_limit_check"
    CHECK ("time_limit_minutes" IS NULL
        OR ("practice_test_id" IS NOT NULL AND "time_limit_minutes" > 0 AND "time_limit_minutes" % 5 = 0));

-- A submitted attempt has its result; an attempt in progress has none.
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_result_check"
    CHECK (("status" = 'SUBMITTED') = ("submitted_at" IS NOT NULL AND "score" IS NOT NULL AND "max_score" IS NOT NULL));

ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_score_check"
    CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= "max_score"));

ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_band_check"
    CHECK ("band" IS NULL OR ("band" >= 0 AND "band" <= 9));

-- One attempt in progress per user and target.
CREATE UNIQUE INDEX "practice_attempts_one_in_progress_test_key"
    ON "practice_attempts"("user_id", "practice_test_id")
    WHERE "status" = 'IN_PROGRESS' AND "practice_test_id" IS NOT NULL;
CREATE UNIQUE INDEX "practice_attempts_one_in_progress_section_key"
    ON "practice_attempts"("user_id", "section_id")
    WHERE "status" = 'IN_PROGRESS' AND "section_id" IS NOT NULL;

ALTER TABLE "practice_answers" ADD CONSTRAINT "practice_answers_score_check"
    CHECK ("score" >= 0);

-- A note has content; a highlight does not.
ALTER TABLE "practice_annotations" ADD CONSTRAINT "practice_annotations_content_check"
    CHECK (("annotation_type" = 'NOTE') = ("content" IS NOT NULL));

COMMIT;
