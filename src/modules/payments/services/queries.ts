import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { paymentLinksAreFake } from '@/lib/config';
import { db } from '@/lib/db';
import type { Paginated } from '@/modules/core/types';
import { formatPhone } from '@/modules/core/utils';
import { METHOD_LABEL, type PaymentFilters } from '../types';

/** Payment behind a Razorpay link id, with who and what it's for (dev checkout page). */
export function getPaymentByLinkId(razorpayLinkId: string) {
  return db.payment.findFirst({
    where: { razorpayLinkId },
    include: {
      enrollment: {
        include: {
          lead: { select: { id: true, name: true, profileName: true, phoneE164: true } },
          batch: { select: { name: true, course: { select: { name: true } } } },
        },
      },
    },
  });
}

/**
 * The newest Razorpay link this enrollment can still pay through, or null. Paying it after the trial
 * expired re-enrolls them (markPaid). Never the dev checkout while payment links are fake.
 */
export async function openPaymentUrl(enrollmentId: string): Promise<string | null> {
  if (paymentLinksAreFake()) return null;
  const p = await db.payment.findFirst({
    where: {
      enrollmentId,
      status: 'CREATED',
      method: 'RAZORPAY',
      razorpayLinkUrl: { not: null },
      OR: [{ linkExpiresAt: null }, { linkExpiresAt: { gt: new Date() } }],
    },
    orderBy: { createdAt: 'desc' },
    select: { razorpayLinkUrl: true },
  });
  return p?.razorpayLinkUrl ?? null;
}

const listInclude = {
  enrollment: {
    select: {
      id: true,
      lead: { select: { id: true, name: true, profileName: true, phoneE164: true } },
      batch: { select: { name: true } },
    },
  },
  recordedBy: { select: { name: true } },
} satisfies Prisma.PaymentInclude;

export type PaymentListItem = Prisma.PaymentGetPayload<{ include: typeof listInclude }>;

export async function listPayments(f: PaymentFilters): Promise<Paginated<PaymentListItem>> {
  const where = paymentWhere(f);
  const [items, total] = await Promise.all([
    db.payment.findMany({
      where,
      include: listInclude,
      orderBy: { createdAt: 'desc' },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
    db.payment.count({ where }),
  ]);
  return { items, total, page: f.page, pageSize: f.pageSize };
}

/** CSV rows (header first) for every payment matching the filters. Amount in rupees. */
// ponytail: capped at 10k rows in memory, like the leads export.
export async function exportPayments(f: PaymentFilters): Promise<unknown[][]> {
  const rows = await db.payment.findMany({
    where: paymentWhere(f),
    include: listInclude,
    orderBy: { createdAt: 'desc' },
    take: 10_000,
  });
  return [
    [
      'Name',
      'Phone',
      'Batch',
      'Amount (₹)',
      'Method',
      'Status',
      'Recorded by',
      'Razorpay link id',
      'Razorpay payment id',
      'Paid (IST)',
      'Created (IST)',
    ],
    ...rows.map((p) => [
      p.enrollment.lead.name ?? p.enrollment.lead.profileName,
      formatPhone(p.enrollment.lead.phoneE164),
      p.enrollment.batch.name,
      (p.amountPaise / 100).toFixed(2),
      METHOD_LABEL[p.method],
      p.status,
      p.recordedBy?.name,
      p.razorpayLinkId,
      p.razorpayPaymentId,
      p.paidAt,
      p.createdAt,
    ]),
  ];
}

function paymentWhere(f: PaymentFilters): Prisma.PaymentWhereInput {
  return {
    ...(f.q && {
      OR: [
        { razorpayPaymentId: { contains: f.q } },
        { razorpayLinkId: { contains: f.q } },
        {
          enrollment: {
            lead: {
              OR: [
                { name: { contains: f.q, mode: 'insensitive' } },
                { profileName: { contains: f.q, mode: 'insensitive' } },
                { phoneE164: { contains: f.q.replace(/[^\d+]/g, '') || f.q } },
              ],
            },
          },
        },
      ],
    }),
    ...(f.status && { status: f.status }),
    ...(f.method && { method: f.method }),
  };
}

/** Trial / expired enrollments a manual payment can be recorded against. */
export async function listPayableEnrollments() {
  const rows = await db.enrollment.findMany({
    where: { status: { in: ['TRIAL', 'EXPIRED'] } },
    include: {
      lead: { select: { name: true, profileName: true } },
      batch: { select: { name: true, course: { select: { feePaise: true } } } },
    },
    orderBy: { trialEnd: 'asc' },
    take: 500,
  });
  return rows.map((e) => ({
    id: e.id,
    label: `${e.lead.name ?? e.lead.profileName ?? 'Unnamed lead'} · ${e.batch.name}`,
    feePaise: e.batch.course.feePaise,
  }));
}
export type PayableEnrollment = Awaited<ReturnType<typeof listPayableEnrollments>>[number];

/**
 * Each lead's newest enrollment, if a payment link can go out for it: a trial or an expired trial,
 * and the lead hasn't opted out. Leads with none are left out (bulk "Send payment links").
 */
export async function payableEnrollmentsForLeads(leadIds: string[]) {
  const newest = await db.enrollment.findMany({
    where: { leadId: { in: leadIds }, lead: { optedOutAt: null } },
    distinct: ['leadId'],
    orderBy: { createdAt: 'desc' },
    select: { id: true, leadId: true, status: true },
  });
  return newest.filter((e) => e.status === 'TRIAL' || e.status === 'EXPIRED');
}
