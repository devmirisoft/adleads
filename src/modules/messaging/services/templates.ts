import 'server-only';
import { whatsapp, type NewTemplate, type TemplateReview } from '@/lib/whatsapp/client';
import type { ApprovedTemplate } from '../types';
import { toApprovedTemplate } from '../utils/approvedTemplate';

// Templates in the WhatsApp Business Account: follow-ups submit theirs for Meta's review, Daily
// messages list the approved ones. Nothing here reaches a lead: once approved, templates are sent
// through send.ts like every other message.

export const submitTemplate = (t: NewTemplate): Promise<TemplateReview> =>
  whatsapp.createTemplate(t);

export const templateReview = (id: string): Promise<TemplateReview> => whatsapp.getTemplate(id);

/** Every approved template, A to Z, with what Daily messages needs to fill and send it. */
export async function listApprovedTemplates(): Promise<ApprovedTemplate[]> {
  const templates = (await whatsapp.listTemplates()).map(toApprovedTemplate);
  return templates.sort((a, b) => a.name.localeCompare(b.name) || a.lang.localeCompare(b.lang));
}
