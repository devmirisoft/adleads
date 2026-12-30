import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { publicAppUrl } from '@/lib/config';
import { db } from '@/lib/db';
import { uploadPublicImage } from '@/lib/storage';
import { LEAD_STAGES } from '@/modules/leads';
import { listApprovedTemplates, type ApprovedTemplate } from '@/modules/messaging';
import { MAX_DAY } from '../constants';
import { dailyMessageSchema, type DailyMessageInput } from '../types';
import { linkButtonProblem } from '../utils';

async function approvedTemplate(name: string, lang: string): Promise<ApprovedTemplate> {
  let templates: ApprovedTemplate[];
  try {
    templates = await listApprovedTemplates();
  } catch (e) {
    console.error('[daily] template list failed', e);
    throw new Error('Couldn’t reach WhatsApp to check the template. Try again in a minute.');
  }
  const t = templates.find((x) => x.name === name && x.lang === lang);
  if (!t) throw new Error(`“${name}” isn’t an approved template any more. Choose another one.`);
  if (t.unsupported) throw new Error(t.unsupported);
  return t;
}

/**
 * Creates (no id) or updates a daily message. The template is checked with Meta and a copy kept,
 * so the board and the cron don't need Meta to show or fill it. Saving clears any problem.
 */
export async function saveDailyMessage(id: string | null, input: DailyMessageInput) {
  const v = dailyMessageSchema.parse(input);
  if (v.filter.stages.some((s) => !(s in LEAD_STAGES))) throw new Error('Unknown lead stage.');
  const t = await approvedTemplate(v.templateName, v.templateLang);
  const missing = t.placeholders.find((p) => !v.params[p]);
  if (missing) throw new Error(`Choose what fills {{${missing}}}.`);
  const badButton = linkButtonProblem(t.buttons, v.params, publicAppUrl);
  if (badButton) throw new Error(badButton);
  if (t.header === 'IMAGE' && !v.imageUrl) {
    throw new Error('This template has an image at the top: upload one or paste a link.');
  }
  const data = {
    day: v.day,
    sendAt: v.sendAt,
    templateName: t.name,
    templateLang: t.lang,
    template: t as unknown as Prisma.InputJsonObject,
    params: Object.fromEntries(t.placeholders.map((p) => [p, v.params[p]])),
    imageUrl: t.header === 'IMAGE' ? v.imageUrl : null,
    filter: v.filter,
    isActive: v.isActive,
    problem: null,
  };
  if (id) await db.dailyMessage.update({ where: { id }, data });
  else await db.dailyMessage.create({ data });
}

/** Drag a message to another day. Leads already sent it don't get it again. */
export async function moveDailyMessage(id: string, day: number) {
  if (!Number.isInteger(day) || day < 1 || day > MAX_DAY)
    throw new Error(`Days run from 1 to ${MAX_DAY}.`);
  await db.dailyMessage.update({ where: { id }, data: { day } });
}

export async function deleteDailyMessage(id: string) {
  await db.dailyMessage.delete({ where: { id } });
}

export async function uploadDailyImage(form: FormData): Promise<string> {
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) throw new Error('Choose an image to upload.');
  return uploadPublicImage(file);
}
