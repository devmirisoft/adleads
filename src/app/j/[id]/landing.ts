import type { NextRequest } from 'next/server';
import { config } from '@/lib/config';
import type { LinkAccess, Tap } from '@/modules/enrollments';
import { openPaymentUrl } from '@/modules/payments';

export const tapOf = (req: NextRequest): Tap => ({
  method: req.method,
  userAgent: req.headers.get('user-agent'),
  staff: req.cookies.getAll().some((c) => c.name.includes('authjs.session-token')),
});

/**
 * Where a tap on a personal link goes: the class or video; outside class time, the next-class page;
 * to pay, or after an unpaid trial, their payment link (else pricing); otherwise (closed, or already
 * opened today) a chat with us.
 */
export async function landing(req: NextRequest, id: string, access: LinkAccess) {
  const here = (path: string) => new URL(path, req.url);
  if ('url' in access) return Response.redirect(access.url, 302);
  if ('pay' in access || access.blocked === 'expired') {
    return Response.redirect((await openPaymentUrl(id)) ?? here('/#pricing'), 302);
  }
  if (access.blocked === 'not_now') {
    const page = here(`/j/${id}/next`);
    page.searchParams.set('at', access.next.toISOString());
    return Response.redirect(page, 302);
  }
  const chat = config.WA_DISPLAY_NUMBER
    ? `https://wa.me/${config.WA_DISPLAY_NUMBER}`
    : here('/contact');
  return Response.redirect(chat, 302);
}
