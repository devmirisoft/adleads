import 'server-only';
import { now } from '@/lib/clock';
import { db } from '@/lib/db';
import { publishInboxChanged } from '@/lib/realtime/client';
import { getSetting } from '@/modules/settings';
import { autoBook, reaskCurrent } from './engine';

const HOUR = 3_600_000;
const HAND_OVER_AFTER_HOURS = 24; // the free-form window closes; only templates after this
/**
 * remindersSent once the lead is handed to staff for silence: no more reminders, and no second flag
 * after staff clear it. Any message from the lead resets remindersSent to 0.
 */
const HANDED_OVER = 100;

/**
 * Every 30 min: leads stuck mid-script get the pending question again at each
 * `nudge_after_hours` mark (default 3 h and 22 h after their last message). A lead who already gave
 * their name is booked at the first mark instead (autoBook: morning batch, trial link follows).
 * After 24 h they stay ASKING (the client doesn't want them dropped) and are flagged for staff, once.
 */
export async function runNudges() {
  const at = await now();
  const marks = await getSetting('nudge_after_hours');
  const stuck = await db.lead.findMany({
    where: {
      status: 'ASKING',
      optedOutAt: null,
      lastInboundAt: { not: null },
      remindersSent: { lt: HANDED_OVER },
    },
  });
  const result = { nudged: 0, booked: 0, handedOver: 0, failed: [] as string[] };
  for (const lead of stuck) {
    const hours = (at.getTime() - lead.lastInboundAt!.getTime()) / HOUR;
    try {
      if (hours >= HAND_OVER_AFTER_HOURS) {
        await db.lead.update({
          where: { id: lead.id },
          data: { needsHuman: true, remindersSent: HANDED_OVER },
        });
        result.handedOver++;
      } else if (lead.remindersSent < marks.length && hours >= marks[lead.remindersSent]) {
        await db.lead.update({
          where: { id: lead.id },
          data: { remindersSent: { increment: 1 } },
        });
        if (lead.remindersSent === 0 && lead.name && (await autoBook(lead))) {
          result.booked++;
        } else {
          await reaskCurrent(lead, { prefix: 'Just checking in!', sentBy: 'cron' });
          result.nudged++;
        }
      }
    } catch (e) {
      result.failed.push(`${lead.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (result.handedOver) await publishInboxChanged();
  return result;
}
