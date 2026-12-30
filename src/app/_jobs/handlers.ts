import 'server-only';
import { after } from 'next/server';
import { z } from 'zod';
import { handleInbound } from '@/modules/bot';
import { sendDailyMessageJob } from '@/modules/daily';
import { recordLinkSent, sendInvite, sendNewLink, sendTrialLink } from '@/modules/enrollments';
import {
  getWebhookEvent,
  markWebhookNoted,
  markWebhookProcessed,
  runDue,
  type JobHandlers,
  type RunResult,
} from '@/modules/jobs';
import {
  applyStatus,
  parseMetaWebhook,
  sendApprovedTemplate,
  sendTemplate,
  TEMPLATE_NAMES,
  type TemplateName,
} from '@/modules/messaging';
import { handleRazorpayEvent, requestPayment } from '@/modules/payments';

// Composition root: job type → feature module. Lives in the app layer so the jobs module
// stays generic and no module has to import bot/payments/enrollments sideways.

const id = z.object({ enrollmentId: z.uuid() });
const newLink = z.object({ enrollmentId: z.uuid(), link: z.enum(['trial', 'paid']) });
const approvedMessage = z.object({
  leadId: z.uuid(),
  approved: z.object({
    name: z.string().min(1),
    lang: z.string().min(1),
    params: z.array(z.string().min(1)),
    paramNames: z.array(z.string()).optional(),
    text: z.string(),
  }),
  sentBy: z.string().default('cron'),
});

/** Rows queued before the Zoom API was removed: there is nothing left to do for them. */
const retiredZoomJob = async () => 'Skipped: the Zoom API was removed';

/** Returns a note if anything was ignored. Only real failures throw, and those retry. */
async function processMetaEvent(payload: unknown): Promise<string | undefined> {
  let parsed: ReturnType<typeof parseMetaWebhook>;
  try {
    parsed = parseMetaWebhook(payload);
  } catch {
    return 'Not a WhatsApp Business webhook';
  }
  // One failure must not hold back the rest of the batch. Retrying the whole event is safe:
  // messages dedupe on wa_message_id and statuses only move forward.
  const failures: unknown[] = [];
  for (const m of parsed.messages) await handleInbound(m).catch((e) => failures.push(e));
  for (const s of parsed.statuses) await applyStatus(s).catch((e) => failures.push(e));
  if (failures.length) throw failures[0];
  return parsed.notes.join('; ') || undefined;
}

export const jobHandlers: JobHandlers = {
  async processWebhook(payload) {
    const { webhookEventId } = z.object({ webhookEventId: z.string() }).parse(payload);
    const event = await getWebhookEvent(webhookEventId);
    if (event.processedAt) return;
    try {
      if (event.provider === 'META') {
        const note = await processMetaEvent(event.payload);
        if (note) return await markWebhookNoted(webhookEventId, note);
      } else if (event.provider === 'RAZORPAY') {
        await handleRazorpayEvent(event.payload);
      }
      await markWebhookProcessed(webhookEventId);
    } catch (e) {
      await markWebhookProcessed(webhookEventId, e instanceof Error ? e.message : String(e));
      throw e;
    }
  },

  async sendMessage(payload) {
    const link = newLink.safeParse(payload);
    if (link.success) return sendNewLink(link.data.enrollmentId, link.data.link);

    // A course link in the course's own approved template, already filled by sendCourseLinks.
    const custom = approvedMessage.safeParse(payload);
    if (custom.success) {
      const sent = await sendApprovedTemplate(custom.data.leadId, custom.data.approved, {
        sentBy: custom.data.sentBy,
      });
      return sent ? undefined : 'Skipped: the lead opted out';
    }

    const p = z
      .object({
        leadId: z.uuid(),
        enrollmentId: z.uuid().optional(), // set when this message carries the enrollment's class link
        template: z.enum(TEMPLATE_NAMES as [TemplateName, ...TemplateName[]]),
        vars: z.record(z.string(), z.string()),
        sentBy: z.string().default('cron'),
      })
      .parse(payload);
    // sendTemplate validates `vars` against the template's own schema.
    const sent = await sendTemplate(p.leadId, p.template, p.vars as never, { sentBy: p.sentBy });
    if (sent && p.enrollmentId) await recordLinkSent(p.enrollmentId, p.vars.joinUrl);
  },

  async sendTrialLink(payload) {
    await sendTrialLink(id.parse(payload).enrollmentId, { once: true });
  },

  /** "Invite a friend", at inviteAt() after the first trial link. */
  async sendInvite(payload) {
    await sendInvite(id.parse(payload).enrollmentId);
  },

  /** One daily message to one lead, claimed by the nudges cron. Never retried: see the handler. */
  sendDailyMessage: sendDailyMessageJob,

  /** Bulk "Send payment links". Safe to retry: requestPayment reuses an unexpired link. */
  async requestPayment(payload) {
    const p = id.extend({ sentBy: z.string() }).parse(payload);
    await requestPayment(p.enrollmentId, { actor: p.sentBy });
  },

  zoomRegister: retiredZoomJob,
  zoomCancel: retiredZoomJob,
};

/** Run due jobs straight after the response, so what was just queued doesn't wait for the cron tick. */
export function runJobsAfterResponse() {
  after(async () => {
    try {
      await runDue(jobHandlers, 50);
    } catch (e) {
      console.error('[jobs] runDue failed', e);
    }
  });
}

/** Dev only: run due jobs until the queue is idle (jobs can enqueue more jobs). */
export async function runJobsNow(maxRounds = 5): Promise<RunResult> {
  const total: RunResult = { done: 0, failed: [] };
  for (let i = 0; i < maxRounds; i++) {
    const r = await runDue(jobHandlers);
    total.done += r.done;
    total.failed.push(...r.failed);
    if (r.done + r.failed.length === 0) break;
  }
  return total;
}
