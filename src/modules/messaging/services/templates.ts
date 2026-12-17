import 'server-only';
import { whatsapp, type NewTemplate, type TemplateReview } from '@/lib/whatsapp/client';

// Templates written in the app and submitted to Meta's review (follow-ups). Nothing here reaches a
// lead: once approved, they are sent through send.ts like every other message.

export const submitTemplate = (t: NewTemplate): Promise<TemplateReview> =>
  whatsapp.createTemplate(t);

export const templateReview = (id: string): Promise<TemplateReview> => whatsapp.getTemplate(id);
