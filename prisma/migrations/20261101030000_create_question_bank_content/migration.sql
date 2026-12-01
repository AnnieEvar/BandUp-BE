BEGIN;

-- CreateEnum
CREATE TYPE "practice_section_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "practice_sections" (
    "id" UUID NOT NULL,
    "practice_test_id" UUID,
    "section_order" INTEGER,
    "skill" "practice_skill" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content_text" TEXT,
    "audio_url" TEXT,
    "status" "practice_section_status" NOT NULL DEFAULT 'INACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "practice_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_groups" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "group_order" INTEGER NOT NULL,
    "question_type" VARCHAR(50) NOT NULL,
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

-- CreateIndex
CREATE UNIQUE INDEX "practice_sections_practice_test_id_section_order_key" ON "practice_sections"("practice_test_id", "section_order");

-- CreateIndex
CREATE UNIQUE INDEX "question_groups_section_id_group_order_key" ON "question_groups"("section_id", "group_order");

-- CreateIndex
CREATE UNIQUE INDEX "questions_group_id_question_order_key" ON "questions"("group_id", "question_order");

-- AddForeignKey
ALTER TABLE "practice_sections" ADD CONSTRAINT "practice_sections_practice_test_id_fkey" FOREIGN KEY ("practice_test_id") REFERENCES "practice_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_groups" ADD CONSTRAINT "question_groups_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "practice_sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "question_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma schema syntax does not express these row-level CHECK constraints.
ALTER TABLE "practice_sections"
    ADD CONSTRAINT "practice_sections_placement_check"
        CHECK (("practice_test_id" IS NULL) = ("section_order" IS NULL)),
    ADD CONSTRAINT "practice_sections_order_check" CHECK ("section_order" > 0);
ALTER TABLE "question_groups"
    ADD CONSTRAINT "question_groups_order_check" CHECK ("group_order" > 0);
ALTER TABLE "questions"
    ADD CONSTRAINT "questions_order_check" CHECK ("question_order" > 0);

COMMIT;
