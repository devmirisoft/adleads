-- Custom bot questions: a short name admins give them ("Goal"), shown on the lead page and in filters.

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "title" VARCHAR(40);
