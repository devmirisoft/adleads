-- Follow-ups: staff-written messages sent automatically to leads in a leads-page age tab.
-- follow_up_sends is each rule's per-lead repeat timer.

-- CreateEnum
CREATE TYPE "MetaReview" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" UUID NOT NULL,
    "age" VARCHAR(8) NOT NULL,
    "stage" VARCHAR(16) NOT NULL,
    "every_hours" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "text" TEXT NOT NULL,
    "template_name" VARCHAR(64) NOT NULL,
    "template_id" TEXT,
    "review" "MetaReview" NOT NULL DEFAULT 'PENDING',
    "rejected_reason" TEXT,
    "live_text" TEXT,
    "live_template_name" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_sends" (
    "id" BIGSERIAL NOT NULL,
    "follow_up_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "follow_up_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "follow_ups_age_idx" ON "follow_ups"("age");

-- CreateIndex
CREATE INDEX "follow_up_sends_follow_up_id_lead_id_sent_at_idx" ON "follow_up_sends"("follow_up_id", "lead_id", "sent_at");

-- AddForeignKey
ALTER TABLE "follow_up_sends" ADD CONSTRAINT "follow_up_sends_follow_up_id_fkey" FOREIGN KEY ("follow_up_id") REFERENCES "follow_ups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_sends" ADD CONSTRAINT "follow_up_sends_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
