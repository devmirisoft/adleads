import { randomUUID } from 'node:crypto';
import {
  checkButtons,
  checkList,
  checkNewTemplate,
  checkTemplate,
  checkText,
  type WhatsAppClient,
} from './types';

// No network: enforces the real limits and hands back a message id.
// send.ts logs every message to the DB, which is what /dev/whatsapp renders.
const sent = () => Promise.resolve({ waMessageId: `wamid.fake.${randomUUID()}` });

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
};
