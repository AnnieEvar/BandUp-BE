-- CreateTable
CREATE TABLE "gradings" (
    "id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "skill" "forum_skill" NOT NULL,
    "task_response" SMALLINT,
    "coherence_cohesion" SMALLINT,
    "fluency_coherence" SMALLINT,
    "pronunciation" SMALLINT,
    "lexical_resource" SMALLINT NOT NULL,
    "grammatical_range" SMALLINT NOT NULL,
    "overall_band" DECIMAL(2,1) NOT NULL,
    "feedback" TEXT NOT NULL,
    "edited_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gradings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "gradings_submission_id_key" ON "gradings"("submission_id");
CREATE INDEX "gradings_teacher_id_created_at_idx" ON "gradings"("teacher_id", "created_at" DESC);

ALTER TABLE "gradings" ADD CONSTRAINT "gradings_submission_id_fkey"
    FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gradings" ADD CONSTRAINT "gradings_teacher_id_fkey"
    FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Writing and Speaking use different criteria.
ALTER TABLE "gradings" ADD CONSTRAINT "gradings_criteria_check"
    CHECK (
        ("skill" = 'WRITING'
            AND "task_response" IS NOT NULL AND "coherence_cohesion" IS NOT NULL
            AND "fluency_coherence" IS NULL AND "pronunciation" IS NULL)
        OR ("skill" = 'SPEAKING'
            AND "fluency_coherence" IS NOT NULL AND "pronunciation" IS NOT NULL
            AND "task_response" IS NULL AND "coherence_cohesion" IS NULL)
    );

ALTER TABLE "gradings" ADD CONSTRAINT "gradings_band_check"
    CHECK (
        COALESCE("task_response", 0) BETWEEN 0 AND 9
        AND COALESCE("coherence_cohesion", 0) BETWEEN 0 AND 9
        AND COALESCE("fluency_coherence", 0) BETWEEN 0 AND 9
        AND COALESCE("pronunciation", 0) BETWEEN 0 AND 9
        AND "lexical_resource" BETWEEN 0 AND 9
        AND "grammatical_range" BETWEEN 0 AND 9
        AND "overall_band" BETWEEN 0 AND 9
        AND "overall_band" * 2 = trunc("overall_band" * 2)
    );

ALTER TABLE "gradings" ADD CONSTRAINT "gradings_feedback_check"
    CHECK (char_length("feedback") BETWEEN 1 AND 6000);
