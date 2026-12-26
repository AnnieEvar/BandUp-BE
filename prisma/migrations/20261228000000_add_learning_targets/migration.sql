-- CreateTable
CREATE TABLE "learning_targets" (
    "user_id" UUID NOT NULL,
    "overall_band" DECIMAL(2,1),
    "listening_band" DECIMAL(2,1),
    "reading_band" DECIMAL(2,1),
    "writing_band" DECIMAL(2,1),
    "speaking_band" DECIMAL(2,1),
    "exam_date" DATE,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "learning_targets_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "learning_targets" ADD CONSTRAINT "learning_targets_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bands 0–9 in steps of 0.5; NULL = not set.
ALTER TABLE "learning_targets" ADD CONSTRAINT "learning_targets_band_check"
    CHECK (
        ("overall_band" IS NULL OR ("overall_band" BETWEEN 0 AND 9 AND "overall_band" * 2 = trunc("overall_band" * 2)))
        AND ("listening_band" IS NULL OR ("listening_band" BETWEEN 0 AND 9 AND "listening_band" * 2 = trunc("listening_band" * 2)))
        AND ("reading_band" IS NULL OR ("reading_band" BETWEEN 0 AND 9 AND "reading_band" * 2 = trunc("reading_band" * 2)))
        AND ("writing_band" IS NULL OR ("writing_band" BETWEEN 0 AND 9 AND "writing_band" * 2 = trunc("writing_band" * 2)))
        AND ("speaking_band" IS NULL OR ("speaking_band" BETWEEN 0 AND 9 AND "speaking_band" * 2 = trunc("speaking_band" * 2)))
    );
