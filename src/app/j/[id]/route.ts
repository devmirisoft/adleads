import type { NextRequest } from 'next/server';
import { openClassLink } from '@/modules/enrollments';
import { landing, tapOf } from './landing';

// A lead's personal class link, public on purpose: no session, like the Zoom link it stands in for.
// The id is the enrollment's random UUID. Forwards to the class only around class time.
export async function GET(req: NextRequest, ctx: RouteContext<'/j/[id]'>) {
  const { id } = await ctx.params;
  return landing(req, id, await openClassLink(id, tapOf(req)));
}
