import 'server-only';
import { now } from '@/lib/clock';
import { db } from '@/lib/db';
import { trackedVideoLink } from '@/lib/leadLinks';
import { z } from 'zod';
import { ALL_DAY_START, formatTime, istDate, istHour } from '@/modules/core/utils';
import { enqueue } from '@/modules/jobs';
import { firstName } from './sendTrialLink';

const DAY = 86_400_000;
/** No course links before this hour (IST), so nobody gets one at midnight. */
const LINKS_FROM_HOUR = 8;

/** courses.link_template, as the course form saves it (batches' linkTemplateSchema). */
const storedTemplate = z.object({
  name: z.string(),
  lang: z.string(),
  named: z.boolean(),
  body: z.string(),
  placeholders: z.array(z.string()),
  params: z.record(z.string(), z.string()),
});

/**
 * The course's chosen template filled for one lead, or null to send the built-in course_link:
 * no template chosen, or a {{…}} with no value for them (Meta refuses an empty one, e.g. class time
 * for an all-day batch).
 */
// ponytail: a template edited or deleted in WhatsApp Manager after it was picked fails at Meta
// (FAILED in the chat thread); check it against the live list here if that happens often.
export function approvedSend(stored: unknown, values: Record<string, string>) {
  const t = storedTemplate.safeParse(stored);
  if (!t.success) return null;
  const { name, lang, named, body, placeholders, params } = t.data;
  const filled = placeholders.map((p) => values[params[p]]?.trim() ?? '');
  if (filled.some((v) => !v)) return null;
  const byKey = Object.fromEntries(placeholders.map((p, i) => [p, filled[i]]));
  return {
    name,
    lang,
    params: filled,
    ...(named && { paramNames: placeholders }),
    text: body.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, key: string) => byKey[key] ?? whole),
  };
}

/**
 * Which link (0-based) is due on `day` (trial start = day 1): link k goes out on day 1 + k × interval.
 * null when nothing is due that day or the links have run out.
 */
export function linkIndexForDay(day: number, count: number, interval: number): number | null {
  if (day < 1 || (day - 1) % interval !== 0) return null;
  const k = (day - 1) / interval;
  return k < count ? k : null;
}

/**
 * Every 30 min (nudges cron): queue today's course link for each live enrollment, each on its own
 * schedule from its trial start. `lastLinkDay` makes a re-run (or an overlapping run) queue nothing.
 * Returns how many were queued.
 */
// ponytail: a day the cron never runs skips that day's link; catch up from lastLinkDay if that's ever seen.
// Loads every live enrollment with links each run; page it if that ever reaches the thousands.
export async function sendCourseLinks(): Promise<number> {
  const at = await now();
  if (istHour(at) < LINKS_FROM_HOUR) return 0;
  const today = istDate(at);
  const live = await db.enrollment.findMany({
    where: {
      status: { in: ['TRIAL', 'PAID'] },
      lead: { optedOutAt: null },
      // Video links stop opening once the batch has ended (videoAccess), so stop sending them too.
      batch: { endDate: { gte: today }, course: { links: { isEmpty: false } } },
    },
    include: { lead: true, batch: { include: { course: true } } },
  });

  let queued = 0;
  for (const e of live) {
    const { links, linkIntervalDays, name: course } = e.batch.course;
    const day = Math.round((today.getTime() - e.trialStart.getTime()) / DAY) + 1;
    const k = linkIndexForDay(day, links.length, linkIntervalDays);
    if (k === null || e.lastLinkDay >= day) continue;

    const name = firstName(e.lead);
    const link = trackedVideoLink(e.id, k + 1, links[k]);
    const approved = approvedSend(e.batch.course.linkTemplate, {
      name,
      course,
      batch: e.batch.name,
      class_time: e.batch.startTime === ALL_DAY_START ? '' : formatTime(e.batch.startTime),
      video_number: String(k + 1),
      video_link: link,
    });
    const claimed = await db.$transaction(async (tx) => {
      const { count } = await tx.enrollment.updateMany({
        where: { id: e.id, lastLinkDay: { lt: day } },
        data: { lastLinkDay: day },
      });
      if (count === 0) return false; // another run got here first
      await enqueue(
        'sendMessage',
        approved
          ? { leadId: e.leadId, approved }
          : {
              leadId: e.leadId,
              template: 'course_link',
              vars: { name, course, number: String(k + 1), link },
            },
        { tx },
      );
      return true;
    });
    if (claimed) queued++;
  }
  return queued;
}
