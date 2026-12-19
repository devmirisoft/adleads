import { randomUUID } from 'node:crypto';
import {
  checkButtons,
  checkList,
  checkNewTemplate,
  checkTemplate,
  checkText,
  type MetaTemplate,
  type WhatsAppClient,
} from './types';

// No network: enforces the real limits and hands back a message id.
// send.ts logs every message to the DB, which is what /dev/whatsapp renders.
const sent = () => Promise.resolve({ waMessageId: `wamid.fake.${randomUUID()}` });

/** What a WhatsApp Business Account might hold: one of each kind Daily messages supports, and one it doesn't. */
const SAMPLE_TEMPLATES: MetaTemplate[] = [
  {
    name: 'class_tip',
    language: 'en',
    category: 'UTILITY',
    parameterFormat: 'POSITIONAL',
    components: [
      {
        type: 'BODY',
        text: 'Hi {{1}}, a quick tip before your {{2}} class: keep a glass of water nearby.',
      },
    ],
  },
  {
    name: 'weekly_poster',
    language: 'en',
    category: 'UTILITY',
    parameterFormat: 'NAMED',
    components: [
      { type: 'HEADER', format: 'IMAGE' },
      { type: 'BODY', text: 'Hi {{first_name}}, here is this week’s schedule. See you in class!' },
    ],
  },
  {
    name: 'fee_reminder',
    language: 'en',
    category: 'MARKETING',
    parameterFormat: 'POSITIONAL',
    components: [
      { type: 'BODY', text: 'Hi {{1}}, your seat is still held. Pay now to keep it.' },
      {
        type: 'BUTTONS',
        buttons: [{ type: 'URL', text: 'Pay now', url: 'https://rzp.io/{{1}}' }],
      },
    ],
  },
  {
    name: 'intro_video',
    language: 'en',
    category: 'MARKETING',
    parameterFormat: 'POSITIONAL',
    components: [
      { type: 'HEADER', format: 'VIDEO' },
      { type: 'BODY', text: 'Watch how our classes work.' },
    ],
  },
];

export const fakeWhatsApp: WhatsAppClient = {
  async sendText(_to, text) {
    checkText(text);
    return sent();
  },
  async sendButtons(_to, msg) {
    checkButtons(msg);
    return sent();
  },
  async sendList(_to, msg) {
    checkList(msg);
    return sent();
  },
  async sendTemplate(_to, name, lang) {
    checkTemplate(name, lang);
    return sent();
  },
  // No phone to update. Logged so dev and tests can see it fire; wamids aren't logged.
  async markRead(_messageId, opts) {
    console.debug(`[wa:fake] ${opts?.typing ? 'typing' : 'read'}`);
  },
  // No reviewer: every valid template is approved at once.
  async createTemplate(t) {
    checkNewTemplate(t);
    return { id: `fake-template-${randomUUID()}`, status: 'APPROVED' };
  },
  async getTemplate(id) {
    return { id, status: 'APPROVED' };
  },
  async listTemplates() {
    return SAMPLE_TEMPLATES;
  },
};
