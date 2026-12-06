BEGIN;

-- CreateEnum
CREATE TYPE "practice_attempt_status" AS ENUM ('IN_PROGRESS', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "annotation_type" AS ENUM ('HIGHLIGHT', 'NOTE');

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
CREATE INDEX "practice_attempts_user_id_submitted_at_idx" ON "practice_attempts"("user_id", "submitted_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "practice_answers_attempt_id_question_id_key" ON "practice_answers"("attempt_id", "question_id");

-- CreateIndex
CREATE INDEX "practice_annotations_attempt_id_idx" ON "practice_annotations"("attempt_id");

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

-- Exactly one target: a full test or a single section.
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
