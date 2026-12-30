import { addDays, istDate, istTime } from '@/modules/core/utils';
import { DAYS_PER_MONTH, GRACE_HOURS, LINK_SOURCES } from '../constants';

const HOUR = 3_600_000;

/**
 * The window a lead's first message must fall in for today to be their day `day`:
 * day 1 = the IST date they first wrote. [from, to) in UTC.
 */
export function leadDayRange(day: number, at: Date): { from: Date; to: Date } {
  const firstDate = addDays(istDate(at), -(day - 1));
  const from = istTime(firstDate, '00:00');
  return { from, to: new Date(from.getTime() + 24 * HOUR) };
}

/** When today's "10:30" is, and whether it's time (up to GRACE_HOURS late). */
export function dueAt(sendAt: string, at: Date): { due: Date; isDue: boolean } {
  const due = istTime(istDate(at), sendAt);
  const late = at.getTime() - due.getTime();
  return { due, isDue: late >= 0 && late < GRACE_HOURS * HOUR };
}

/** Days shown for month `m` (1-based): month 1 = days 1–30. */
export const monthDays = (m: number) =>
  Array.from({ length: DAYS_PER_MONTH }, (_, i) => (m - 1) * DAYS_PER_MONTH + i + 1);

export const monthOf = (day: number) => Math.ceil(day / DAYS_PER_MONTH);

/** The body with each {{key}} replaced by `values[key]`; a key with no value stays as {{key}}. */
export const fillTemplate = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, key: string) => values[key] ?? whole);

/**
 * What goes in a URL button's {{1}}. A button "https://rzp.io/{{1}}" filled with a whole link
 * "https://rzp.io/rzp/abc" gets just "rzp/abc", so the link isn't doubled.
 */
export function buttonParam(buttonUrl: string | undefined, value: string): string {
  const prefix = buttonUrl?.split(/\{\{/)[0] ?? '';
  return prefix && value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

/**
 * Meta fixes the start of a button's link, so a button filled with a personal link must start with
 * our own address: "https://rzp.io/{{1}}" can't open it. What to fix, or null when it's fine.
 */
export function linkButtonProblem(
  buttons: { text: string; url?: string }[],
  params: Record<string, string>,
  appUrl: string | undefined,
): string | null {
  if (!appUrl) return null; // no personal links without a public address
  const bad = buttons.find(
    (b, i) =>
      LINK_SOURCES.includes(params[`button_${i}`]) &&
      !`${appUrl}/j/`.startsWith(b.url?.split('{{')[0] ?? ''),
  );
  return bad
    ? `The “${bad.text}” button can’t open the lead’s personal link. In WhatsApp Manager, set its link to ${appUrl}/j/{{1}}.`
    : null;
}

/** The parts of an approved template a send needs (a DailyMessage keeps a copy as `template`). */
type TemplateCopy = {
  name: string;
  lang: string;
  header: string;
  body: string;
  named: boolean;
  placeholders: string[];
  buttons: { url?: string }[];
};

/**
 * Everything sendApprovedTemplate needs for one lead, or null when a placeholder has no value for
 * them (Meta refuses an empty parameter, so they're skipped). Body placeholders go in order, then
 * URL buttons ("button_0" → button 0's {{1}}).
 */
export function buildSend(
  m: { template: TemplateCopy; params: Record<string, string>; imageUrl: string | null },
  values: Partial<Record<string, string>>,
) {
  const t = m.template;
  const filled: Record<string, string> = {};
  for (const p of t.placeholders) {
    const value = values[m.params[p]]?.trim();
    if (!value) return null;
    filled[p] = value;
  }
  const body = t.placeholders.filter((p) => !p.startsWith('button_'));
  if (t.header === 'IMAGE' && !m.imageUrl) return null;
  return {
    name: t.name,
    lang: t.lang,
    params: body.map((p) => filled[p]),
    ...(t.named && { paramNames: body }),
    ...(t.header === 'IMAGE' && m.imageUrl && { imageUrl: m.imageUrl }),
    urlButtons: t.placeholders
      .filter((p) => p.startsWith('button_'))
      .map((p) => {
        const index = Number(p.slice('button_'.length));
        return { index, text: buttonParam(t.buttons[index]?.url, filled[p]) };
      }),
    text: fillTemplate(t.body, filled),
  };
}
