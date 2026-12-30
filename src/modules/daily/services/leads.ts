import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { paymentLinksAreFake } from '@/lib/config';
import { trackedLink, trackedPaymentLink } from '@/lib/leadLinks';
import { formatDate, formatDays, atClassTime } from '@/modules/core/utils';
import { LEAD_STAGES, type LeadStage } from '@/modules/leads';
import type { ValueSource } from '../constants';
import type { DailyFilter } from '../types';

const isStage = (s: string): s is LeadStage => s in LEAD_STAGES;

/** Leads a message's filter picks. Opted-out leads and leads who never wrote are always left out. */
export function filterWhere(f: DailyFilter): Prisma.LeadWhereInput {
  const stages = f.stages.filter(isStage);
  return {
    AND: [
      { optedOutAt: null, firstInboundAt: { not: null } },
      ...(stages.length
        ? [{ status: { in: stages.flatMap((s) => [...LEAD_STAGES[s].statuses]) } }]
        : []),
      ...(f.courseId ? [{ courseId: f.courseId }] : []),
      ...(f.batch === 'morning' || f.batch === 'evening'
        ? [
            {
              // Same split as isMorning(): a batch starting before 12:00 is a morning batch.
              enrollments: {
                some: {
                  batch: { startTime: f.batch === 'morning' ? { lt: '12:00' } : { gte: '12:00' } },
                },
              },
            },
          ]
        : f.batch
          ? [{ enrollments: { some: { batchId: f.batch } } }]
          : []),
      ...(f.answer
        ? [
            {
              answers: {
                some: { questionKey: f.answer.questionKey, answerValue: f.answer.value },
              },
            },
          ]
        : []),
    ],
  };
}

/** What valuesFor() reads: the course, and the latest enrollment with its batch and open payment link. */
export const VALUE_INCLUDE = {
  course: { select: { name: true } },
  enrollments: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: {
      batch: {
        select: {
          name: true,
          daysOfWeek: true,
          startTime: true,
          course: { select: { name: true } },
        },
      },
      payments: {
        where: { status: 'CREATED', method: 'RAZORPAY', razorpayLinkUrl: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { razorpayLinkUrl: true },
      },
    },
  },
} satisfies Prisma.LeadInclude;
type LeadWithValues = Prisma.LeadGetPayload<{ include: typeof VALUE_INCLUDE }>;

/**
 * Each placeholder value this lead has; one they don't have (no batch yet, say) is left out. Links
 * are their personal ones: the class link while on trial or paid, once it was first sent; the
 * payment link while they still have to pay.
 */
export function valuesFor(lead: LeadWithValues): Partial<Record<ValueSource, string>> {
  const full = (lead.name ?? lead.profileName ?? '').trim();
  const e = lead.enrollments[0];
  const inClass = e?.status === 'TRIAL' || e?.status === 'PAID';
  const owes = e?.status === 'TRIAL' || e?.status === 'EXPIRED';
  const pay = owes && !paymentLinksAreFake() ? e.payments[0]?.razorpayLinkUrl : undefined;
  return {
    name: full.split(/\s+/)[0] || 'there',
    full_name: full || 'there',
    course: e?.batch.course.name ?? lead.course?.name,
    batch: e?.batch.name,
    batch_time: e && `${formatDays(e.batch.daysOfWeek)}${atClassTime(e.batch.startTime)}`,
    trial_end: e && formatDate(e.trialEnd),
    class_link: inClass && e.zoomJoinUrl ? trackedLink(e.id, e.zoomJoinUrl) : undefined,
    payment_link: e && pay ? trackedPaymentLink(e.id, pay) : undefined,
  };
}
