import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/j/[id]/route';
import { GET as GET_PAY } from '@/app/j/[id]/pay/route';
import { GET as GET_VIDEO } from '@/app/j/[id]/v/[n]/route';
import { formatHour, istTime } from '@/modules/core/utils';
import { clicksByHour, getClassLinkClicks, periodRange } from '@/modules/dashboard';
import { assignSeat, sendNewLink, sendTrialLink } from '@/modules/enrollments';
import { VALUE_INCLUDE, valuesFor } from '@/modules/daily/services/leads';
import { runCourseLinks } from '@/modules/payments';
import {
  isCountedTap,
  liveAccess,
  openCourseVideo,
  videoAccess,
  videosSent,
  type LinkEnrollment,
} from '@/modules/enrollments/services/classLink';
import { db, hasTestDb, makeLead, PAID_LINK, resetDb, seedBasics, TRIAL_LINK } from '../helpers/db';

// As on Vercel: the app knows its public address, so class links go out tracked.
vi.mock('@/lib/config', async (original) => ({
  ...(await original<typeof import('@/lib/config')>()),
  publicAppUrl: 'https://app.test',
}));

/** "2026-11-23T19:30" read as IST. */
const ist = (local: string) => new Date(`${local}:00+05:30`);
// The seeded batch runs Mon–Fri 7–8 PM IST. 23 Nov 2026 is a Monday: mid-class.
const IN_CLASS = ist('2026-11-23T19:30');
const clock = vi.hoisted(() => ({ at: new Date(0) }));
vi.mock('@/lib/clock', async (original) => ({
  ...(await original<typeof import('@/lib/clock')>()),
  now: async () => clock.at,
}));

const CHROME =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const tap = (id: string, { ua = CHROME, cookie = '', method = 'GET' } = {}) =>
  GET(
    new NextRequest(`https://app.test/j/${id}`, { method, headers: { 'user-agent': ua, cookie } }),
    {
      params: Promise.resolve({ id }),
    },
  );
const tapVideo = (id: string, n: string) =>
  GET_VIDEO(
    new NextRequest(`https://app.test/j/${id}/v/${n}`, { headers: { 'user-agent': CHROME } }),
    { params: Promise.resolve({ id, n }) },
  );
const tapPay = (id: string) =>
  GET_PAY(new NextRequest(`https://app.test/j/${id}/pay`, { headers: { 'user-agent': CHROME } }), {
    params: Promise.resolve({ id }),
  });

describe('istTime', () => {
  it('is the instant of an IST wall-clock time on a date', () => {
    expect(istTime(new Date('2026-11-23'), '19:00').toISOString()).toBe('2026-11-23T13:30:00.000Z');
    expect(istTime(new Date('2026-11-23'), '00:15').toISOString()).toBe('2026-11-22T18:45:00.000Z');
  });
});

describe('who gets through, and when', () => {
  const day = (ymd: string) => new Date(ymd);
  // Mon, Wed, Fri 1–2 PM IST, Nov–Dec. Trial Mon 23 – Fri 27 Nov.
  const enrollment = (over: Partial<LinkEnrollment> = {}, batch = {}): LinkEnrollment => ({
    status: 'TRIAL',
    trialStart: day('2026-11-23'),
    trialEnd: day('2026-11-27'),
    lastLinkDay: 0,
    ...over,
    batch: {
      daysOfWeek: [1, 3, 5],
      startTime: '13:00',
      endTime: '14:00',
      startDate: day('2026-11-01'),
      endDate: day('2026-12-31'),
      trialLink: 'https://trial',
      paidLink: 'https://paid',
      course: { links: ['https://v/1', 'https://v/2', 'https://v/3'], linkIntervalDays: 1 },
      ...batch,
    },
  });
  const live = (at: string, over?: Partial<LinkEnrollment>, batch?: object) =>
    liveAccess(enrollment(over, batch), ist(at));
  const notUntil = (local: string) => ({ blocked: 'not_now', next: ist(local) });

  it('opens 15 minutes before class and stays open until 15 minutes after', () => {
    expect(live('2026-11-23T12:44')).toEqual(notUntil('2026-11-23T13:00'));
    for (const at of ['12:45', '13:00', '13:30', '14:00', '14:15']) {
      expect(live(`2026-11-23T${at}`)).toEqual({ url: 'https://trial' });
    }
    expect(live('2026-11-23T14:16')).toEqual(notUntil('2026-11-25T13:00'));
  });

  it('is closed on days without class, and before the trial starts', () => {
    expect(live('2026-11-24T13:30')).toEqual(notUntil('2026-11-25T13:00')); // Tuesday
    expect(live('2026-11-23T13:30', { trialStart: day('2026-11-25') })).toEqual(
      notUntil('2026-11-25T13:00'),
    );
    // Booked before the batch begins: from the batch's first class.
    expect(
      live('2026-10-26T13:30', { trialStart: day('2026-10-26') }, { startDate: day('2026-11-02') }),
    ).toEqual(notUntil('2026-11-02T13:00'));
  });

  it('a trial with no class left is over, even before the nightly expiry runs', () => {
    expect(live('2026-11-27T13:30')).toEqual({ url: 'https://trial' }); // last day, in class
    expect(live('2026-11-27T14:16')).toEqual({ blocked: 'expired' });
    expect(live('2026-11-30T13:30')).toEqual({ blocked: 'expired' });
  });

  it('paid: the paid link at class time, until the batch ends', () => {
    expect(live('2026-12-02T13:30', { status: 'PAID' })).toEqual({ url: 'https://paid' });
    expect(live('2026-12-30T14:16', { status: 'PAID' })).toEqual({ blocked: 'closed' }); // last class over
    expect(live('2027-01-04T13:30', { status: 'PAID' })).toEqual({ blocked: 'closed' });
  });

  it('expired, cancelled, or no link on the batch', () => {
    expect(live('2026-11-23T13:30', { status: 'EXPIRED' })).toEqual({ blocked: 'expired' });
    expect(live('2026-11-23T13:30', { status: 'CANCELLED' })).toEqual({ blocked: 'closed' });
    expect(live('2026-11-23T13:30', {}, { trialLink: null })).toEqual({ blocked: 'closed' });
  });

  it('counts the videos already sent', () => {
    expect([0, 1, 3].map((d) => videosSent(d, 1))).toEqual([0, 1, 3]);
    expect([1, 3, 5].map((d) => videosSent(d, 2))).toEqual([1, 2, 3]);
  });

  it('a video opens any time, but only once sent and while the trial or batch lasts', () => {
    const video = (n: number, at: string, over?: Partial<LinkEnrollment>) =>
      videoAccess(enrollment({ lastLinkDay: 2, ...over }), n, ist(at));
    expect(video(1, '2026-11-24T03:00')).toEqual({ url: 'https://v/1' });
    expect(video(2, '2026-11-24T23:00')).toEqual({ url: 'https://v/2' });
    expect(video(3, '2026-11-24T10:00')).toEqual({ blocked: 'closed' }); // not sent yet
    expect(video(1, '2026-11-24T10:00', { lastLinkDay: 0 })).toEqual({ blocked: 'closed' });
    expect(video(1, '2026-11-28T10:00')).toEqual({ blocked: 'expired' }); // trial over
    expect(video(1, '2026-11-24T10:00', { status: 'EXPIRED' })).toEqual({ blocked: 'expired' });
    expect(video(1, '2026-12-20T10:00', { status: 'PAID' })).toEqual({ url: 'https://v/1' });
    expect(video(1, '2027-01-01T10:00', { status: 'PAID' })).toEqual({ blocked: 'closed' });
  });

  it('a malformed video number goes nowhere', async () => {
    const t = { method: 'GET', userAgent: CHROME, staff: false };
    for (const n of ['0', '-1', 'abc', '1.5', '1000']) {
      expect(await openCourseVideo('3f1c2a9e-7b4d-4c8e-9f0a-1b2c3d4e5f60', n, t)).toEqual({
        blocked: 'closed',
      });
    }
  });
});

describe('which taps count', () => {
  const t = (over: Partial<Parameters<typeof isCountedTap>[0]>) =>
    isCountedTap({ method: 'GET', userAgent: CHROME, staff: false, ...over });

  it('a person in a browser counts; previews, bots, HEAD probes and staff do not', () => {
    expect(t({})).toBe(true);
    expect(t({ userAgent: 'WhatsApp/2.23.20.0 A' })).toBe(false);
    expect(
      t({ userAgent: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' }),
    ).toBe(false);
    expect(t({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(false);
    expect(t({ userAgent: null })).toBe(false);
    expect(t({ method: 'HEAD' })).toBe(false);
    expect(t({ staff: true })).toBe(false);
  });
});

describe('clicks by IST hour', () => {
  it('counts a lead once per hour per day', () => {
    const at = (iso: string, enrollmentId = 'a') => ({ enrollmentId, clickedAt: new Date(iso) });
    const hours = clicksByHour([
      at('2026-11-24T13:35:00Z'), // 7:05 PM IST
      at('2026-11-24T13:50:00Z'), // 7:20 PM, same lead, same hour: not again
      at('2026-11-25T13:40:00Z'), // 7 PM the next day: counts
      at('2026-11-24T13:45:00Z', 'b'), // another lead
      at('2026-11-24T18:40:00Z'), // 12:10 AM IST on the 25th
    ]);
    expect(hours[19]).toBe(3);
    expect(hours[0]).toBe(1);
    expect(hours.reduce((a, b) => a + b)).toBe(4);
  });

  it('labels hours', () => {
    expect([0, 9, 12, 19].map(formatHour)).toEqual(['12 AM', '9 AM', '12 PM', '7 PM']);
  });
});

describe('insights period', () => {
  const today = new Date('2026-11-25'); // the IST date, as UTC midnight
  const end = '2026-11-25';

  it.each([
    [undefined, null],
    ['1w', { from: '2026-11-19', to: end }],
    ['1m', { from: '2026-10-26', to: end }],
    ['3m', { from: '2026-08-26', to: end }],
    ['6m', { from: '2026-05-26', to: end }],
    ['12m', { from: '2025-11-26', to: end }],
    ['made-up', null],
  ])('%s', (period, want) => {
    expect(periodRange(period, undefined, undefined, today)).toEqual(want);
  });

  it('custom uses the picked dates, drops malformed ones, and is all time until one is picked', () => {
    expect(periodRange('custom', '2026-11-01', '2026-11-10', today)).toEqual({
      from: '2026-11-01',
      to: '2026-11-10',
    });
    expect(periodRange('custom', '2026-11-01', undefined, today)).toEqual({
      from: '2026-11-01',
      to: end,
    });
    expect(periodRange('custom', undefined, undefined, today)).toBeNull();
    expect(periodRange('custom', "1' OR 1=1", '25/11/2026', today)).toBeNull();
  });
});

describe.skipIf(!hasTestDb)('tracked class links', () => {
  beforeEach(async () => {
    clock.at = IN_CLASS;
    await resetDb();
  });

  async function trial() {
    const { batch } = await seedBasics();
    const lead = await makeLead('QUALIFIED');
    const res = await assignSeat(lead.id, batch.id, { actor: 'test' });
    if (res.result !== 'trial') throw new Error('expected a seat');
    return { lead, batch, enrollmentId: res.enrollmentId };
  }
  const outgoing = (leadId: string) =>
    db.message
      .findMany({ where: { leadId, direction: 'OUT' } })
      .then((rows) => rows.map((m) => JSON.stringify(m.body)));
  const personal = (enrollmentId: string) => `https://app.test/j/${enrollmentId}`;

  it('sends and stores the personal link instead of the Zoom link', async () => {
    const { lead, enrollmentId } = await trial();
    await sendTrialLink(enrollmentId);

    const [sent] = await outgoing(lead.id);
    expect(sent).toContain(personal(enrollmentId));
    expect(sent).not.toContain(TRIAL_LINK);
    const e = await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } });
    expect(e.zoomJoinUrl).toBe(personal(enrollmentId));
  });

  it('a tap forwards to the link for their stage; only real taps are saved', async () => {
    const { enrollmentId } = await trial();
    const res = await tap(enrollmentId);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(TRIAL_LINK);

    for (const extra of [
      { ua: 'WhatsApp/2.23.20.0 A' },
      { method: 'HEAD' },
      { cookie: 'authjs.session-token=x' },
    ]) {
      expect((await tap(enrollmentId, extra)).headers.get('location')).toBe(TRIAL_LINK);
    }
    expect(await db.linkClick.count()).toBe(1);

    await db.enrollment.update({ where: { id: enrollmentId }, data: { status: 'PAID' } });
    clock.at = ist('2026-11-24T19:30'); // next day: today's one tap is used up
    expect((await tap(enrollmentId)).headers.get('location')).toBe(PAID_LINK);
    expect(await db.linkClick.count()).toBe(2);
  });

  it('a class or video link opens once per IST day; later taps that day go to our chat', async () => {
    const { enrollmentId, batch } = await trial();
    await db.course.update({
      where: { id: batch.courseId },
      data: { links: ['https://v.example/1'] },
    });
    await db.enrollment.update({ where: { id: enrollmentId }, data: { lastLinkDay: 1 } });
    const chat = /^https:\/\/(wa\.me\/|app\.test\/contact$)/;

    await tap(enrollmentId, { ua: 'WhatsApp/2.23.20.0 A' }); // the preview doesn't use it up
    expect((await tap(enrollmentId)).headers.get('location')).toBe(TRIAL_LINK);
    expect((await tap(enrollmentId)).headers.get('location')).toMatch(chat);
    expect((await tapVideo(enrollmentId, '1')).headers.get('location')).toBe('https://v.example/1');
    expect((await tapVideo(enrollmentId, '1')).headers.get('location')).toMatch(chat);

    clock.at = ist('2026-11-24T19:30');
    expect((await tap(enrollmentId)).headers.get('location')).toBe(TRIAL_LINK);
    expect(
      await db.linkClick.findMany({
        select: { video: true, blocked: true },
        orderBy: { id: 'asc' },
      }),
    ).toEqual([
      { video: null, blocked: null },
      { video: null, blocked: 'used' },
      { video: 1, blocked: null },
      { video: 1, blocked: 'used' },
      { video: null, blocked: null },
    ]);
  });

  it('after the trial ends it goes to paying; a made-up id goes to us and saves nothing', async () => {
    const { enrollmentId } = await trial();
    await db.enrollment.update({ where: { id: enrollmentId }, data: { status: 'EXPIRED' } });

    // No payment link of theirs to reuse: the pricing section.
    expect((await tap(enrollmentId)).headers.get('location')).toBe('https://app.test/#pricing');
    for (const id of ['not-an-id', '3f1c2a9e-7b4d-4c8e-9f0a-1b2c3d4e5f60']) {
      const res = await tap(id);
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toMatch(/^https:\/\/(wa\.me\/|app\.test\/contact$)/);
    }
    // Only the real enrollment's tap is saved, marked as blocked.
    expect(await db.linkClick.findMany({ select: { blocked: true } })).toEqual([
      { blocked: 'expired' },
    ]);
    expect((await getClassLinkClicks(null)).people).toEqual([]);
  });

  it('outside class time it shows when the next class is', async () => {
    const { enrollmentId } = await trial();
    clock.at = ist('2026-11-23T20:16'); // just after Monday's class
    const location = new URL((await tap(enrollmentId)).headers.get('location')!);
    expect(location.pathname).toBe(`/j/${enrollmentId}/next`);
    expect(location.searchParams.get('at')).toBe(ist('2026-11-24T19:00').toISOString());
  });

  it('course videos go out as personal links', async () => {
    const { lead, enrollmentId, batch } = await trial();
    await db.course.update({
      where: { id: batch.courseId },
      data: { links: ['https://v.example/1'] },
    });
    expect((await runCourseLinks()).courseLinks).toBe(1); // day 1 of the trial, 7:30 PM
    const jobs = await db.job.findMany({ where: { type: 'sendMessage' } });
    expect(jobs.map((j) => j.payload)).toContainEqual(
      expect.objectContaining({
        leadId: lead.id,
        template: 'course_link',
        vars: expect.objectContaining({ link: `https://app.test/j/${enrollmentId}/v/1` }),
      }),
    );
  });

  it('course videos open once sent, and never after the trial', async () => {
    const { enrollmentId, batch } = await trial();
    await db.course.update({
      where: { id: batch.courseId },
      data: { links: ['https://v.example/1', 'https://v.example/2'] },
    });
    await db.enrollment.update({ where: { id: enrollmentId }, data: { lastLinkDay: 1 } });

    expect((await tapVideo(enrollmentId, '1')).headers.get('location')).toBe('https://v.example/1');
    expect((await tapVideo(enrollmentId, '2')).headers.get('location')).toMatch(
      /^https:\/\/(wa\.me\/|app\.test\/contact$)/,
    );
    await db.enrollment.update({ where: { id: enrollmentId }, data: { status: 'EXPIRED' } });
    expect((await tapVideo(enrollmentId, '1')).headers.get('location')).toBe(
      'https://app.test/#pricing',
    );
    expect(
      await db.linkClick.findMany({
        select: { video: true, blocked: true },
        orderBy: { id: 'asc' },
      }),
    ).toEqual([
      { video: 1, blocked: null },
      { video: 2, blocked: 'closed' },
      { video: 1, blocked: 'expired' },
    ]);
  });

  it('daily messages send personal class and payment links, by stage', async () => {
    const { lead, enrollmentId } = await trial();
    const links = async () => {
      const row = await db.lead.findUniqueOrThrow({
        where: { id: lead.id },
        include: VALUE_INCLUDE,
      });
      const { class_link, payment_link } = valuesFor(row);
      return { class_link, payment_link };
    };
    const set = (status: 'EXPIRED' | 'PAID' | 'CANCELLED') =>
      db.enrollment.update({ where: { id: enrollmentId }, data: { status } });
    const classLink = personal(enrollmentId);
    const payLink = `${classLink}/pay`;
    expect(await links()).toEqual({}); // neither has been sent or created yet

    await db.enrollment.update({ where: { id: enrollmentId }, data: { zoomJoinUrl: TRIAL_LINK } });
    await db.payment.create({
      data: {
        enrollmentId,
        amountPaise: 299_900,
        method: 'RAZORPAY',
        status: 'CREATED',
        razorpayLinkUrl: 'https://rzp.example/abc',
      },
    });
    expect(await links()).toEqual({ class_link: classLink, payment_link: payLink });
    await set('EXPIRED');
    expect(await links()).toEqual({ payment_link: payLink });
    await set('PAID');
    expect(await links()).toEqual({ class_link: classLink });
    await set('CANCELLED');
    expect(await links()).toEqual({});
  });

  it('a payment link tap opens their Razorpay link until they pay, and isn’t a class tap', async () => {
    const { enrollmentId } = await trial();
    const goesTo = async () => (await tapPay(enrollmentId)).headers.get('location');
    expect(await goesTo()).toBe('https://app.test/#pricing'); // no open link
    await db.payment.create({
      data: {
        enrollmentId,
        amountPaise: 299_900,
        method: 'RAZORPAY',
        status: 'CREATED',
        razorpayLinkUrl: 'https://rzp.example/abc',
      },
    });
    expect(await goesTo()).toBe('https://rzp.example/abc');
    await db.enrollment.update({ where: { id: enrollmentId }, data: { status: 'PAID' } });
    expect(await goesTo()).toMatch(/^https:\/\/(wa\.me\/|app\.test\/contact$)/);
    expect(
      await db.linkClick.findMany({
        select: { video: true, blocked: true },
        orderBy: { id: 'asc' },
      }),
    ).toEqual([
      { video: 0, blocked: null },
      { video: 0, blocked: null },
      { video: 0, blocked: 'closed' },
    ]);
    expect((await getClassLinkClicks(null)).people).toEqual([]);
  });

  it('a new batch link needs no message: the personal link already forwards to it', async () => {
    const { lead, batch, enrollmentId } = await trial();
    await sendTrialLink(enrollmentId);
    const before = (await outgoing(lead.id)).length;

    const NEW = 'https://zoom.example/j/new-trial';
    await db.batch.update({ where: { id: batch.id }, data: { trialLink: NEW } });
    await sendNewLink(enrollmentId, 'trial');

    expect(await outgoing(lead.id)).toHaveLength(before);
    expect((await tap(enrollmentId)).headers.get('location')).toBe(NEW);
  });

  it('the dashboard shows when and who', async () => {
    const { lead, enrollmentId } = await trial();
    await db.linkClick.createMany({
      data: [
        { enrollmentId, clickedAt: new Date('2026-11-24T13:35:00Z') },
        { enrollmentId, clickedAt: new Date('2026-11-24T13:50:00Z') },
      ],
    });

    const { byHour, people } = await getClassLinkClicks({ from: '2026-11-24', to: '2026-11-24' });
    expect(byHour[19]).toBe(1);
    expect((await getClassLinkClicks({ from: '2026-11-25', to: '2026-11-25' })).byHour[19]).toBe(0);
    expect((await getClassLinkClicks(null)).byHour[19]).toBe(1); // all time
    expect(people).toEqual([
      expect.objectContaining({
        leadId: lead.id,
        clicks: 2,
        lastClickAt: new Date('2026-11-24T13:50:00Z'),
      }),
    ]);
  });
});
