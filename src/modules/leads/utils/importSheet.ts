import { normalizePhone } from '@/modules/core/utils';

type Cell = string | number | boolean | Date | null | undefined;

export type ImportRow = { phone: string; name: string | null; age: number | null };
export type ImportPlan = {
  rows: ImportRow[];
  /** Spreadsheet row numbers whose phone number isn't a phone number. */
  invalid: number[];
  /** Rows repeating a phone number from earlier in the sheet. */
  repeated: number;
};

export const MAX_IMPORT_ROWS = 5000;

// Header names, matched loosely: "Phone number", "Mobile no.", "WhatsApp" · "Name", "Full name" · "Age".
const PHONE = /phone|mobile|whatsapp|number/;
const NAME = /name/;
const AGE = /\bage\b/;

const text = (c: Cell) => (c instanceof Date ? '' : String(c ?? '')).trim();

/**
 * Google Sheets link → its CSV export URL (same tab), or null if it isn't one. Always builds a
 * docs.google.com URL from the sheet id, so a pasted link can't make the server fetch anything else.
 */
export function sheetCsvUrl(link: string): string | null {
  const id = /docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(link)?.[1];
  if (!id) return null;
  const gid = /[#&?]gid=(\d+)/.exec(link)?.[1];
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

/** RFC 4180 CSV (what Google Sheets and Excel export) → rows of cells. */
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = csv.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') cell += s[i++];
      else quoted = false;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',' || c === '\n') {
      row.push(cell);
      cell = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else if (c !== '\r') {
      cell += c;
    }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/**
 * Sheet cells → the leads to create. The first non-empty row is the header; a phone column is
 * required, name and age are optional. Bad phone numbers are reported by row, bad ages dropped.
 */
export function planImport(sheet: Cell[][]): ImportPlan {
  const start = sheet.findIndex((r) => r.some((c) => text(c)));
  if (start < 0) throw new Error('That sheet is empty.');
  const headers = sheet[start].map((c) => text(c).toLowerCase());
  const phoneCol = headers.findIndex((h) => PHONE.test(h));
  if (phoneCol < 0) {
    throw new Error('No phone number column found. Name the column "Phone number" and try again.');
  }
  const nameCol = headers.findIndex((h, i) => i !== phoneCol && NAME.test(h));
  const ageCol = headers.findIndex((h) => AGE.test(h));

  const plan: ImportPlan = { rows: [], invalid: [], repeated: 0 };
  const seen = new Set<string>();
  sheet.slice(start + 1).forEach((r, i) => {
    if (!r.some((c) => text(c))) return;
    const phone = normalizePhone(text(r[phoneCol]));
    if (!phone) return void plan.invalid.push(start + i + 2); // 1-based, after the header
    if (seen.has(phone)) return void plan.repeated++;
    seen.add(phone);
    const age = ageCol < 0 ? NaN : Number(text(r[ageCol]));
    plan.rows.push({
      phone,
      name: nameCol < 0 ? null : text(r[nameCol]).slice(0, 100) || null,
      age: Number.isInteger(age) && age >= 5 && age <= 99 ? age : null, // the bot's age range
    });
  });
  if (plan.rows.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `That sheet has more than ${MAX_IMPORT_ROWS} leads. Split it and import each part.`,
    );
  }
  return plan;
}
