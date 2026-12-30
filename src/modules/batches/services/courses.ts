import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { courseInputSchema, type CourseInput } from '../types';

const toData = (input: CourseInput) => {
  const { feeRupees, links, linkTemplate: t, ...c } = courseInputSchema.parse(input);
  return {
    ...c,
    feePaise: Math.round(feeRupees * 100),
    links: links.map((l) => l.url),
    // Only the placeholders this template has: switching templates leaves old keys behind.
    linkTemplate: t
      ? { ...t, params: Object.fromEntries(t.placeholders.map((p) => [p, t.params[p]])) }
      : Prisma.DbNull,
  };
};

export function createCourse(input: CourseInput) {
  return db.course.create({ data: toData(input) });
}

export function updateCourse(id: string, input: CourseInput) {
  return db.course.update({ where: { id }, data: toData(input) });
}

/**
 * Deletes the course with its batches and their enrollments, payments and waitlist offers (link
 * clicks go with their enrollment). Leads stay, without a course; their status is left as it was.
 */
export async function deleteCourse(id: string) {
  const inCourse = { batch: { courseId: id } };
  await db.$transaction([
    db.payment.deleteMany({ where: { enrollment: inCourse } }),
    db.enrollment.deleteMany({ where: inCourse }),
    db.waitlistOffer.deleteMany({ where: inCourse }),
    db.batch.deleteMany({ where: { courseId: id } }),
    db.lead.updateMany({ where: { courseId: id }, data: { courseId: null } }),
    db.course.delete({ where: { id } }),
  ]);
}
