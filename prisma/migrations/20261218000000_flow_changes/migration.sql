-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "delivered_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "course_asked_at" TIMESTAMP(3),
ADD COLUMN     "payment_requested_at" TIMESTAMP(3);
