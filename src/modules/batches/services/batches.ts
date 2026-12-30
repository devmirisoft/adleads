import 'server-only';
import { now } from '@/lib/clock';
import { db } from '@/lib/db';
import type { LinkKind } from '@/modules/core/types';
import { ALL_DAY_END, ALL_DAY_START, istDate, NO_END_DATE } from '@/modules/core/utils';
import { batchInputSchema, type BatchInput, type LinkChange } from '../types';

// seats_taken is never written here — only enrollments.assignSeat & co. change it.

export class BatchError extends Error {
  name = 'BatchError';
}

const toDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`); // @db.Date

/** Blank times = all day, blank first day = today, blank last day = never ends. */
async function toData(input: BatchInput) {
  const b = batchInputSchema.parse(input);
  return {
    ...b,
    daysOfWeek: [...new Set(b.daysOfWeek)].sort((x, y) => x - y),
    startTime: b.startTime || ALL_DAY_START,
    endTime: b.endTime || ALL_DAY_END,
    startDate: b.startDate ? toDate(b.startDate) : istDate(await now()),
    endDate: toDate(b.endDate || NO_END_DATE),
    trialLink: b.trialLink || null,
    paidLink: b.paidLink || null,
  };
}

export async function createBatch(input: BatchInput) {
  return db.batch.create({ data: await toData(input) });
}

/** Who a new link goes to. Opted-out leads never get messages, so they don't count. */
const countRecipients = (batchId: string, kind: LinkKind) =>
  db.enrollment.count({
    where: { batchId, status: kind === 'trial' ? 'TRIAL' : 'PAID', lead: { optedOutAt: null } },
  });

export async function updateBatch(id: string, input: BatchInput) {
  const data = await toData(input);
  const current = await db.batch.findUniqueOrThrow({ where: { id } });
  if (data.courseId !== current.courseId && current.seatsTaken > 0) {
    throw new BatchError("This batch has students, so its course can't change.");
  }
  const batch = await db.batch.update({ where: { id }, data });

  const changed: LinkKind[] = [];
  if (data.trialLink && data.trialLink !== current.trialLink) changed.push('trial');
  if (data.paidLink && data.paidLink !== current.paidLink) changed.push('paid');
  const counted: LinkChange[] = await Promise.all(
    changed.map(async (kind) => ({ kind, recipients: await countRecipients(id, kind) })),
  );
  return { batch, linkChanges: counted.filter((c) => c.recipients > 0) };
}

/** CLOSED is manual: no new trials. Existing students keep their seats and links. */
export async function closeBatch(id: string) {
  return db.batch.update({ where: { id }, data: { status: 'CLOSED' } });
}
