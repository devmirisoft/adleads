import type { NextRequest } from 'next/server';
import { openPayment } from '@/modules/enrollments';
import { landing, tapOf } from '../landing';

// A lead's personal payment link. Public like /j/<id>; forwards to their open Razorpay link.
export async function GET(req: NextRequest, ctx: RouteContext<'/j/[id]/pay'>) {
  const { id } = await ctx.params;
  return landing(req, id, await openPayment(id, tapOf(req)));
}
