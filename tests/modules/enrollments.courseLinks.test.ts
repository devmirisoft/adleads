import { beforeEach, describe, expect, it } from 'vitest';
import { jobHandlers } from '@/app/_jobs/handlers';
import { now, setDevNowOffsetDays } from '@/lib/clock';
import { addDays, istDate } from '@/modules/core/utils';
import { linkIndexForDay } from '@/modules/enrollments';
import { approvedSend } from '@/modules/enrollments/services/courseLinks';
import { inviteAt, inviteLink } from '@/modules/enrollments/services/sendTrialLink';
import { runDue } from '@/modules/jobs';
import { runCourseLinks } from '@/modules/payments';
import { db, hasTestDb, makeLead, resetDb, seedBasics } from '../helpers/db';

const DAY = 86_400_000;

describe('linkIndexForDay', () => {
  it('daily: link k on day k + 1, nothing after the last', () => {
    expect([1, 2, 3, 4].map((d) => linkIndexForDay(d, 3, 1))).toEqual([0, 1, 2, null]);
  });
  it('every 2 days: days 1, 3, 5', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((d) => linkIndexForDay(d, 3, 2))).toEqual([
      0,
      null,
      1,
      null,
      2,
      null,
      null,
    ]);
  });
  it('nothing before day 1 or without links', () => {
    expect(linkIndexForDay(0, 3, 1)).toBeNull();
    expect(linkIndexForDay(1, 0, 1)).toBeNull();
  });
});

describe('approvedSend', () => {
  const t = {
    name: 'everydayclass',
    lang: 'en',
    named: false,
    body: 'Namaste {{1}} ji, aaj ki class: {{2}} 🔗 {{3}}',
    placeholders: ['1', '2', '3'],
    params: { '1': 'name', '2': 'course', '3': 'video_link' },
  };
  const values = { name: 'Priya', course: 'Yoga', class_time: '', video_link: 'https://x/v/1' };

  it('fills the params in order and the preview text', () => {
    expect(approvedSend(t, values)).toEqual({
      name: 'everydayclass',
      lang: 'en',
      params: ['Priya', 'Yoga', 'https://x/v/1'],
      text: 'Namaste Priya ji, aaj ki class: Yoga 🔗 https://x/v/1',
    });
  });
  it('null (built-in message) with no template or an empty value', () => {
    expect(approvedSend(null, values)).toBeNull();
    expect(approvedSend({ ...t, params: { ...t.params, '2': 'class_time' } }, values)).toBeNull();
  });
});

describe('inviteLink', () => {
  it('shares a ready message whose link opens a chat with us naming the inviter', () => {
    const url = new URL(inviteLink('919812345678', 'Rahul'));
    expect(url.origin + url.pathname).toBe('https://wa.me/');
    const shared = url.searchParams.get('text')!;
    expect(shared).toContain('Rahul invited you');
    const join = new URL(shared.slice(shared.indexOf('https://')));
    expect(join.pathname).toBe('/919812345678');
    expect(join.searchParams.get('text')).toBe(
      "Hi, Rahul invited me. I'd like to join a free trial",
    );
  });
});

describe('inviteAt', () => {
  const ist = (iso: string) => new Date(`${iso}+05:30`);
  const morning = { startTime: '07:00', endTime: '08:00' };
  const evening = { startTime: '19:00', endTime: '20:00' };
  it('morning batch: once that day’s class ends, or now if it has', () => {
    expect(inviteAt(morning, ist('2026-12-18T06:00:00'))).toEqual(ist('2026-12-18T08:00:00'));
    expect(inviteAt(morning, ist('2026-12-18T09:30:00'))).toEqual(ist('2026-12-18T09:30:00'));
  });
  it('evening batch: 9 AM the next day', () => {
    expect(inviteAt(evening, ist('2026-12-18T21:00:00'))).toEqual(ist('2026-12-19T09:00:00'));
  });
});

describe.skipIf(!hasTestDb)('runCourseLinks', () => {
  const LINKS = [
    'https://v.example/1',
    'https://v.example/2',
    'https://v.example/3',
    'https://v.example/4',
  ];
  let ids: Awaited<ReturnType<typeof seedBasics>>;

  /** Move the dev clock so "now" is `hh`:00 IST on the real today. */
  async function setIstHour(hh: number) {
    const today = istDate(new Date()); // UTC midnight of today's IST date
    const target = today.getTime() + hh * 3_600_000 - 5.5 * 3_600_000; // hh:00 IST
    await setDevNowOffsetDays((target - Date.now()) / DAY);
  }

  /** A lead on trial (or paid) whose trial started `daysAgo` IST days ago. */
  async function enrolled(daysAgo: number, status: 'TRIAL' | 'PAID' = 'TRIAL') {
    const lead = await makeLead(status === 'TRIAL' ? 'TRIAL_ACTIVE' : 'ENROLLED');
    const today = istDate(new Date());
    const e = await db.enrollment.create({
      data: {
        leadId: lead.id,
        batchId: ids.batch.id,
        status,
        trialStart: addDays(today, -daysAgo),
        trialEnd: addDays(today, 30),
      },
    });
    return { lead, e };
  }

  const queuedLinks = async () =>
    (await db.job.findMany({ where: { type: 'sendMessage' }, orderBy: { id: 'asc' } }))
      .map((j) => j.payload as { leadId: string; template: string; vars: Record<string, string> })
      .filter((p) => p.template === 'course_link');

  beforeEach(async () => {
    await resetDb();
    ids = await seedBasics();
    await db.course.update({ where: { id: ids.course.id }, data: { links: LINKS } });
    await setIstHour(10);
  });

  it('each lead gets the link for their own day, once', async () => {
    const a = await enrolled(3); // day 4
    const b = await enrolled(0); // day 1
    const paid = await enrolled(1, 'PAID'); // day 2: links carry on after payment

    expect((await runCourseLinks()).courseLinks).toBe(3);
    const sent = await queuedLinks();
    const linkFor = (leadId: string) => sent.find((p) => p.leadId === leadId)?.vars;
    expect(linkFor(a.lead.id)).toMatchObject({ number: '4', link: LINKS[3] });
    expect(linkFor(b.lead.id)).toMatchObject({ number: '1', link: LINKS[0] });
    expect(linkFor(paid.lead.id)).toMatchObject({ number: '2', link: LINKS[1] });

    // A second run the same day queues nothing.
    expect((await runCourseLinks()).courseLinks).toBe(0);
    expect(await queuedLinks()).toHaveLength(3);

    // The job sends the course_link template.
    await runDue(jobHandlers);
    const m = await db.message.findFirst({
      where: { leadId: b.lead.id, templateName: 'course_link' },
    });
    expect(JSON.stringify(m?.body)).toContain(LINKS[0]);
  });

  it('payment links: 24 h after the trial link, then every N days, until paid', async () => {
    const at = await now();
    const hoursAgo = (h: number) => new Date(at.getTime() - h * 3_600_000);
    const due = await enrolled(1);
    const tooSoon = await enrolled(0);
    const paid = await enrolled(1, 'PAID');
    await db.enrollment.updateMany({
      where: { id: { in: [due.e.id, paid.e.id] } },
      data: { linkSentAt: hoursAgo(25) },
    });
    await db.enrollment.update({ where: { id: tooSoon.e.id }, data: { linkSentAt: hoursAgo(2) } });

    expect((await runCourseLinks()).paymentLinks).toEqual({ done: 1, failed: [] });
    const lead = await db.lead.findUniqueOrThrow({ where: { id: due.lead.id } });
    expect(lead.status).toBe('PAYMENT_PENDING');
    const reminders = await db.message.findMany({
      where: { templateName: 'trial_payment_reminder' },
    });
    expect(reminders.map((r) => r.leadId)).toEqual([due.lead.id]);

    // Not again until the interval (default 2 days) has passed since the last one.
    expect((await runCourseLinks()).paymentLinks.done).toBe(0);
    await db.enrollment.update({
      where: { id: due.e.id },
      data: { paymentRequestedAt: hoursAgo(49) },
    });
    expect((await runCourseLinks()).paymentLinks.done).toBe(1);

    // Paid: no more.
    await db.enrollment.update({
      where: { id: due.e.id },
      data: { status: 'PAID', paymentRequestedAt: hoursAgo(49) },
    });
    expect((await runCourseLinks()).paymentLinks.done).toBe(0);
  });

  it('skips days between links, leads past the last link, and anything before 08:00 IST', async () => {
    await db.course.update({ where: { id: ids.course.id }, data: { linkIntervalDays: 2 } });
    await enrolled(1); // day 2: between link 1 (day 1) and link 2 (day 3)
    await enrolled(10); // day 11: past link 4 (day 7)
    expect((await runCourseLinks()).courseLinks).toBe(0);

    await db.course.update({ where: { id: ids.course.id }, data: { linkIntervalDays: 1 } });
    await setIstHour(7);
    await enrolled(0);
    expect((await runCourseLinks()).courseLinks).toBe(0);
    await setIstHour(8);
    expect((await runCourseLinks()).courseLinks).toBe(2); // day 1 and day 2 leads
  });

  it('stops once the batch has ended: its video links would no longer open', async () => {
    await enrolled(1, 'PAID');
    await db.batch.update({
      where: { id: ids.batch.id },
      data: { endDate: addDays(istDate(new Date()), -1) },
    });
    expect((await runCourseLinks()).courseLinks).toBe(0);
  });
});
