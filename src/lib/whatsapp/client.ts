import 'server-only';
import { isWhatsAppLive } from '../config';
import { fakeWhatsApp } from './fake';
import { liveWhatsApp } from './live';
import type { WhatsAppClient } from './types';

// Only @/modules/messaging may import this: send.ts for every message (it checks the 24 h window and
// logs to `messages`), templates.ts for submitting templates to Meta's review (reaches no lead).
export const whatsapp: WhatsAppClient = isWhatsAppLive() ? liveWhatsApp : fakeWhatsApp;

export {
  WhatsAppLimitError,
  type Button,
  type ListRow,
  type MetaTemplate,
  type MetaTemplateComponent,
  type NewTemplate,
  type SendResult,
  type TemplateExtras,
  type TemplateReview,
} from './types';
