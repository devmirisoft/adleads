import 'server-only';
import { db } from '@/lib/db';
import { publishInboxChanged } from '@/lib/realtime/client';
import { listableCourses } from '@/modules/enrollments';
import { sendText, type MessageBody } from '@/modules/messaging';
import { getMessage, getSetting } from '@/modules/settings';
import type { AskOptions, StepContext } from '../types';

/** Postgres rejects non-UUID text in uuid columns, so check user-supplied ids before querying. */
export const isUuid = (s: string | undefined): s is string =>
  !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export const truncate = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s;

export const withPrefix = (prompt: string, prefix?: string) =>
  prefix ? `${prefix}\n\n${prompt}` : prompt;

export const sendOptions = (ctx: StepContext, opts: AskOptions = {}) => ({
  sentBy: opts.sentBy ?? 'bot',
  retryStep: opts.retry ? ctx.question.step : undefined,
});

/** Asks a free-text question: just the prompt. */
export async function askText(ctx: StepContext, opts?: AskOptions) {
  await sendText(
    ctx.lead.id,
    withPrefix(ctx.question.prompt, opts?.prefix),
    sendOptions(ctx, opts),
  );
}

export async function saveAnswer(
  leadId: string,
  questionKey: string,
  value: string,
  label: string,
) {
  await db.answer.upsert({
    where: { leadId_questionKey: { leadId, questionKey } },
    create: { leadId, questionKey, answerValue: value, answerLabel: label },
    update: { answerValue: value, answerLabel: label, answeredAt: new Date() },
  });
}

/**
 * The course to book: the one the lead picked, else the default course from Settings, else the
 * first listed course. Saved on the lead, so later steps and staff see it.
 */
export async function courseFor(lead: { id: string; courseId: string | null }) {
  if (lead.courseId) return lead.courseId;
  const setting = await getSetting('default_course_id');
  const course =
    (setting && (await db.course.findFirst({ where: { id: setting, isActive: true } }))) ||
    (await listableCourses())[0];
  if (!course) return null;
  await db.lead.update({ where: { id: lead.id }, data: { courseId: course.id } });
  lead.courseId = course.id;
  return course.id;
}

/** Until a seat is booked the lead can go back and choose again (the CHANGE keyword in the engine). */
export const CHANGE_HINT = 'Reply CHANGE to pick a different course or batch.';

/** Senders that aren't a person on the team. */
const SYSTEM = ['bot', 'cron', 'webhook'];

/**
 * Hand the chat to staff: flag it and tell the lead. Quiet only when that's already the last thing
 * we said (a burst of messages gets one reply) or a team member wrote last (don't talk over them).
 */
export async function handOver(lead: { id: string; needsHuman: boolean }, text?: string) {
  text ??= await getMessage('msg_handed_over');
  if (!lead.needsHuman) {
    await db.lead.update({ where: { id: lead.id }, data: { needsHuman: true } });
  }
  const last = await db.message.findFirst({
    where: { leadId: lead.id, direction: 'OUT' },
    orderBy: { createdAt: 'desc' },
    select: { body: true, sentBy: true },
  });
  if (last && (!SYSTEM.includes(last.sentBy) || (last.body as MessageBody | null)?.text === text)) {
    if (!lead.needsHuman) await publishInboxChanged(); // the new flag; a send would publish it
    return;
  }
  await sendText(lead.id, text, { sentBy: 'bot' });
}
