import 'server-only';
import type { Batch } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { formatDays, atClassTime, isMorning } from '@/modules/core/utils';
import { bookableBatches } from '@/modules/enrollments';
import { transition } from '@/modules/leads';
import { sendButtons, sendText } from '@/modules/messaging';
import { getMessage } from '@/modules/settings';
import type { BotStep } from '../../types';
import { replyOf } from '../../utils';
import { courseFor, saveAnswer, sendOptions, withPrefix } from '../shared';

const SLOTS = [
  { id: 'morning', title: 'Morning', morning: true, words: ['morning', 'subah', 'savere', 'am'] },
  { id: 'evening', title: 'Evening', morning: false, words: ['evening', 'shaam', 'sham', 'pm'] },
];

/**
 * The buttons the lead gets: Morning and/or Evening, each booking the earliest open batch of that
 * time of day (`batches` come sorted by start time). A time with no open batch gets no button.
 */
export const timeSlots = (batches: Batch[]) =>
  SLOTS.flatMap((s) => {
    const batch = batches.find((b) => isMorning(b.startTime) === s.morning);
    return batch ? [{ ...s, batch }] : [];
  });

/** The batch to book without asking: there's only one time of day to pick from. */
export async function onlyBatch(lead: { id: string; courseId: string | null }) {
  const courseId = await courseFor(lead);
  const slots = courseId ? timeSlots(await bookableBatches(courseId)) : [];
  return slots.length === 1 ? slots[0].batch : null;
}

export const slotDescription = (b: Batch) =>
  `${b.name} · ${formatDays(b.daysOfWeek)}${atClassTime(b.startTime)}`;

/** Step 4: Morning / Evening in the lead's course (else the default one). None open → waitlist. */
export const batchStep: BotStep = {
  key: 'batch',
  async ask(ctx, opts) {
    const { lead } = ctx;
    const courseId = await courseFor(lead);
    const slots = courseId ? timeSlots(await bookableBatches(courseId)) : [];
    if (slots.length === 0) {
      const course = courseId && (await db.course.findUnique({ where: { id: courseId } }));
      await transition(lead.id, 'QUALIFIED', { actor: 'bot', note: 'No open batch' });
      await transition(lead.id, 'WAITLISTED', {
        actor: 'bot',
        note: course ? `No open batch in ${course.name}` : 'No course to book',
      });
      await db.lead.update({ where: { id: lead.id }, data: { currentStep: null } });
      await sendText(
        lead.id,
        await getMessage('msg_no_seats', { where: course ? course.name : 'our classes' }),
        { sentBy: opts?.sentBy ?? 'bot' },
      );
      return;
    }
    await sendButtons(
      lead.id,
      {
        body: withPrefix(ctx.question.prompt, opts?.prefix),
        buttons: slots.map((s) => ({ id: s.id, title: s.title })),
      },
      sendOptions(ctx, opts),
    );
  },
  async handle({ lead }, msg) {
    const courseId = await courseFor(lead);
    const slots = courseId ? timeSlots(await bookableBatches(courseId)) : [];
    const reply = replyOf(msg);
    const said = new Set(reply.split(/[^\p{L}\p{N}]+/u));
    const slot = slots.find((s) => s.id === reply || s.words.some((w) => said.has(w)));
    if (slot) {
      await saveAnswer(lead.id, 'batch', slot.batch.id, slot.batch.name);
      return { result: 'next' };
    }
    return {
      result: 'retry',
      reason: slots.length
        ? `Please tap ${slots.map((s) => s.title).join(' or ')}.`
        : 'Sorry, that time just closed.',
    };
  },
};
