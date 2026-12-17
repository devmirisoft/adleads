import 'server-only';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { MetaReview, Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { AGE_HOURS, LEAD_AGES, LEAD_STAGE_KEYS, type LeadAge } from '@/modules/leads';
import { submitTemplate, templateReview, type TemplateReview } from '@/modules/messaging';
import { EVERY_UNIT_HOURS, EXAMPLE_VALUES } from '../constants';
import { followUpFormSchema, type FollowUpForm } from '../types';
import { toTemplate } from '../utils';

const saveSchema = followUpFormSchema.extend({ stage: z.enum(LEAD_STAGE_KEYS) });
const ageSchema = z.enum(LEAD_AGES);

/** "INVALID_FORMAT" → "invalid format" */
const reasonText = (code?: string) => (code ? code.toLowerCase().replaceAll('_', ' ') : null);

type Review = {
  templateName: string;
  templateId: string;
  review: MetaReview;
  rejectedReason: string | null;
};

/** Send the text to Meta's review under a fresh template name (names can't be reused). */
async function submit(text: string): Promise<Review> {
  const { body, vars } = toTemplate(text);
  const templateName = `follow_up_${randomBytes(6).toString('hex')}`;
  let r: TemplateReview;
  try {
    r = await submitTemplate({
      name: templateName,
      lang: 'en',
      body,
      examples: vars.map((v) => EXAMPLE_VALUES[v]),
    });
  } catch (e) {
    console.error('[followups] template submit failed', e);
    throw new Error(
      `Meta didn't take the message${e instanceof Error ? ` (${e.message})` : ''}. Check the wording and save again. If it keeps failing, ask an admin to check that the WhatsApp token can manage message templates.`,
    );
  }
  return {
    templateName,
    templateId: r.id,
    review: r.status,
    rejectedReason: reasonText(r.reason),
  };
}

/**
 * Tabs that end within 24 h of the first message (3–12 h, 12–24 h): everyone in them wrote in the
 * last 24 h, so their follow-ups go out as plain text and never go to Meta. Imported leads, who
 * haven't written yet, are skipped there.
 */
export const sendsRightAway = (age: LeadAge) => AGE_HOURS[age][1] <= 24;

/** No Meta template. template_name can't be null, so it's left blank. */
const NO_TEMPLATE = { templateName: '', templateId: null };

/** An approved review becomes what leads outside the 24 h window get. */
const goLive = (text: string, r: Pick<Review, 'review' | 'templateName'>) =>
  r.review === 'APPROVED' ? { liveText: text, liveTemplateName: r.templateName } : {};

type MessageRow = {
  id?: string;
  data: Omit<Prisma.FollowUpMessageUncheckedCreateInput, 'followUpId' | 'templateName'> & {
    templateName?: string;
  };
};

/**
 * Add (id null) or edit a follow-up and its messages, in order. A new or changed text goes to Meta
 * first (if Meta refuses it, nothing is saved); a changed text's last approved version keeps
 * sending until the new one is approved. Messages left out of the form are deleted.
 */
export async function saveFollowUp(id: string | null, age: string, input: FollowUpForm) {
  const { messages, stage, every, unit, isActive } = saveSchema.parse(input);
  const fields = { stage, everyHours: every * EVERY_UNIT_HOURS[unit], isActive };
  const current = id
    ? await db.followUp.findUniqueOrThrow({
        where: { id: z.uuid().parse(id) },
        include: { messages: true },
      })
    : null;
  const tab = ageSchema.parse(current?.age ?? age);
  const saved = new Map(current?.messages.map((m) => [m.id, m]));
  if (messages.some((m) => m.id && !saved.has(m.id))) {
    throw new Error(
      'This follow-up was changed by someone else. Close it, open it again and redo your edit.',
    );
  }

  const rows: MessageRow[] = [];
  for (const [i, m] of messages.entries()) {
    const before = m.id ? saved.get(m.id) : undefined;
    const data = {
      position: i + 1,
      afterHours: i === 0 ? 0 : m.every * EVERY_UNIT_HOURS[m.unit],
      text: m.text,
    };
    if (sendsRightAway(tab)) {
      rows.push({ id: before?.id, data: before ? data : { ...data, ...NO_TEMPLATE } });
    } else if (before?.text === m.text) {
      rows.push({ id: before.id, data });
    } else {
      const review = await submit(m.text);
      rows.push({ id: before?.id, data: { ...data, ...review, ...goLive(m.text, review) } });
    }
  }

  return db.$transaction(
    async (tx) => {
      const f = current
        ? await tx.followUp.update({ where: { id: current.id }, data: fields })
        : await tx.followUp.create({ data: { age: tab, ...fields } });
      const keep = rows.flatMap((r) => (r.id ? [r.id] : []));
      await tx.followUpMessage.deleteMany({ where: { followUpId: f.id, id: { notIn: keep } } });
      // Out of the way first, so no new position clashes with one not yet moved.
      await tx.followUpMessage.updateMany({
        where: { followUpId: f.id },
        data: { position: { increment: 1000 } },
      });
      for (const { id: messageId, data } of rows) {
        if (messageId) await tx.followUpMessage.update({ where: { id: messageId }, data });
        else
          await tx.followUpMessage.create({
            data: { templateName: '', ...data, followUpId: f.id },
          });
      }
      return tx.followUp.findUniqueOrThrow({
        where: { id: f.id },
        include: { messages: { orderBy: { position: 'asc' } } },
      });
    },
    { timeout: 15_000 },
  ); // up to ~25 queries over a ~170 ms link
}

export async function setFollowUpActive(id: string, isActive: boolean) {
  await db.followUp.update({ where: { id: z.uuid().parse(id) }, data: { isActive } });
}

// ponytail: the Meta template stays in WhatsApp Manager. Delete it there too if the account nears
// Meta's template limit.
export async function deleteFollowUp(id: string) {
  await db.followUp.delete({ where: { id: z.uuid().parse(id) } });
}

/** Ask Meta about every message still under review. Approved ones start sending to everyone. */
export async function refreshReviews() {
  const pending = await db.followUpMessage.findMany({
    where: { review: 'PENDING', templateId: { not: null } },
  });
  const result = { approved: 0, rejected: 0, failed: [] as string[] };
  for (const m of pending) {
    try {
      const r = await templateReview(m.templateId!);
      if (r.status === 'PENDING') continue;
      const reviewed = { review: r.status, templateName: m.templateName };
      // Only if the text hasn't changed since: a newer submission replaces this one.
      await db.followUpMessage.updateMany({
        where: { id: m.id, templateName: m.templateName },
        data: {
          review: r.status,
          rejectedReason: reasonText(r.reason),
          ...goLive(m.text, reviewed),
        },
      });
      result[r.status === 'APPROVED' ? 'approved' : 'rejected']++;
    } catch (e) {
      result.failed.push(`${m.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}
