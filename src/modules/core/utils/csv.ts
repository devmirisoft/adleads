import { formatInTimeZone } from 'date-fns-tz';
import { APP_TIMEZONE } from '../constants';

const ist = (d: Date, fmt: string) => formatInTimeZone(d, APP_TIMEZONE, fmt);

/**
 * One CSV field. Dates become IST "2026-10-14 16:30" (pass date-only columns as strings).
 * A leading = + - @ gets a ' so Excel shows text instead of running a formula: names come
 * from WhatsApp profiles, so anyone can set them. Phones show as '+91 98123 45678 for the same reason.
 */
function cell(v: unknown): string {
  let s = v == null ? '' : v instanceof Date ? ist(v, 'yyyy-MM-dd HH:mm') : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Header + rows → a `name-2026-10-14.csv` download that Excel opens cleanly (UTF-8 BOM, CRLF). */
export function csvResponse(name: string, rows: unknown[][]): Response {
  const csv = rows.map((r) => r.map(cell).join(',')).join('\r\n');
  return new Response(`﻿${csv}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}-${ist(new Date(), 'yyyy-MM-dd')}.csv"`,
    },
  });
}
