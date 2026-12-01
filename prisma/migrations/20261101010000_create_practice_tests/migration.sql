CREATE TYPE "practice_skill" AS ENUM ('READING', 'LISTENING');
CREATE TYPE "practice_test_status" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');

CREATE TABLE "practice_tests" (
    "id" UUID NOT NULL,
    "skill" "practice_skill" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "topic" VARCHAR(100),
    "status" "practice_test_status" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "practice_tests_pkey" PRIMARY KEY ("id")
);
