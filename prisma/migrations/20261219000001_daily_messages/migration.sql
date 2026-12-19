-- Daily messages: templates sent on day N after the lead's first message.

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "first_inbound_at" TIMESTAMP(3);

-- Existing leads: day 1 is the day of their first message to us.
UPDATE "leads" SET "first_inbound_at" = (
  SELECT min("created_at") FROM "messages" m WHERE m."lead_id" = "leads"."id" AND m."direction" = 'IN'
);

-- CreateTable
CREATE TABLE "daily_messages" (
    "id" UUID NOT NULL,
    "day" INTEGER NOT NULL,
    "send_at" VARCHAR(5) NOT NULL,
    "template_name" VARCHAR(512) NOT NULL,
    "template_lang" VARCHAR(16) NOT NULL,
    "template" JSONB NOT NULL,
    "params" JSONB NOT NULL,
    "image_url" TEXT,
    "filter" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "problem" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_message_sends" (
    "id" UUID NOT NULL,
    "daily_message_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_message_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leads_first_inbound_at_idx" ON "leads"("first_inbound_at");

-- CreateIndex
CREATE INDEX "daily_messages_day_idx" ON "daily_messages"("day");

-- CreateIndex
CREATE INDEX "daily_message_sends_lead_id_idx" ON "daily_message_sends"("lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "daily_message_sends_daily_message_id_lead_id_key" ON "daily_message_sends"("daily_message_id", "lead_id");

-- AddForeignKey
ALTER TABLE "daily_message_sends" ADD CONSTRAINT "daily_message_sends_daily_message_id_fkey" FOREIGN KEY ("daily_message_id") REFERENCES "daily_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_message_sends" ADD CONSTRAINT "daily_message_sends_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
