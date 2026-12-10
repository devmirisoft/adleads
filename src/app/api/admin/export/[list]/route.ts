import type { NextRequest } from 'next/server';
import { CAN_ACT, requireRole } from '@/modules/auth';
import { batchFiltersSchema, exportBatches } from '@/modules/batches';
import { csvResponse } from '@/modules/core/utils';
import { enrollmentFiltersSchema, exportEnrollments } from '@/modules/enrollments';
import { exportLeads, leadFiltersSchema } from '@/modules/leads';
import { exportPayments, paymentFiltersSchema } from '@/modules/payments';

type Params = Record<string, string>;

/** List page → its rows, parsed with the same filter schema as the page. */
const EXPORTS: Record<string, (sp: Params) => Promise<unknown[][]>> = {
  leads: (sp) => exportLeads(leadFiltersSchema.parse(sp)),
  enrollments: (sp) => exportEnrollments(enrollmentFiltersSchema.parse(sp)),
  payments: (sp) => exportPayments(paymentFiltersSchema.parse(sp)),
  batches: (sp) => exportBatches(batchFiltersSchema.parse(sp)),
};

/** CSV export of a list page with its current filters (SALES+: it holds phone numbers). */
export async function GET(req: NextRequest, ctx: RouteContext<'/api/admin/export/[list]'>) {
  await requireRole(...CAN_ACT);
  const { list } = await ctx.params;
  if (!Object.hasOwn(EXPORTS, list)) return new Response('Not found', { status: 404 });
  return csvResponse(list, await EXPORTS[list](Object.fromEntries(req.nextUrl.searchParams)));
}
