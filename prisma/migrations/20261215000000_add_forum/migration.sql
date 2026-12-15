-- CreateEnum
CREATE TYPE "forum_skill" AS ENUM ('WRITING', 'SPEAKING');

-- CreateEnum
CREATE TYPE "forum_section_status" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "writing_category" AS ENUM ('LINE_GRAPH', 'BAR_CHART', 'PIE_CHART', 'TABLE', 'MIXED_GRAPH', 'MAP', 'PROCESS', 'AGREE_DISAGREE', 'DISCUSSION', 'ADVANTAGES_DISADVANTAGES', 'CAUSES_PROBLEMS_SOLUTIONS', 'TWO_PART_QUESTION', 'POSITIVE_NEGATIVE_DEVELOPMENT');

-- CreateEnum
CREATE TYPE "submission_visibility" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateTable
CREATE TABLE "forum_sections" (
    "id" UUID NOT NULL,
    "skill" "forum_skill" NOT NULL,
    "part" SMALLINT NOT NULL,
    "category" "writing_category",
    "title" VARCHAR(200) NOT NULL,
    "cover_image_url" TEXT,
    "status" "forum_section_status" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "content_edited_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "forum_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "forum_questions" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "question_order" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "image_url" TEXT,
    "cue_card" TEXT,
    "examiner_audio_url" TEXT,
    "time_limit_seconds" SMALLINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "forum_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "visibility" "submission_visibility" NOT NULL,
    "edited_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_answers" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "text_content" TEXT,
    "word_count" INTEGER,
    "audio_key" TEXT,
    "duration_seconds" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submission_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "parent_id" UUID,
    "answer_id" UUID,
    "content" TEXT NOT NULL,
    "edited_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "votes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "submission_id" UUID,
    "comment_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "votes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "forum_sections_status_skill_part_idx" ON "forum_sections"("status", "skill", "part");

-- CreateIndex
CREATE UNIQUE INDEX "forum_questions_section_id_question_order_key" ON "forum_questions"("section_id", "question_order");

-- CreateIndex
CREATE INDEX "submissions_section_id_created_at_idx" ON "submissions"("section_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "submissions_author_id_created_at_idx" ON "submissions"("author_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "submission_answers_audio_key_key" ON "submission_answers"("audio_key");

-- CreateIndex
CREATE UNIQUE INDEX "submission_answers_submission_id_question_id_key" ON "submission_answers"("submission_id", "question_id");

-- CreateIndex
CREATE INDEX "comments_submission_id_created_at_idx" ON "comments"("submission_id", "created_at");

-- CreateIndex
CREATE INDEX "votes_submission_id_idx" ON "votes"("submission_id");

-- CreateIndex
CREATE INDEX "votes_comment_id_idx" ON "votes"("comment_id");

-- CreateIndex
CREATE UNIQUE INDEX "votes_user_id_submission_id_key" ON "votes"("user_id", "submission_id");

-- CreateIndex
CREATE UNIQUE INDEX "votes_user_id_comment_id_key" ON "votes"("user_id", "comment_id");

-- AddForeignKey
ALTER TABLE "forum_questions" ADD CONSTRAINT "forum_questions_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "forum_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "forum_sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_answers" ADD CONSTRAINT "submission_answers_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_answers" ADD CONSTRAINT "submission_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "forum_questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "comments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "submission_answers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "votes" ADD CONSTRAINT "votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "votes" ADD CONSTRAINT "votes_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "votes" ADD CONSTRAINT "votes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------------------
-- Rules Prisma cannot express in schema.prisma
-- ---------------------------------------------------------------------------

-- WRITING: Task 1 (charts) or Task 2 (essays), with a category matching the task.
-- SPEAKING: Part 1-3, no category.
ALTER TABLE "forum_sections" ADD CONSTRAINT "forum_sections_skill_part_check"
    CHECK (
        CASE "skill"
            WHEN 'WRITING' THEN "category" IS NOT NULL AND (
                ("part" = 1 AND "category" IN ('LINE_GRAPH', 'BAR_CHART', 'PIE_CHART', 'TABLE', 'MIXED_GRAPH', 'MAP', 'PROCESS'))
                OR ("part" = 2 AND "category" IN ('AGREE_DISAGREE', 'DISCUSSION', 'ADVANTAGES_DISADVANTAGES', 'CAUSES_PROBLEMS_SOLUTIONS', 'TWO_PART_QUESTION', 'POSITIVE_NEGATIVE_DEVELOPMENT'))
            )
            WHEN 'SPEAKING' THEN "part" BETWEEN 1 AND 3 AND "category" IS NULL
            ELSE FALSE
        END
    );

-- A section never goes back to DRAFT, so it has published_at exactly when it is not DRAFT.
ALTER TABLE "forum_sections" ADD CONSTRAINT "forum_sections_published_check"
    CHECK (("status" = 'DRAFT') = ("published_at" IS NULL));

ALTER TABLE "forum_sections" ADD CONSTRAINT "forum_sections_title_check"
    CHECK (BTRIM("title") <> '');

ALTER TABLE "forum_questions" ADD CONSTRAINT "forum_questions_order_check"
    CHECK ("question_order" > 0);
ALTER TABLE "forum_questions" ADD CONSTRAINT "forum_questions_content_check"
    CHECK (BTRIM("content") <> '');
ALTER TABLE "forum_questions" ADD CONSTRAINT "forum_questions_time_limit_check"
    CHECK ("time_limit_seconds" IS NULL OR "time_limit_seconds" BETWEEN 10 AND 600);

ALTER TABLE "submissions" ADD CONSTRAINT "submissions_duration_check"
    CHECK ("duration_seconds" BETWEEN 0 AND 86400);

-- Writing: text + word count. Speaking: audio key + duration, text_content holds an optional transcript.
ALTER TABLE "submission_answers" ADD CONSTRAINT "submission_answers_shape_check"
    CHECK (
        ("audio_key" IS NULL
            AND "text_content" IS NOT NULL AND "word_count" >= 0
            AND "duration_seconds" IS NULL)
        OR ("audio_key" IS NOT NULL
            AND "duration_seconds" BETWEEN 0 AND 600
            AND "word_count" IS NULL)
    );

ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_or_answer_check"
    CHECK ("parent_id" IS NULL OR "answer_id" IS NULL);

ALTER TABLE "votes" ADD CONSTRAINT "votes_target_check"
    CHECK (num_nonnulls("submission_id", "comment_id") = 1);
