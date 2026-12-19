import 'server-only';
import { z } from 'zod';
import { config } from '../config';
import {
  checkButtons,
  checkList,
  checkNewTemplate,
  checkTemplate,
  checkText,
  WhatsAppApiError,
  type MetaTemplate,
  type SendResult,
  type TemplateReview,
  type WhatsAppClient,
} from './types';

// WhatsApp Cloud API. Enforces the same limits as the fake, then POSTs to Meta.
const GRAPH_URL = 'https://graph.facebook.com/v26.0';
const MESSAGES_URL = `${GRAPH_URL}/${config.WA_PHONE_NUMBER_ID}/messages`;
const TEMPLATES_URL = `${GRAPH_URL}/${config.WA_BUSINESS_ACCOUNT_ID}/message_templates`;
const TIMEOUT_MS = 10_000;
const RECEIPT_TIMEOUT_MS = 3_000; // best effort, and a bot reply waits behind it

const graphError = z
  .object({
    error: z
      .object({
        code: z.number().optional(),
        message: z.string().optional(),
        error_user_title: z.string().optional(),
      })
      .optional(),
  })
  .catch({}); // Non-JSON or unexpected body (e.g. a gateway 502): reported by HTTP status below.

/** One Graph API call: the parsed JSON body on success, else a WhatsAppApiError safe to store. */
async function graph(url: string, init: RequestInit, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.WA_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return body;

  const { error } = graphError.parse(body);
  const title = (error?.error_user_title ?? error?.message ?? 'No details from Meta')
    .replace(/^\(#\d+\)\s*/, '') // Graph repeats the code: "(#131030) Recipient…"
    .replace(/\d{7,}/g, '***'); // This text is stored and logged: never a phone number or id.
  throw new WhatsAppApiError(`${error?.code ?? `HTTP ${res.status}`}: ${title}`);
}

const sentMessages = z
  .object({ messages: z.array(z.object({ id: z.string() })).optional() })
  .catch({});

async function post(payload: Record<string, unknown>, timeoutMs: number) {
  const body = JSON.stringify({ messaging_product: 'whatsapp', ...payload });
  return sentMessages.parse(await graph(MESSAGES_URL, { method: 'POST', body }, timeoutMs));
}

const templateResponse = z.object({
  id: z.string(),
  status: z.string(),
  rejected_reason: z.string().optional(),
});

const templateList = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      language: z.string(),
      category: z.string(),
      status: z.string(),
      parameter_format: z.string().optional(),
      components: z
        .array(
          z.object({
            type: z.string(),
            format: z.string().optional(),
            text: z.string().optional(),
            buttons: z
              .array(z.object({ type: z.string(), text: z.string(), url: z.string().optional() }))
              .optional(),
          }),
        )
        .catch([]),
    }),
  ),
  paging: z.object({ next: z.string().optional() }).optional(),
});

/** Meta has more statuses (PAUSED, DISABLED, …): anything not approved or under review can't send. */
function toReview(t: z.infer<typeof templateResponse>): TemplateReview {
  if (t.status === 'APPROVED') return { id: t.id, status: 'APPROVED' };
  if (t.status === 'PENDING' || t.status === 'IN_APPEAL') return { id: t.id, status: 'PENDING' };
  const reason = t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : t.status;
  return { id: t.id, status: 'REJECTED', reason };
}

async function send(to: string, message: Record<string, unknown>): Promise<SendResult> {
  const { messages } = await post({ to, ...message }, TIMEOUT_MS);
  const waMessageId = messages?.[0]?.id;
  if (waMessageId) return { waMessageId };
  throw new WhatsAppApiError('No details from Meta: accepted, but no message id came back');
}

export const liveWhatsApp: WhatsAppClient = {
  async sendText(to, text) {
    checkText(text);
    return send(to, { type: 'text', text: { body: text } });
  },
  async sendButtons(to, msg) {
    checkButtons(msg);
    return send(to, {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: msg.body },
        action: { buttons: msg.buttons.map((reply) => ({ type: 'reply', reply })) },
      },
    });
  },
  async sendList(to, msg) {
    checkList(msg);
    return send(to, {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: msg.body },
        action: { button: msg.button, sections: [{ rows: msg.rows }] },
      },
    });
  },
  async sendTemplate(to, name, lang, params, extras = {}) {
    checkTemplate(name, lang);
    // Meta rejects an empty parameter list, so a part without params sends no component.
    const components = [
      ...(extras.headerImageUrl
        ? [
            {
              type: 'header',
              parameters: [{ type: 'image', image: { link: extras.headerImageUrl } }],
            },
          ]
        : []),
      ...(params.length
        ? [
            {
              type: 'body',
              parameters: params.map((text, i) => ({
                type: 'text',
                text,
                ...(extras.paramNames && { parameter_name: extras.paramNames[i] }),
              })),
            },
          ]
        : []),
      ...(extras.urlButtons ?? []).map((b) => ({
        type: 'button',
        sub_type: 'url',
        index: String(b.index),
        parameters: [{ type: 'text', text: b.text }],
      })),
    ];
    return send(to, {
      type: 'template',
      template: { name, language: { code: lang }, ...(components.length && { components }) },
    });
  },
  // Same endpoint as sending; Meta answers { success: true }. One call does both read and typing.
  async markRead(messageId, opts) {
    await post(
      {
        status: 'read',
        message_id: messageId,
        ...(opts?.typing && { typing_indicator: { type: 'text' } }),
      },
      RECEIPT_TIMEOUT_MS,
    );
  },
  async createTemplate(t) {
    checkNewTemplate(t);
    const body = JSON.stringify({
      name: t.name,
      language: t.lang,
      category: 'MARKETING',
      components: [
        {
          type: 'BODY',
          text: t.body,
          ...(t.examples.length && { example: { body_text: [t.examples] } }),
        },
      ],
    });
    return toReview(templateResponse.parse(await graph(TEMPLATES_URL, { method: 'POST', body })));
  },
  async listTemplates() {
    const found: MetaTemplate[] = [];
    let url: string | undefined =
      `${TEMPLATES_URL}?status=APPROVED&limit=100` +
      '&fields=name,language,category,status,parameter_format,components';
    // ponytail: 10 pages of 100. Raise it if the account ever holds more than 1,000 templates.
    for (let page = 0; url && page < 10; page++) {
      const { data, paging } = templateList.parse(await graph(url, { method: 'GET' }));
      for (const t of data) {
        if (t.status !== 'APPROVED') continue;
        found.push({
          name: t.name,
          language: t.language,
          category: t.category,
          parameterFormat: t.parameter_format === 'NAMED' ? 'NAMED' : 'POSITIONAL',
          components: t.components,
        });
      }
      url = paging?.next;
    }
    return found;
  },
  async getTemplate(id) {
    const url = `${GRAPH_URL}/${encodeURIComponent(id)}?fields=id,status,rejected_reason`;
    return toReview(templateResponse.parse(await graph(url, { method: 'GET' })));
  },
};
