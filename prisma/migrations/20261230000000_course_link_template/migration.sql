-- Courses can send their links in an approved WhatsApp template of their choice.
ALTER TABLE "courses" ADD COLUMN "link_template" JSONB;
