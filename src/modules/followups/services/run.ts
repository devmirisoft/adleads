import 'server-only';
import type { FollowUp, Prisma } from '@/generated/prisma/client';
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
import { fillText, leadValues, toTemplate } from '../utils';
import { refreshReviews, sendsRightAway } from './rules';

const HOUR = 3_600_000;
const ago = (at: Date, hours: number) => new Date(at.getTime() - hours * HOUR);

const isAge = (v: string): v is LeadAge => (LEAD_AGES as readonly string[]).includes(v);
const isStage = (v: string): v is LeadStage => v in LEAD_STAGES;

/**
 * Leads this rule should message now: in its tab and stage, not opted out, nothing from this rule
 * within its interval, and nothing at all from us in the last MIN_GAP_HOURS. With no approved
 * version yet, or in a tab that never uses Meta, only leads who wrote in the last 24 h (they get
 * plain text).
 */
function dueWhere(f: FollowUp, age: LeadAge, stage: LeadStage, at: Date): Prisma.LeadWhereInput {
  return {
    createdAt: ageRange(age, at),
    status: { in: [...LEAD_STAGES[stage].statuses] },
    optedOutAt: null,
    followUpSends: { none: { followUpId: f.id, sentAt: { gt: ago(at, f.everyHours) } } },
    messages: { none: { direction: 'OUT', createdAt: { gt: ago(at, MIN_GAP_HOURS) } } },
    ...((!f.liveTemplateName || sendsRightAway(age)) && { lastInboundAt: { gt: ago(at, 24) } }),
  };
}

/**
 * Every 30 min (cron/nudges): check Meta's reviews, then, between 9 AM and 9 PM IST, send each due
 * follow-up. Plain text to leads who wrote in the last 24 h, the approved template to the rest.
 * One follow-up per lead per run. The send is recorded before it goes out, so a failure isn't
 * retried until the rule's next interval (the lead lands in the inbox instead).
 */
export async function runFollowUps() {
  const at = await now();
  const reviews = await refreshReviews();
  const result = { reviews, sent: 0, failed: [] as string[] };
  const hour = istHour(at);
  if (hour < SEND_FROM_HOUR || hour >= SEND_UNTIL_HOUR) return result;

  const rules = await db.followUp.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  const messaged = new Set<string>();
  for (const f of rules) {
    if (!isAge(f.age) || !isStage(f.stage)) continue;
    const leads = await db.lead.findMany({
      where: dueWhere(f, f.age, f.stage, at),
      include: { course: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
      take: MAX_SENDS_PER_RUN - result.sent,
    });
    let failures = 0;
    for (const lead of leads) {
      if (result.sent >= MAX_SENDS_PER_RUN || failures >= MAX_FAILURES_PER_RUN) break;
      if (messaged.has(lead.id)) continue;
      const values = leadValues(lead);
      const plain = isWithin24h(lead.lastInboundAt, at);
      try {
        await db.followUpSend.create({ data: { followUpId: f.id, leadId: lead.id, sentAt: at } });
        if (plain) {
          await sendText(lead.id, fillText(f.text, values), { sentBy: 'cron' });
        } else {
          const live = f.liveText!; // dueWhere only lets these through once a version is approved
          await sendApprovedTemplate(
            lead.id,
            {
              name: f.liveTemplateName!,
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
