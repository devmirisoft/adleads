import 'server-only';
import { z } from 'zod';
import type { DailyMessage } from '@/generated/prisma/client';
import { now } from '@/lib/clock';
import { publicAppUrl } from '@/lib/config';
import { db } from '@/lib/db';
import { enqueueMany } from '@/modules/jobs';
import {
  listApprovedTemplates,
  sendApprovedTemplate,
  type ApprovedTemplate,
} from '@/modules/messaging';
import { buildSend, dueAt, leadDayRange, linkButtonProblem } from '../utils';
import { filterWhere, VALUE_INCLUDE, valuesFor } from './leads';
import { readMessage } from './queries';

// ponytail: leads claimed per message per run. ~5,000 leads reaching one day at once would take
// a few runs; page through them if a day ever gets that big.
const MAX_LEADS_PER_MESSAGE = 1000;

/** Why the cron is holding a message back (shown on its chip); null when it can go out. */
function problemWith(m: ReturnType<typeof readMessage>, templates: ApprovedTemplate[]) {
  const live = templates.find((t) => t.name === m.templateName && t.lang === m.templateLang);
  if (!live) return 'This template is no longer approved in WhatsApp Manager.';
  if (live.unsupported) return live.unsupported;
  const changed =
    live.header !== m.template.header ||
    live.placeholders.join() !== m.template.placeholders.join();
  return changed
    ? 'This template changed in WhatsApp Manager. Open the message and save it again.'
    : linkButtonProblem(live.buttons, m.params, publicAppUrl);
}

/**
 * Every 30 min (cron/nudges): for each active message whose time has come today (up to
 * GRACE_HOURS late), claim the leads it's due to and queue a sendDailyMessage job for each.
 * Due = today is their day N, the filter matches, and they haven't had it. Day 1 only reaches
 * leads who had written by the send time. A day the cron missed is never caught up.
 */
export async function runDailyMessages() {
  const at = await now();
  const due = (await db.dailyMessage.findMany({ where: { isActive: true } })).filter(
    (m) => dueAt(m.sendAt, at).isDue,
  );
  const result = { queued: 0, held: [] as string[], error: undefined as string | undefined };
  if (!due.length) return result; // nothing to check with Meta

  let templates: ApprovedTemplate[];
  try {
    templates = await listApprovedTemplates();
  } catch (e) {
    console.error('[daily] template list failed', e);
    return { ...result, error: 'Couldn’t list templates from Meta' };
  }

  for (const row of due) {
    const m = readMessage(row);
    const problem = problemWith(m, templates);
    if (problem !== m.problem) {
      await db.dailyMessage.update({ where: { id: m.id }, data: { problem } });
    }
    if (problem) {
      result.held.push(m.id);
      continue;
    }
    const { from, to } = leadDayRange(m.day, at);
    const sendTime = dueAt(m.sendAt, at).due;
    const leads = await db.lead.findMany({
      where: {
        AND: [
          filterWhere(m.filter),
          {
            firstInboundAt: m.day === 1 ? { gte: from, lte: sendTime } : { gte: from, lt: to },
            dailySends: { none: { dailyMessageId: m.id } },
          },
        ],
      },
      include: VALUE_INCLUDE,
      orderBy: { firstInboundAt: 'asc' },
      take: MAX_LEADS_PER_MESSAGE,
    });
    // A lead missing a value (no batch yet for {{batch}}) is tried again at the next run today.
    const ready = leads.filter((l) => buildSend(m, valuesFor(l)));
    if (!ready.length) continue;
    const claimed = await db.dailyMessageSend.createManyAndReturn({
      data: ready.map((l) => ({ dailyMessageId: m.id, leadId: l.id })),
      skipDuplicates: true, // a parallel run claimed some: they're theirs
      select: { id: true },
    });
    await enqueueMany(
      'sendDailyMessage',
      claimed.map((c) => ({ sendId: c.id })),
    );
    result.queued += claimed.length;
  }
  return result;
}

/** Pauses a message after a failed send, so one broken template doesn't fail every lead. */
const hold = (m: Pick<DailyMessage, 'id'>, reason: string) =>
  db.dailyMessage.update({ where: { id: m.id }, data: { problem: reason } });

/**
 * Job: send one claimed daily message. A failure isn't retried (Meta may have taken it): the
 * message row shows FAILED in the chat, the lead lands in the inbox, and the message is held until
 * the next cron run checks the template again. Held or switched-off messages give the claim back.
 */
export async function sendDailyMessageJob(payload: unknown): Promise<string | void> {
  const { sendId } = z.object({ sendId: z.uuid() }).parse(payload);
  const send = await db.dailyMessageSend.findUnique({
    where: { id: sendId },
    include: { dailyMessage: true, lead: { include: VALUE_INCLUDE } },
  });
  if (!send) return 'Skipped: the daily message was deleted';
  const m = readMessage(send.dailyMessage);
  if (!m.isActive || m.problem) {
    await db.dailyMessageSend.delete({ where: { id: sendId } });
    return m.problem ? `Held: ${m.problem}` : 'Skipped: the message was switched off';
  }
  const args = buildSend(m, valuesFor(send.lead));
  if (!args) return 'Skipped: a placeholder had no value for this lead';
  try {
    const sent = await sendApprovedTemplate(send.leadId, args, { sentBy: 'cron' });
    if (!sent) return 'Skipped: the lead opted out';
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    await hold(m, `Sending failed (${reason.slice(0, 200)}). It retries at the next run.`);
    return `Failed: ${reason}`;
  }
}
