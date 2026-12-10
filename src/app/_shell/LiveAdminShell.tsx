'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRealtimeChannel } from '@/lib/realtime/browser';
import { INBOX_CHANNEL, type RealtimePublicConfig } from '@/lib/realtime/types';
import { AdminShell } from '@/modules/core/components';
import { useDebounce } from '@/modules/core/hooks';

type Props = ComponentProps<typeof AdminShell> & { realtime: RealtimePublicConfig | null };

/** AdminShell whose Inbox badge, and the inbox list when it's on screen, follow `inbox.changed`. */
export function LiveAdminShell({ realtime, unreadCount = 0, ...shell }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const url = `${pathname}?${useSearchParams()}`;
  // Good until the server sends a newer count (navigation, or a page refresh after an action).
  const [live, setLive] = useState({ from: unreadCount, count: unreadCount });

  // Pages already opened in this tab come from the browser cache (staleTimes in next.config.ts),
  // so they show at once. Then fetch the page again in the background: rows that changed update
  // in place, with no skeleton. refresh() also drops every other cached page, so forget them too.
  // ponytail: a server action's refresh() drops the cache as well, but this list can't see it, so
  // the next revisit after an action loads twice. Clear `cached` from a shared action hook if that matters.
  const cached = useRef(new Set<string>());
  const shown = useRef('');
  const refreshPage = () => {
    cached.current = new Set([url]);
    router.refresh();
  };
  useEffect(() => {
    if (url === shown.current) return; // once per page shown, not per render (or Strict Mode rerun)
    shown.current = url;
    if (cached.current.has(url)) refreshPage();
    else cached.current.add(url);
  });

  const refetch = useDebounce(async () => {
    if (pathname === '/inbox') return refreshPage(); // re-renders the list and this count
    try {
      const res = await fetch('/api/admin/inbox/count', { cache: 'no-store' });
      if (res.ok) {
        const { count } = (await res.json()) as { count: number };
        setLive({ from: unreadCount, count });
      }
    } catch {
      // Only a badge: the next event or navigation corrects it.
    }
  }, 1000);
  useRealtimeChannel(realtime, INBOX_CHANNEL, () => void refetch());

  // The proxy only checks that the cookie exists, so it no longer renews it. Auth.js re-issues the
  // cookie from this endpoint, which keeps the sign-in rolling instead of ending 30 days after login.
  useEffect(() => {
    void fetch('/api/auth/session').catch(() => {});
  }, []);

  return (
    <AdminShell {...shell} unreadCount={live.from === unreadCount ? live.count : unreadCount} />
  );
}
