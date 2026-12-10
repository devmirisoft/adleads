'use client';

import { useCallback, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/**
 * The last URL asked for, and the URL it was built from. Until the page catches up (the "from" date's
 * navigation still loading when "to" is picked), the next change builds on it instead of undoing it.
 */
let pending: { base: string; next: string } | null = null;

/**
 * One URL search param as state: `const [status, setStatus] = useQueryState('status')`.
 * Empty / null removes the param. Changing any param other than `page` resets `page`.
 * Components using it must sit inside a <Suspense> boundary (useSearchParams).
 */
export function useQueryState(key: string) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // Caught up: forget it, so Back to an older URL starts from that URL.
  useEffect(() => {
    if (pending?.next === `${pathname}?${params.toString()}`) pending = null;
  }, [params, pathname]);

  const setValue = useCallback(
    (next: string | null) => {
      const base = `${pathname}?${params.toString()}`;
      const sp = new URLSearchParams(
        pending?.base === base ? pending.next.split('?')[1] : params.toString(),
      );
      if (next) sp.set(key, next);
      else sp.delete(key);
      if (key !== 'page') sp.delete('page');
      const qs = sp.toString();
      pending = { base, next: `${pathname}?${qs}` };
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [key, params, pathname, router],
  );

  return [params.get(key) ?? '', setValue] as const;
}
