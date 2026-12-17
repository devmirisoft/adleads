import 'server-only';
import type { FollowUp, FollowUpMessage, Prisma } from '@/generated/prisma/client';
import { now } from '@/lib/clock';
import { db } from '@/lib/db';
import { istHour, isWithin24h } from '@/modules/core/utils';
import { ageRange, LEAD_AGES, LEAD_STAGES, type LeadAge, type LeadStage } from '@/modules/leads';
import { sendApprovedTemplate, sendText } from '@/modules/messaging';
import {
  MAX_FAILURES_PER_RUN,
  MAX_SENDS_PER_RUN,
  MIN_GAP_HOURS,
  SEND_FROM_HOUR,
  SEND_UNTIL_HOUR,
} from '../constants';
import { dueMessage, fillText, leadValues, toTemplate } from '../utils';
import { refreshReviews, sendsRightAway } from './rules';

const HOUR = 3_600_000;
const ago = (at: Date, hours: number) => new Date(at.getTime() - hours * HOUR);

const isAge = (v: string): v is LeadAge => (LEAD_AGES as readonly string[]).includes(v);
const isStage = (v: string): v is LeadStage => v in LEAD_STAGES;

type Rule = FollowUp & { messages: FollowUpMessage[] };

/**
 * Leads who may be due a message from this rule: in its tab and stage, not opted out, nothing from
 * this rule within its shortest wait, and nothing at all from us in the last MIN_GAP_HOURS. With
 * no approved message yet, or in a tab that never uses Meta, only leads who wrote in the last 24 h
 * (they get plain text). dueMessage() decides per lead.
 */
function candidatesWhere(f: Rule, age: LeadAge, stage: LeadStage, at: Date): Prisma.LeadWhereInput {
  const shortest = Math.min(...f.messages.slice(1).map((m) => m.afterHours), f.everyHours);
  const noTemplate = sendsRightAway(age) || !f.messages.some((m) => m.liveTemplateName);
  return {
    createdAt: ageRange(age, at),
    status: { in: [...LEAD_STAGES[stage].statuses] },
    optedOutAt: null,
    followUpSends: { none: { followUpId: f.id, sentAt: { gt: ago(at, shortest) } } },
    messages: { none: { direction: 'OUT', createdAt: { gt: ago(at, MIN_GAP_HOURS) } } },
    ...(noTemplate && { lastInboundAt: { gt: ago(at, 24) } }),
  };
}

/**
 * Every 30 min (cron/nudges): check Meta's reviews, then, between 9 AM and 9 PM IST, send each lead
 * the message they're due from each rule's sequence. Plain text to leads who wrote in the last
 * 24 h, that message's approved template to the rest; a message not approved yet holds their
 * sequence. One follow-up per lead per run. The send is recorded before it goes out, so a failure
 * isn't retried until the next message is due (the lead lands in the inbox instead).
 */
export async function runFollowUps() {
  const at = await now();
  const reviews = await refreshReviews();
  const result = { reviews, sent: 0, failed: [] as string[] };
  const hour = istHour(at);
  if (hour < SEND_FROM_HOUR || hour >= SEND_UNTIL_HOUR) return result;

  const rules = await db.followUp.findMany({
    where: { isActive: true },
    include: { messages: { orderBy: { position: 'asc' } } },
    orderBy: { createdAt: 'asc' },
  });
  const messaged = new Set<string>();
  for (const f of rules) {
    if (!isAge(f.age) || !isStage(f.stage) || !f.messages.length) continue;
    const mine = { where: { followUpId: f.id } };
    // ponytail: loads every candidate in the tab (no take: who's due is decided per lead below).
    // Page through them if a tab grows past ~10k leads.
    const leads = await db.lead.findMany({
      where: candidatesWhere(f, f.age, f.stage, at),
      include: {
        course: { select: { name: true } },
        followUpSends: { ...mine, orderBy: { sentAt: 'desc' }, take: 1, select: { sentAt: true } },
        _count: { select: { followUpSends: mine } },
      },
      orderBy: { createdAt: 'asc' },
    });
    let failures = 0;
    for (const lead of leads) {
      if (result.sent >= MAX_SENDS_PER_RUN || failures >= MAX_FAILURES_PER_RUN) break;
      if (messaged.has(lead.id)) continue;
      const last = lead.followUpSends[0]?.sentAt ?? null;
      const m = dueMessage(f.messages, f.everyHours, lead._count.followUpSends, last, at);
      if (!m) continue;
      const plain = isWithin24h(lead.lastInboundAt, at);
      if (!plain && !m.liveTemplateName) continue; // not approved yet: their sequence waits
      const values = leadValues(lead);
      try {
        await db.followUpSend.create({ data: { followUpId: f.id, leadId: lead.id, sentAt: at } });
        if (plain) {
          await sendText(lead.id, fillText(m.text, values), { sentBy: 'cron' });
        } else {
          const live = m.liveText!;
          await sendApprovedTemplate(
            lead.id,
            {
              name: m.liveTemplateName!,
              params: toTemplate(live).vars.map((v) => values[v]),
              text: fillText(live, values),
            },
            { sentBy: 'cron' },
          );
        }
        messaged.add(lead.id);
        result.sent++;
      } catch (e) {
        failures++;
        result.failed.push(`${f.id}/${lead.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (result.sent >= MAX_SENDS_PER_RUN) break;
  }
  return result;
}
