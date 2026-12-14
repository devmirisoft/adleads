'use server';
import 'server-only';
import { z } from 'zod';
import { CAN_ACT, guarded } from '@/modules/auth';
import type { LinkKind } from '@/modules/core/types';
import { queueNewLinkAction } from '@/modules/enrollments';
import { enqueueMany } from '@/modules/jobs';
import {
  payableEnrollmentsForLeads,
  recordManualPaymentAction,
  type ManualPaymentInput,
} from '@/modules/payments';
import { runJobsAfterResponse } from './handlers';

// Here, not in the feature modules, because modules can't reach the job handlers.

/** Sends the confirmation right away. */
export async function recordManualPaymentAndRunJobs(input: ManualPaymentInput) {
  const res = await recordManualPaymentAction(input);
  if (res.ok) runJobsAfterResponse();
  return res;
}

/**
 * Bulk "Send payment links" on the leads list: one job per lead whose newest enrollment is a trial
 * or an expired trial (so a failure retries alone), sent right away. The rest are skipped.
 */
export async function sendPaymentLinks(leadIds: string[]) {
  const res = await guarded(CAN_ACT, async (user) => {
    const ids = z
      .array(z.uuid())
      .min(1)
      .max(100, 'Pick at most 100 leads at a time.')
      .parse(leadIds);
    const targets = await payableEnrollmentsForLeads(ids);
    await enqueueMany(
      'requestPayment',
      targets.map((e) => ({ enrollmentId: e.id, leadId: e.leadId, sentBy: user.id })),
    );
    return { queued: targets.length, skipped: ids.length - targets.length };
  });
  if (res.ok && res.data.queued) runJobsAfterResponse();
  return res;
}

/** Sends right away. */
export async function sendNewBatchLink(batchId: string, kind: LinkKind) {
  const res = await queueNewLinkAction(batchId, kind);
  if (res.ok) runJobsAfterResponse();
  return res;
}
