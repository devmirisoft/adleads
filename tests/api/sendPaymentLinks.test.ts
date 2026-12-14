import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendPaymentLinks } from '@/app/_jobs/actions';
import { assignSeat } from '@/modules/enrollments';
import { db, hasTestDb, makeLead, resetDb, seedBasics } from '../helpers/db';

// `after` and `guarded` both need a live Next request. Capture one, stand in for the other.
const afterTasks = vi.hoisted(() => [] as (() => Promise<void>)[]);
const staff = vi.hoisted(() => ({ id: '' }));
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => afterTasks.push(task),
}));
vi.mock('@/modules/auth', async (original) => ({
  ...(await original<typeof import('@/modules/auth')>()),
  guarded: async (_roles: unknown, run: (user: { id: string }) => Promise<unknown>) => {
    try {
      return { ok: true, data: await run(staff) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  },
}));

const reminders = (leadId?: string) =>
  db.message.count({ where: { leadId, templateName: 'trial_payment_reminder' } });

describe.skipIf(!hasTestDb)('sendPaymentLinks()', () => {
  beforeEach(async () => {
    afterTasks.length = 0;
    await resetDb();
    const user = await db.user.create({
      data: { name: 'Staff', email: 'staff@example.com', passwordHash: 'x', role: 'ADMIN' },
    });
    staff.id = user.id;
  });

  const onTrial = async (batchId: string) => {
    const lead = await makeLead('QUALIFIED');
    const res = await assignSeat(lead.id, batchId, { actor: 'test' });
    if (res.result !== 'trial') throw new Error('expected a seat');
    return lead.id;
  };

  it('queues a link per lead on a trial, skips the rest, and sends straight after the response', async () => {
    const { batch } = await seedBasics();
    const trial = await onTrial(batch.id);
    const noTrial = (await makeLead('QUALIFIED')).id;
    const optedOut = await onTrial(batch.id);
    await db.lead.update({ where: { id: optedOut }, data: { optedOutAt: new Date() } });

    const res = await sendPaymentLinks([trial, noTrial, optedOut]);

    expect(res).toEqual({ ok: true, data: { queued: 1, skipped: 2 } });
    expect(await reminders()).toBe(0); // queued, not sent inside the request
    expect(afterTasks).toHaveLength(1);
    await afterTasks[0]();
    expect(await reminders(trial)).toBe(1);
    expect(await reminders()).toBe(1);
    const lead = await db.lead.findUniqueOrThrow({ where: { id: trial } });
    expect(lead.status).toBe('PAYMENT_PENDING');
    expect(await db.payment.count({ where: { status: 'CREATED' } })).toBe(1);
    expect(await db.job.count({ where: { type: 'requestPayment', status: 'DONE' } })).toBe(1);
  });

  it("judges each lead by its newest enrollment, and runs nothing when there's nothing to send", async () => {
    const { batch } = await seedBasics();
    const later = await db.batch.create({
      data: {
        courseId: batch.courseId,
        name: 'Morning Mon–Fri',
        daysOfWeek: batch.daysOfWeek,
        startTime: '08:00',
        endTime: '09:00',
        startDate: batch.startDate,
        endDate: batch.endDate,
        zoomHostUser: batch.zoomHostUser,
      },
    });
    const lead = await makeLead('ENROLLED');
    const trialDates = { trialStart: new Date('2026-12-01'), trialEnd: new Date('2026-12-03') };
    await db.enrollment.create({
      data: {
        leadId: lead.id,
        batchId: batch.id,
        status: 'EXPIRED',
        createdAt: new Date('2026-12-01'),
        ...trialDates,
      },
    });
    await db.enrollment.create({
      data: {
        leadId: lead.id,
        batchId: later.id,
        status: 'PAID',
        createdAt: new Date('2026-12-05'),
        ...trialDates,
      },
    });

    const res = await sendPaymentLinks([lead.id]);

    expect(res).toEqual({ ok: true, data: { queued: 0, skipped: 1 } });
    expect(afterTasks).toHaveLength(0);
    expect(await db.job.count()).toBe(0);
  });
});
