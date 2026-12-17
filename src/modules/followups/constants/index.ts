/** "Send every N <unit>" in the form; stored as hours. A month is 30 days, as in the age tabs. */
export const EVERY_UNIT_HOURS = { hours: 1, days: 24, weeks: 168, months: 720 } as const;
export type EveryUnit = keyof typeof EVERY_UNIT_HOURS;
export const EVERY_UNITS = Object.keys(EVERY_UNIT_HOURS) as EveryUnit[];
export const EVERY_UNIT_LABEL: Record<EveryUnit, string> = {
  hours: 'Hours',
  days: 'Days',
  weeks: 'Weeks',
  months: 'Months',
};

/** Placeholders staff may write as {name} / {course}, filled per lead. */
export const FOLLOW_UP_VARS = ['name', 'course'] as const;
export type FollowUpVar = (typeof FOLLOW_UP_VARS)[number];

/** What Meta's reviewer sees in place of each placeholder. */
export const EXAMPLE_VALUES: Record<FollowUpVar, string> = {
  name: 'Priya',
  course: 'Spoken English',
};

/** Same limit as Meta's template body, so what staff can save, Meta can take. */
export const MAX_TEXT = 1000;

/** Messages in one follow-up sequence. Each one is its own Meta template. */
export const MAX_MESSAGES = 10;

/** Follow-ups go out from 9 AM to 9 PM IST only. */
export const SEND_FROM_HOUR = 9;
export const SEND_UNTIL_HOUR = 21;

/** No follow-up within this long of any other message we sent the lead (bot nudges, reminders, staff). */
export const MIN_GAP_HOURS = 2;

// ponytail: fixed cap per 30-min run (~4,800 a day), under Meta's daily limits. Make it a setting if
// the number's limit grows and follow-ups start lagging.
export const MAX_SENDS_PER_RUN = 100;

/** A rule that fails this many leads in one run stops until the next run (e.g. Meta paused it). */
export const MAX_FAILURES_PER_RUN = 3;
