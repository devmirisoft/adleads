import type { MetaReview } from '@/generated/prisma/enums';
import {
  EVERY_UNIT_HOURS,
  EVERY_UNITS,
  FOLLOW_UP_VARS,
  type EveryUnit,
  type FollowUpVar,
} from '../constants';

const PLACEHOLDER = /\{(name|course)\}/g;
const ANY_PLACEHOLDER = /\{(\w*)\}/g;

/**
 * Staff text → Meta template body. Every placeholder gets its own slot, in order ({{1}}, {{2}}…),
 * so a repeated {name} is simply sent twice. `vars[i]` fills slot i + 1.
 */
export function toTemplate(text: string): { body: string; vars: FollowUpVar[] } {
  const vars: FollowUpVar[] = [];
  const body = text.replace(PLACEHOLDER, (_, v: FollowUpVar) => `{{${vars.push(v)}}}`);
  return { body, vars };
}

export const fillText = (text: string, values: Record<FollowUpVar, string>) =>
  text.replace(PLACEHOLDER, (_, v: FollowUpVar) => values[v]);

/** Per-lead values. Never empty: Meta rejects an empty parameter. */
export function leadValues(lead: {
  name: string | null;
  profileName: string | null;
  course: { name: string } | null;
}): Record<FollowUpVar, string> {
  const first = (lead.name ?? lead.profileName ?? '').trim().split(/\s+/)[0];
  return { name: first || 'there', course: lead.course?.name ?? 'our classes' };
}

/**
 * What's wrong with a message, in words staff can act on; null if Meta should take it.
 * Meta rejects unknown placeholders, a body that starts or ends with one, and two in a row.
 */
export function textProblem(text: string): string | null {
  const unknown = [...text.matchAll(ANY_PLACEHOLDER)].find(
    (m) => !(FOLLOW_UP_VARS as readonly string[]).includes(m[1]),
  );
  if (unknown) return `${unknown[0]} isn't a placeholder. Use {name} or {course}.`;
  const t = text.trim();
  if (/^\{(name|course)\}/.test(t))
    return 'Start with a word, not {name} or {course}: Meta rejects it.';
  if (/\{(name|course)\}$/.test(t))
    return 'End with a word or full stop after the last {name} or {course}: Meta rejects it.';
  if (/\{(name|course)\}\s*\{(name|course)\}/.test(t)) {
    return 'Put a word between {name} and {course}: Meta rejects two in a row.';
  }
  return null;
}

/** 48 → { every: 2, unit: 'days' }: the biggest unit that divides evenly. */
export function splitHours(hours: number): { every: number; unit: EveryUnit } {
  const unit = [...EVERY_UNITS].reverse().find((u) => hours % EVERY_UNIT_HOURS[u] === 0) ?? 'hours';
  return { every: hours / EVERY_UNIT_HOURS[unit], unit };
}

/** 48 → "Every 2 days", 24 → "Every day". */
export function everyLabel(hours: number): string {
  const { every, unit } = splitHours(hours);
  const singular = unit.slice(0, -1);
  return every === 1 ? `Every ${singular}` : `Every ${every} ${unit}`;
}

/** 120 → "5 days", 24 → "1 day". */
export function durationLabel(hours: number): string {
  const { every, unit } = splitHours(hours);
  return `${every} ${every === 1 ? unit.slice(0, -1) : unit}`;
}

/** "Every week" for one message; "3 messages over 5 days, then every week" for a sequence. */
export function sequenceLabel(messages: { afterHours: number }[], everyHours: number): string {
  const repeat = everyLabel(everyHours);
  if (messages.length <= 1) return repeat;
  const span = messages.slice(1).reduce((sum, m) => sum + m.afterHours, 0);
  return `${messages.length} messages over ${durationLabel(span)}, then ${repeat.toLowerCase()}`;
}

const HOUR = 3_600_000;

/**
 * The message a lead is due now, or null. `sent` follow-ups so far set their place in the
 * sequence: message 1 at once, each next one its `afterHours` after the previous send, then the
 * last one again every `everyHours`.
 */
export function dueMessage<M extends { afterHours: number }>(
  messages: readonly M[],
  everyHours: number,
  sent: number,
  lastSentAt: Date | null,
  at: Date,
): M | null {
  if (!messages.length) return null;
  if (!sent || !lastSentAt) return messages[0];
  const wait = sent < messages.length ? messages[sent].afterHours : everyHours;
  if (at.getTime() - lastSentAt.getTime() < wait * HOUR) return null;
  return messages[Math.min(sent, messages.length - 1)];
}

const REVIEW_RANK: Record<MetaReview, number> = { APPROVED: 0, PENDING: 1, REJECTED: 2 };

/** The status that needs attention most across a sequence: REJECTED, then PENDING. */
export const worstReview = (messages: { review: MetaReview }[]): MetaReview =>
  messages.reduce<MetaReview>(
    (worst, m) => (REVIEW_RANK[m.review] > REVIEW_RANK[worst] ? m.review : worst),
    'APPROVED',
  );
