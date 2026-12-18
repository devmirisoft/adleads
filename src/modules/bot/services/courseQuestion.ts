import 'server-only';
import type { Lead } from '@/generated/prisma/client';
import { now } from '@/lib/clock';
import { db } from '@/lib/db';
import { addDays, istDate, isMorning } from '@/modules/core/utils';
import {
  bookableBatches,
  firstName,
  listableCourses,
  moveBatch,
  trialLinkAvailable,
} from '@/modules/enrollments';
import {
  OutsideWindowError,
  sendList,
  sendTemplate,
  sendText,
  type InboundMessage,
} from '@/modules/messaging';
import { replyOf } from '../utils';
import { handOver, saveAnswer } from './shared';
import { courseList } from './steps/course';

/** Trial start = day 1, so day 7 is 6 days after it. */
const ASK_ON_DAY = 7;
const CHOOSE = 'choose_course';

const coursePrompt = async () =>
  (await db.question.findFirst({ where: { key: 'course' } }))?.prompt ??
  'Which course are you interested in?';

/** The course list, inside the 24 h window only (lists aren't templates). */
async function sendCourses(leadId: string, sentBy: 'bot' | 'cron') {
  const courses = await listableCourses();
  if (!courses.length) return handOver({ id: leadId, needsHuman: false });
  await sendList(leadId, { body: await coursePrompt(), ...courseList(courses) }, { sentBy });
}

/**
 * Daily 09:00 IST: leads who never picked a course (the question is off in the flow) get it on
 * trial day 7: the list inside the 24 h window, else the `course_question` template, whose
 * "Choose course" button opens the window and gets the list. Returns how many were asked.
 */
// ponytail: only leads on exactly day 7, so a day the cron misses skips them. Widen to ≥ day 7 if that's ever seen.
export async function askCourseOnDay7() {
  const at = await now();
  const due = await db.enrollment.findMany({
    where: {
      status: { in: ['TRIAL', 'EXPIRED'] },
      trialStart: addDays(istDate(at), 1 - ASK_ON_DAY),
      courseAskedAt: null,
      lead: { optedOutAt: null, answers: { none: { questionKey: 'course' } } },
    },
    include: { lead: true },
  });
  const result = { asked: 0, failed: [] as string[] };
  for (const e of due) {
    // Claim first, so a re-run or an overlapping run asks once.
    const { count } = await db.enrollment.updateMany({
      where: { id: e.id, courseAskedAt: null },
      data: { courseAskedAt: at },
    });
    if (!count) continue;
    try {
      await sendCourses(e.leadId, 'cron').catch((err: unknown) => {
        if (!(err instanceof OutsideWindowError)) throw err;
        return sendTemplate(
          e.leadId,
          'course_question',
          { name: firstName(e.lead) },
          { sentBy: 'cron' },
        );
      });
      result.asked++;
    } catch (err) {
      result.failed.push(`${e.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}

/**
 * A reply to the day-7 question. "Choose course" gets the list; a course picked from it is saved,
 * and a trial moves to that course's batch at the same time of day (moveBatch sends its link).
 * Paid or expired leads, or no such batch: staff take over. False when it isn't an answer to it.
 */
export async function answerCourseQuestion(lead: Lead, msg: InboundMessage): Promise<boolean> {
  const e = await db.enrollment.findFirst({
    where: { leadId: lead.id, courseAskedAt: { not: null } },
    orderBy: { createdAt: 'desc' },
    include: { batch: true },
  });
  if (!e) return false;
  const answered = await db.answer.findUnique({
    where: { leadId_questionKey: { leadId: lead.id, questionKey: 'course' } },
  });
  if (answered) return false;

  const reply = replyOf(msg);
  if (reply === CHOOSE) {
    await sendCourses(lead.id, 'bot');
    return true;
  }
  // A tapped row or the exact name: a typed question that mentions a course isn't an answer.
  const course = (await listableCourses()).find(
    (c) => c.id === msg.replyId || c.name.toLowerCase() === reply,
  );
  if (!course) return false;

  await db.lead.update({ where: { id: lead.id }, data: { courseId: course.id } });
  await saveAnswer(lead.id, 'course', course.id, course.name);
  if (course.id === e.batch.courseId) {
    await sendText(lead.id, `Thanks! You're all set for ${course.name}.`, { sentBy: 'bot' });
    return true;
  }
  if (e.status === 'TRIAL') {
    const open = (await bookableBatches(course.id)).filter(trialLinkAvailable);
    const target =
      open.find((b) => isMorning(b.startTime) === isMorning(e.batch.startTime)) ?? open[0];
    if (target) {
      await moveBatch(e.id, target.id);
      return true;
    }
  }
  await handOver(lead);
  return true;
}
