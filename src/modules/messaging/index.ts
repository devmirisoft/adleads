// Public API of this module — import from '@/modules/messaging' only.
export type * from './types';
export {
  markInboundRead,
  OutsideWindowError,
  sendApprovedTemplate,
  sendButtons,
  sendList,
  sendTemplate,
  sendText,
  showTyping,
  type SendOptions,
} from './services/send';
export {
  applyStatus,
  hasMessage,
  listMessages,
  listMessagesSince,
  recordInbound,
} from './services/inbound';
export { isWindowOpen } from './services/window';
export { listApprovedTemplates, submitTemplate, templateReview } from './services/templates';
export type { TemplateReview } from '@/lib/whatsapp/client';
export { metaEventKey, parseMetaWebhook } from './services/parseWebhook';
export {
  TEMPLATE_NAMES,
  TEMPLATES,
  type TemplateName,
  type TemplateVars,
} from './constants/templates';
export { buildMetaPayload, type SimulatedInbound } from './utils/metaPayload';
export { sendReply, sendTemplateReply } from './services/actions';
export { ChatBubble } from './components/ChatBubble';
export { ChatThread } from './components/ChatThread';
export type { TemplateOption } from './components/ReplyBox';
export { WhatsAppSimulator } from './components/WhatsAppSimulator';
