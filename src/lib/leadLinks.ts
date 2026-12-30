import 'server-only';
import { publicAppUrl } from './config';

// The personal links leads are sent. Each one counts the tap, checks the enrollment, then forwards
// (src/app/j). Without a public address (local dev, tests) they're the real link itself.

/** The class link: `/j/<enrollmentId>`, which forwards to the batch's link for their stage. */
export const trackedLink = (enrollmentId: string, batchLink: string) =>
  publicAppUrl ? `${publicAppUrl}/j/${enrollmentId}` : batchLink;

/** Course video `n` (1 = first): `/j/<enrollmentId>/v/<n>`. */
export const trackedVideoLink = (enrollmentId: string, n: number, videoLink: string) =>
  publicAppUrl ? `${publicAppUrl}/j/${enrollmentId}/v/${n}` : videoLink;

/** Their open payment link: `/j/<enrollmentId>/pay`. */
export const trackedPaymentLink = (enrollmentId: string, payUrl: string) =>
  publicAppUrl ? `${publicAppUrl}/j/${enrollmentId}/pay` : payUrl;
