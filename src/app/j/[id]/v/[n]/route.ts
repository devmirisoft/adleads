import type { NextRequest } from 'next/server';
import { openCourseVideo } from '@/modules/enrollments';
import { landing, tapOf } from '../../landing';

// A lead's personal link to course video n. Public like /j/<id>; opens only once that video was sent.
export async function GET(req: NextRequest, ctx: RouteContext<'/j/[id]/v/[n]'>) {
  const { id, n } = await ctx.params;
  return landing(req, id, await openCourseVideo(id, n, tapOf(req)));
}
