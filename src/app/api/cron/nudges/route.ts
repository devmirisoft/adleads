import { runNudges } from '@/modules/bot';
import { runDailyMessages } from '@/modules/daily';
import { runWaitlistOffers } from '@/modules/enrollments';
// import { runFollowUps } from '@/modules/followups'; // follow-ups: paused 2026-12-18, see leads/page.tsx
import { runCourseLinks } from '@/modules/payments';
import { isCronRequest, unauthorized } from '../../../_jobs/cronAuth';

export const maxDuration = 60;

// Every 30 minutes: bot nudges, waitlist offers, course links (+ payment reminder after the last one),
// then daily messages (queued as jobs; the jobs cron sends them).
export async function POST(req: Request) {
  if (!isCronRequest(req)) return unauthorized();
  return Response.json({
    ...(await runNudges()),
    offers: await runWaitlistOffers(),
    links: await runCourseLinks(),
    // followUps: await runFollowUps(), // follow-ups
    daily: await runDailyMessages(),
  });
}
