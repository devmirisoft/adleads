'use client';

import { useSearchParams } from 'next/navigation';
import { Download } from 'lucide-react';
import { Button } from './ui/button';

/** "Export CSV": downloads `href` with the page's current filters (all rows, not just this page). */
export function ExportButton({ href }: { href: string }) {
  const params = new URLSearchParams(useSearchParams().toString());
  params.delete('page');
  return (
    <Button variant="outline" asChild>
      <a href={`${href}?${params}`} download>
        <Download className="size-4" aria-hidden />
        Export CSV
      </a>
    </Button>
  );
}
