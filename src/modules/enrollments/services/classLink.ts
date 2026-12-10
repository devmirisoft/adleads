import 'server-only';
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { now } from '@/lib/clock';
import { publicAppUrl } from '@/lib/config';
import { db } from '@/lib/db';
import { addDays, istDate, istTime, isoWeekday } from '@/modules/core/utils';

/**
 * The class link a lead is sent: their personal `/j/<enrollmentId>`, which counts the tap and forwards
 * to the batch's link for their stage. Without a public address (local dev, tests) it's the batch link.
 */
export const trackedLink = (enrollmentId: string, batchLink: string) =>
  publicAppUrl ? `${publicAppUrl}/j/${enrollmentId}` : batchLink;

/** Course video `n` (1 = first) as the lead's personal `/j/<enrollmentId>/v/<n>`. Same fallback. */
export const trackedVideoLink = (enrollmentId: string, n: number, videoLink: string) =>
  publicAppUrl ? `${publicAppUrl}/j/${enrollmentId}/v/${n}` : videoLink;

export type Tap = { method: string; userAgent: string | null; staff: boolean };

/**
 * A person tapping the link. Not counted: WhatsApp's link-preview fetch and other bots (no browser
 * "Mozilla/" agent, or a bot name), HEAD probes, and signed-in staff checking a lead's link.
 */
export function isCountedTap({ method, userAgent, staff }: Tap): boolean {
  const ua = userAgent ?? '';
  return (
    method === 'GET' &&
    !staff &&
    ua.includes('Mozilla/') &&
    !/bot|crawl|spider|preview|externalhit/i.test(ua)
  );
}

/** The class link opens this early and stays open this late: audio checks, classes running over. */
export const CLASS_BUFFER_MINUTES = 15;
const BUFFER = CLASS_BUFFER_MINUTES * 60_000;

/**
 * Where a tap goes. `url`: through to the class or video. Otherwise why not: `expired` the trial is
 * over unpaid (they can still pay to rejoin), `not_now` outside class time (`next` = the next class's
 * start), `closed` cancelled, batch over, no link yet, or no such link.
 */
export type LinkAccess =
  { url: string } | { blocked: 'expired' | 'closed' } | { blocked: 'not_now'; next: Date };

const select = {
  status: true,
  trialStart: true,
  trialEnd: true,
  lastLinkDay: true,
  batch: {
    select: {
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      startDate: true,
      endDate: true,
      trialLink: true,
      paidLink: true,
      course: { select: { links: true, linkIntervalDays: true } },
    },
  },
} satisfies Prisma.EnrollmentSelect;
export type LinkEnrollment = Prisma.EnrollmentGetPayload<{ select: typeof select }>;

/**
 * The class on now or next, on a class day from `from` to `to` (dates, inclusive): its `start`, and
 * when its link `opens`/`closes` with the buffer. null when no class is left in that range.
 */
export function nextClass(
  b: { daysOfWeek: number[]; startTime: string; endTime: string },
  from: Date,
  to: Date,
  at: Date,
) {
  const today = istDate(at);
  let day = from > today ? from : today;
  // 8 days: a once-a-week batch whose class today already ended is next on in 7.
  for (let i = 0; i < 8 && day <= to; i++, day = addDays(day, 1)) {
    if (!b.daysOfWeek.includes(isoWeekday(day))) continue;
    const start = istTime(day, b.startTime);
    const closes = new Date(istTime(day, b.endTime).getTime() + BUFFER);
    if (closes >= at) return { start, opens: new Date(start.getTime() - BUFFER), closes };
  }
  return null;
}

/** Live class: the batch's link for their stage, only around class time on their class days. */
export function liveAccess(e: LinkEnrollment, at: Date): LinkAccess {
  if (e.status === 'EXPIRED') return { blocked: 'expired' };
  if (e.status !== 'TRIAL' && e.status !== 'PAID') return { blocked: 'closed' };
  const trial = e.status === 'TRIAL';
  const url = trial ? e.batch.trialLink : e.batch.paidLink;
  if (!url) return { blocked: 'closed' };

  const from = trial && e.trialStart > e.batch.startDate ? e.trialStart : e.batch.startDate;
  const to = trial && e.trialEnd < e.batch.endDate ? e.trialEnd : e.batch.endDate;
  const next = nextClass(e.batch, from, to, at);
  // No class left: a trial is over (time to pay), a paid batch has ended.
  if (!next) return { blocked: trial ? 'expired' : 'closed' };
  return next.opens <= at ? { url } : { blocked: 'not_now', next: next.start };
}

/** How many course videos have gone out: video k+1 on day 1 + k × interval (linkIndexForDay). */
export const videosSent = (lastLinkDay: number, interval: number) =>
  lastLinkDay < 1 ? 0 : Math.floor((lastLinkDay - 1) / interval) + 1;

/** Course video `n`: any time during the trial or batch, but only once it has been sent. */
export function videoAccess(e: LinkEnrollment, n: number, at: Date): LinkAccess {
  if (e.status === 'EXPIRED') return { blocked: 'expired' };
  if (e.status !== 'TRIAL' && e.status !== 'PAID') return { blocked: 'closed' };
  const today = istDate(at);
  if (e.status === 'TRIAL' && today > e.trialEnd) return { blocked: 'expired' };
  if (today > e.batch.endDate) return { blocked: 'closed' };
  const { links, linkIntervalDays } = e.batch.course;
  const sent = Math.min(links.length, videosSent(e.lastLinkDay, linkIntervalDays));
  return n >= 1 && n <= sent ? { url: links[n - 1] } : { blocked: 'closed' };
}

/** Loads the enrollment, decides, and saves a counted tap (with why, when blocked). */
async function open(
  id: string,
  tap: Tap,
  video: number | null,
  decide: (e: LinkEnrollment, at: Date) => LinkAccess,
): Promise<LinkAccess> {
  if (!z.uuid().safeParse(id).success) return { blocked: 'closed' };
  const e = await db.enrollment.findUnique({ where: { id }, select });
  if (!e) return { blocked: 'closed' };
  const access = decide(e, await now());
  if (isCountedTap(tap)) {
    const blocked = 'url' in access ? null : access.blocked;
    await db.linkClick.create({ data: { enrollmentId: id, video, blocked } });
  }
  return access;
}

/** `/j/<id>`: the live class. */
export const openClassLink = (id: string, tap: Tap) => open(id, tap, null, liveAccess);

/** `/j/<id>/v/<n>`: course video `n`, as the URL spells it. */
export function openCourseVideo(id: string, n: string, tap: Tap): Promise<LinkAccess> {
  if (!/^[1-9]\d{0,2}$/.test(n)) return Promise.resolve({ blocked: 'closed' });
  const num = Number(n);
  return open(id, tap, num, (e, at) => videoAccess(e, num, at));
}
