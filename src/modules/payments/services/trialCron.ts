import 'server-only';
import { now } from '@/lib/clock';
import { paymentLinksAreFake } from '@/lib/config';
import { db } from '@/lib/db';
import { istDate, istHour } from '@/modules/core/utils';
import { expire, firstName, sendClassReminders, sendCourseLinks } from '@/modules/enrollments';
import { sendTemplate } from '@/modules/messaging';
import { getSetting } from '@/modules/settings';
import { needsReview } from './markPaid';
import { requestPayment } from './requestPayment';

export type CronResult = { done: number; failed: string[] };

async function each<T extends { id: string }>(items: T[], run: (item: T) => Promise<unknown>) {
  const result: CronResult = { done: 0, failed: [] };
  for (const item of items) {
    try {
      await run(item);
      result.done++;
    } catch (e) {
      result.failed.push(`${item.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

const HOUR = 3_600_000;
/** Payment links go out between these hours (IST) only. */
const PAY_FROM_HOUR = 9;
const PAY_UNTIL_HOUR = 21;

/** Every 30 min: today's course link for each lead, then any payment link that's due. */
export async function runCourseLinks() {
  const courseLinks = await sendCourseLinks();
  return { courseLinks, paymentLinks: await runPaymentLinks() };
}

/**
 * The first payment link (`trial_payment_reminder`) 24 h after the trial link, then one every
 * `payment_link_interval_days` (counted from the last one, staff's included) until the lead pays,
 * is cancelled or opts out. requestPayment reuses a still-valid link.
 */
export async function runPaymentLinks(): Promise<CronResult> {
  const at = await now();
  const hour = istHour(at);
  if (paymentLinksAreFake() || hour < PAY_FROM_HOUR || hour >= PAY_UNTIL_HOUR) {
    return { done: 0, failed: [] };
  }
  const ago = (hours: number) => new Date(at.getTime() - hours * HOUR);
  const interval = await getSetting('payment_link_interval_days');
  const due = await db.enrollment.findMany({
    where: {
      status: { in: ['TRIAL', 'EXPIRED'] },
      linkSentAt: { lte: ago(24) },
      OR: [{ paymentRequestedAt: null }, { paymentRequestedAt: { lte: ago(interval * 24) } }],
      lead: {
        optedOutAt: null,
        status: { in: ['TRIAL_ACTIVE', 'PAYMENT_PENDING', 'EXPIRED'] },
      },
    },
    select: { id: true },
  });
  return each(due, (e) => requestPayment(e.id, { actor: 'cron' }));
}

/** Daily 09:00 IST: class reminders (first class tomorrow) and the last-day payment reminder. */
export async function runTrialsCron() {
  // Class links are real in any mode. Everything after this carries a Razorpay link.
  const classReminders = await sendClassReminders();
  if (paymentLinksAreFake()) {
    return { classReminders, lastDayReminders: { done: 0, failed: [] } as CronResult };
  }
  const today = istDate(await now());

  const lastDay = await db.enrollment.findMany({
    where: {
      status: 'TRIAL',
      trialEnd: today,
      lead: { status: 'PAYMENT_PENDING', optedOutAt: null },
    },
    include: {
      lead: true,
      payments: {
        where: { status: 'CREATED', method: 'RAZORPAY' },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });
  const lastDayReminders = await each(
    lastDay.filter((e) => e.payments[0]?.razorpayLinkUrl),
    (e) =>
      sendTemplate(
        e.leadId,
        'trial_last_day',
        { name: firstName(e.lead), payUrl: e.payments[0].razorpayLinkUrl! },
        { sentBy: 'cron' },
      ),
  );
  return { classReminders, lastDayReminders };
}

/**
 * Daily 23:30 IST: expire trials whose last day is today or earlier and still unpaid. Payment links
 * keep coming (runPaymentLinks), so they can still pay to re-enroll. While payment links are fake
 * there's none to send: the trial still ends on time, so its seat goes back to the waitlist, and
 * staff are flagged to collect the payment by hand.
 */
export async function expireDueTrials(): Promise<CronResult> {
  const today = istDate(await now());
  const due = await db.enrollment.findMany({
    where: { status: 'TRIAL', trialEnd: { lte: today } },
  });
  const noPaymentLinks = paymentLinksAreFake();
  return each(due, async (e) => {
    await expire(e.id, { actor: 'cron' });
    if (noPaymentLinks) {
      await needsReview(
        e.leadId,
        'trial ended with no payment link sent. Collect the payment, then record a manual payment.',
      );
    }
  });
}
