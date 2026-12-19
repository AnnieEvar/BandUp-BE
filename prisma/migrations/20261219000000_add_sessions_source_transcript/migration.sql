-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "previous_token_hash" CHAR(64),
    "rotated_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");
CREATE UNIQUE INDEX "sessions_previous_token_hash_key" ON "sessions"("previous_token_hash");
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "practice_tests" ADD COLUMN "source" VARCHAR(100);
ALTER TABLE "practice_sections" ADD COLUMN "transcript" TEXT;
ALTER TABLE "submissions" ADD COLUMN "idempotency_key" UUID;

CREATE UNIQUE INDEX "submissions_author_id_idempotency_key_key" ON "submissions"("author_id", "idempotency_key");

-- ---------------------------------------------------------------------------
-- Rules Prisma cannot express in schema.prisma
-- ---------------------------------------------------------------------------

-- Only a LISTENING section has a transcript.
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_transcript_listening_check"
    CHECK ("transcript" IS NULL OR "skill" = 'LISTENING');
