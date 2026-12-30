import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runJobsNow } from '@/app/_jobs/handlers';
import { whatsapp } from '@/lib/whatsapp/client';
import { orderProblem, optionValue } from '../../src/modules/bot/utils';
import { runDailyMessages } from '@/modules/daily';
import { saveDailyMessage } from '@/modules/daily/services/messages';
import {
  buildSend,
  buttonParam,
  dueAt,
  leadDayRange,
  linkButtonProblem,
} from '../../src/modules/daily/utils';
import type { MessageBody } from '@/modules/messaging';
import { toApprovedTemplate } from '../../src/modules/messaging/utils/approvedTemplate';
import { db, hasTestDb, makeLead, resetDb, seedBasics } from '../helpers/db';

const HOUR = 3_600_000;

describe('daily message timing', () => {
  // 19 Dec 2026, 10:30 AM IST.
  const at = new Date('2026-12-19T05:00:00Z');

  it('day N starts at IST midnight of the first message’s date', () => {
    expect(leadDayRange(1, at)).toEqual({
      from: new Date('2026-12-18T18:30:00Z'), // 19 Dec 00:00 IST
      to: new Date('2026-12-19T18:30:00Z'),
    });
    expect(leadDayRange(3, at).from).toEqual(new Date('2026-12-16T18:30:00Z')); // 17 Dec IST
    // 11:30 PM IST on the 19th is still the 19th in IST, though already the 19th in UTC too.
    expect(leadDayRange(1, new Date('2026-12-19T18:00:00Z')).from).toEqual(
      new Date('2026-12-18T18:30:00Z'),
    );
  });

  it('is due from its time until GRACE_HOURS later', () => {
    expect(dueAt('10:00', at).isDue).toBe(true);
    expect(dueAt('10:30', at).isDue).toBe(true);
    expect(dueAt('11:00', at).isDue).toBe(false); // not yet
    expect(dueAt('07:00', at).isDue).toBe(false); // 3.5 h late: skipped
    expect(dueAt('10:00', at).due).toEqual(new Date('2026-12-19T04:30:00Z'));
  });
});

describe('templates', () => {
  it('reads what to fill from Meta’s description, and flags what it can’t send', async () => {
    const [tip, poster, fee, video] = (await whatsapp.listTemplates()).map(toApprovedTemplate);
    expect(tip).toMatchObject({ placeholders: ['1', '2'], named: false, header: 'NONE' });
    expect(poster).toMatchObject({ placeholders: ['first_name'], named: true, header: 'IMAGE' });
    expect(fee).toMatchObject({ placeholders: ['1', 'button_0'] });
    expect(video.unsupported).toMatch(/Video headers/);
    expect(tip.unsupported).toBeUndefined();
  });

  it('builds a send per lead, or null when a value is missing', async () => {
    const [, poster, fee] = (await whatsapp.listTemplates()).map(toApprovedTemplate);
    const values = { name: 'Priya', payment_link: 'https://rzp.io/rzp/abc' };
    expect(
      buildSend(
        { template: fee, params: { '1': 'name', button_0: 'payment_link' }, imageUrl: null },
        values,
      ),
    ).toMatchObject({
      params: ['Priya'],
      urlButtons: [{ index: 0, text: 'rzp/abc' }],
      text: 'Hi Priya, your seat is still held. Pay now to keep it.',
    });
    expect(
      buildSend(
        { template: fee, params: { '1': 'name', button_0: 'batch' }, imageUrl: null },
        values,
      ),
    ).toBeNull();
    const img = 'https://cdn.example/p.png';
    expect(
      buildSend({ template: poster, params: { first_name: 'name' }, imageUrl: img }, values),
    ).toMatchObject({ params: ['Priya'], paramNames: ['first_name'], imageUrl: img });
    expect(
      buildSend({ template: poster, params: { first_name: 'name' }, imageUrl: null }, values),
    ).toBeNull();
    expect(buttonParam('https://rzp.io/{{1}}', 'https://rzp.io/rzp/x')).toBe('rzp/x');
    expect(buttonParam('https://other.example/{{1}}', 'abc')).toBe('abc');
  });
});

describe('linkButtonProblem', () => {
  const problem = (url: string, source = 'payment_link', app: string | undefined = 'https://app.test') =>
    linkButtonProblem([{ text: 'Pay now', url }], { button_0: source }, app);

  it('only lets a personal link fill a button that starts with our address', () => {
    expect(problem('https://app.test/j/{{1}}')).toBeNull();
    expect(problem('https://app.test/{{1}}')).toBeNull();
    expect(problem('https://rzp.io/{{1}}')).toContain('https://app.test/j/{{1}}');
    expect(problem('https://app.test/pay/{{1}}')).toMatch(/Pay now/);
    expect(problem('https://rzp.io/{{1}}', 'name')).toBeNull(); // not a link
    expect(linkButtonProblem([{ text: 'Pay now', url: 'https://rzp.io/{{1}}' }], { button_0: 'payment_link' }, undefined)).toBeNull();
  });
});

describe('question order', () => {
  it('keeps name first and nothing but confirm after batch', () => {
    expect(orderProblem(['name', 'age', 'custom_a', 'course', 'batch', 'confirm'])).toBeNull();
    expect(orderProblem(['age', 'name', 'batch'])).toMatch(/name question/);
    expect(orderProblem(['name', 'batch', 'custom_a'])).toMatch(/before the batch/);
    expect(orderProblem(['name', 'batch', 'course'])).toMatch(/before the batch/);
    expect(optionValue('Weight loss!', [])).toBe('weight_loss');
    expect(optionValue('Weight loss', ['weight_loss'])).toBe('weight_loss_2');
    expect(optionValue('!!!', [])).toBe('option');
  });
});

describe.skipIf(!hasTestDb)('runDailyMessages', () => {
  // 19 Dec 2026, 10:30 AM IST. Only Date is faked: Prisma's timers keep working.
  const AT = new Date('2026-12-19T05:00:00Z');
  const ist = (s: string) => new Date(`${s}+05:30`);
  let course: { id: string };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AT);
    await resetDb();
    ({ course } = await seedBasics());
  });
  afterEach(() => vi.useRealTimers());

  async function leadFirstIn(
    when: string,
    extra: Partial<{ status: 'NEW' | 'ENROLLED'; optedOut: boolean; course: boolean }> = {},
  ) {
    const l = await makeLead(extra.status ?? 'NEW', {
      courseId: extra.course === false ? undefined : course.id,
      name: 'Rahul Sharma',
    });
    return db.lead.update({
      where: { id: l.id },
      data: { firstInboundAt: ist(when), ...(extra.optedOut && { optedOutAt: new Date() }) },
    });
  }
  const tip = (day: number, sendAt: string, stages: string[] = []) =>
    saveDailyMessage(null, {
      day,
      sendAt,
      templateName: 'class_tip',
      templateLang: 'en',
      params: { '1': 'name', '2': 'course' },
      imageUrl: '',
      filter: { stages },
      isActive: true,
    });
  /**
   * Jobs get run_at from the faked JS clock, but the runner compares it with Postgres's real now():
   * make them due before running them.
   */
  async function runJobs() {
    await db.job.updateMany({ data: { runAt: new Date(0) } });
    return runJobsNow();
  }
  const sentTo = (leadId: string) =>
    db.message.findMany({ where: { leadId, direction: 'OUT', templateName: 'class_tip' } });

  it('sends on the lead’s day N, once, only to leads the filter matches', async () => {
    const due = await leadFirstIn('2026-12-17T09:00'); // day 3 today
    const optedOut = await leadFirstIn('2026-12-17T09:00', { optedOut: true });
    const paid = await leadFirstIn('2026-12-17T09:00', { status: 'ENROLLED' });
    const noCourse = await leadFirstIn('2026-12-17T09:00', { course: false });
    const day2 = await leadFirstIn('2026-12-18T09:00');
    const day4 = await leadFirstIn('2026-12-16T09:00'); // yesterday was their day 3: no catch-up
    await tip(3, '10:00', ['no_join']);

    expect((await runDailyMessages()).queued).toBe(1);
    const { failed } = await runJobs();
    expect(failed).toEqual([]);
    expect(await db.job.findMany({ select: { status: true, lastError: true } })).toEqual([
      { status: 'DONE', lastError: null },
    ]);
    const [m] = await sentTo(due.id);
    expect((m.body as MessageBody).text).toBe(
      'Hi Rahul, a quick tip before your Spoken English class: keep a glass of water nearby.',
    );
    for (const l of [optedOut, paid, noCourse, day2, day4]) expect(await sentTo(l.id)).toEqual([]);

    expect((await runDailyMessages()).queued).toBe(0); // the next run: already sent
    await runJobs();
    expect(await sentTo(due.id)).toHaveLength(1);
  });

  it('day 1 reaches only leads who wrote before its time; later ones wait for the next message', async () => {
    const early = await leadFirstIn('2026-12-19T09:30');
    const late = await leadFirstIn('2026-12-19T10:15');
    await tip(1, '10:00');
    expect((await runDailyMessages()).queued).toBe(1);
    await runJobs();
    expect(await sentTo(early.id)).toHaveLength(1);
    expect(await sentTo(late.id)).toEqual([]);
  });

  it('holds a message whose template is gone, and leaves early or late ones alone', async () => {
    await leadFirstIn('2026-12-19T08:00');
    await tip(1, '10:00');
    await db.dailyMessage.updateMany({ data: { templateName: 'deleted_in_meta' } });
    const res = await runDailyMessages();
    expect(res.queued).toBe(0);
    expect(res.held).toHaveLength(1);
    expect((await db.dailyMessage.findFirstOrThrow()).problem).toMatch(/no longer approved/);

    await db.dailyMessage.deleteMany();
    await tip(1, '11:00'); // later today
    await tip(1, '06:00'); // 4.5 h ago: past the grace period
    expect((await runDailyMessages()).queued).toBe(0);
    vi.setSystemTime(new Date(AT.getTime() + HOUR)); // 11:30 IST
    expect((await runDailyMessages()).queued).toBe(1);
  });
});
