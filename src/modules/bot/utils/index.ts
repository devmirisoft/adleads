// ponytail: fixed word list, catches replies made only of greetings/filler. "Hi Rahul" still passes; a false reject costs one retry.
const FILLER =
  'hi+|he+y+|hei+|hel+o+|hlo+|hai+|aloha|hola|namaste|namaskar|salaam|good|morning|afternoon|evening|ok+|okay|yes|no|sir|ma+m|madam|there|thanks|thank|you|please|pls|info|details|price|start|interested|my|mera|name|naam|age';
const NOT_A_NAME = new RegExp(`^(?:(?:${FILLER})(?: |$))+$`, 'i');

/** Replies like "Hei" or "Good morning" pass the letters-only check, but they aren't names. */
export const isNotAName = (text: string) => NOT_A_NAME.test(text);

/** Ages the bot accepts. Anything else is more likely a typo, a year or part of a date. */
const MIN_AGE = 5;
const MAX_AGE = 99;
const YEARS = String.raw`\s*(?:years?|yrs?|saal|sal)\b(?:\s+old)?`;
// "age 42", "Age42", "age: 42", "umar 42 saal", "42 years old"
const AGE_PHRASE = new RegExp(
  String.raw`\b(?:aged?|umar|umr|umra)\s*(?:is\s*)?[:=-]?\s*(\d{1,3})\b(?:${YEARS})?|\b(\d{1,3})${YEARS}`,
  'i',
);
// A number on its own, not part of a date ("12/05/1984"), a time ("5:29") or a longer number.
const LONE_NUMBER = /(?<![\d/.:])\b(\d{1,3})\b(?![/.:-]\d)/;
// "Hi, my name is …", "Name: …", "Mera naam …", "Myself …", "I am …", "This is …"
const LEAD_IN = new RegExp(
  String.raw`^(?:(?:${FILLER})[ ,!.]+)*(?:(?:my |mera )?(?:name|naam)\b(?: is)?|i am|i['’]?m|myself|this is|it['’]?s)\b[ :,=-]*`,
  'i',
);
// "Mera naam Rahul hai", "This is Rahul here": only stripped after a lead-in.
const LEAD_OUT = / (?:hai|here)$/i;
const EDGES = /^[\s.,;:!|/\-–—]+|[\s.,;:!|/\-–—]+$/g;

/**
 * Splits a reply into its name part and the age it holds, if any:
 * "Name: Jasveer Kaur, age 42" → { name: 'Jasveer Kaur', age: 42 } · "Age42" → { name: '', age: 42 }.
 */
// ponytail: regexes for the common English/Hinglish shapes. Anything else fails the name check and costs one re-ask.
export function parseNameAge(text: string): { name: string; age?: number } {
  let rest = text.replace(/\s+/g, ' ').trim();
  const m = rest.match(AGE_PHRASE) ?? rest.match(LONE_NUMBER);
  const n = Number(m?.[1] ?? m?.[2]);
  const age = n >= MIN_AGE && n <= MAX_AGE ? n : undefined;
  if (m && age) rest = rest.replace(m[0], ' ').replace(/ {2,}/g, ' ');
  rest = rest.replace(EDGES, '');
  const named = rest.replace(LEAD_IN, '');
  const name = (named === rest ? rest : named.replace(LEAD_OUT, '')).replace(EDGES, '');
  return { name, age };
}

type Reply = { text?: string; replyId?: string };

/** Lowercased typed text or tapped id, for matching replies. */
export const replyOf = (msg: Reply) => (msg.replyId ?? msg.text ?? '').trim().toLowerCase();

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3);

/**
 * The list option a reply picks: the tapped row, the exact name, its position ("2"), or the one
 * option sharing a word with the text ("evening batch" → "Evening Mon–Fri"). Ambiguous → none.
 */
// ponytail: word overlap, not fuzzy matching. A typo misses and costs one re-ask; the confirm step catches a wrong pick.
export function pickOption<T extends { id: string; name: string }>(
  items: readonly T[],
  msg: Reply,
): T | undefined {
  const reply = replyOf(msg);
  const exact = items.find((i) => i.id === msg.replyId || i.name.toLowerCase() === reply);
  if (exact || msg.replyId) return exact; // a tap on an old list only matches its own row
  if (/^\d{1,2}$/.test(reply)) return items[Number(reply) - 1];
  const said = new Set(words(reply));
  const hits = items.filter((i) => words(i.name).some((w) => said.has(w)));
  return hits.length === 1 ? hits[0] : undefined;
}

/**
 * What's wrong with a question order (keys, first to last), in words staff can act on; null if the
 * bot can run it. Name comes first, course before batch, and only confirm may follow batch.
 */
export function orderProblem(keys: readonly string[]): string | null {
  if (keys[0] !== 'name') return 'The name question has to come first.';
  const batch = keys.indexOf('batch');
  if (batch === -1) return 'The batch question is missing.';
  if (keys.slice(batch + 1).some((k) => k !== 'confirm')) {
    return 'Questions have to come before the batch question: it books the trial.';
  }
  const course = keys.indexOf('course');
  if (course > batch) return 'The course question has to come before the batch question.';
  return null;
}

/** "Weight loss!" → "weight_loss": a stable value for a new option, unique among `taken`. */
export function optionValue(label: string, taken: readonly string[]): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 20) || 'option';
  let value = base;
  for (let n = 2; taken.includes(value); n++) value = `${base}_${n}`;
  return value;
}
