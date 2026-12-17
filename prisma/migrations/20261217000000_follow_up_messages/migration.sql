-- Follow-ups become sequences: each follow-up has one or more messages, each with its own wait and
-- its own Meta template. Every existing follow-up becomes a one-message sequence, unchanged.

-- CreateTable
CREATE TABLE "follow_up_messages" (
    "id" UUID NOT NULL,
    "follow_up_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "after_hours" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "template_name" VARCHAR(64) NOT NULL,
    "template_id" TEXT,
    "review" "MetaReview" NOT NULL DEFAULT 'PENDING',
    "rejected_reason" TEXT,
    "live_text" TEXT,
    "live_template_name" VARCHAR(64),

    CONSTRAINT "follow_up_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "follow_up_messages_follow_up_id_position_key" ON "follow_up_messages"("follow_up_id", "position");

-- AddForeignKey
ALTER TABLE "follow_up_messages" ADD CONSTRAINT "follow_up_messages_follow_up_id_fkey" FOREIGN KEY ("follow_up_id") REFERENCES "follow_ups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each existing follow-up's text becomes its message 1.
INSERT INTO "follow_up_messages" ("id", "follow_up_id", "position", "after_hours", "text", "template_name", "template_id", "review", "rejected_reason", "live_text", "live_template_name")
SELECT gen_random_uuid(), "id", 1, 0, "text", "template_name", "template_id", "review", "rejected_reason", "live_text", "live_template_name"
FROM "follow_ups";

-- AlterTable
ALTER TABLE "follow_ups" DROP COLUMN "text",
DROP COLUMN "template_name",
DROP COLUMN "template_id",
DROP COLUMN "review",
DROP COLUMN "rejected_reason",
DROP COLUMN "live_text",
DROP COLUMN "live_template_name";
