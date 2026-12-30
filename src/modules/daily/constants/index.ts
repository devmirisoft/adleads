/** The month dropdown pages through the day grid 30 days at a time, for a year. */
export const DAYS_PER_MONTH = 30;
export const MONTHS = 12;
export const MAX_DAY = DAYS_PER_MONTH * MONTHS;

/** Send times, on the half hour: the cron that sends daily messages runs every 30 minutes. */
export const TIMES = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
);
export const DEFAULT_TIME = '10:00';

/**
 * A message more than this late (the cron was down, or it was saved after its time) waits for
 * the next lead who reaches that day, rather than arriving hours off.
 */
export const GRACE_HOURS = 3;

/** What can fill a template placeholder, per lead. `sample` fills the preview. */
export const VALUE_SOURCES = {
  name: { label: 'First name', sample: 'Priya' },
  full_name: { label: 'Full name', sample: 'Priya Sharma' },
  course: { label: 'Course', sample: 'Yoga basics' },
  batch: { label: 'Batch', sample: 'Morning Mon–Fri' },
  batch_time: { label: 'Batch days and time', sample: 'Mon–Fri at 7:00 AM IST' },
  trial_end: { label: 'Trial end date', sample: '24 Dec 2026' },
  class_link: { label: 'Class link', sample: 'https://example.com/j/1a2b3c' },
  payment_link: { label: 'Payment link', sample: 'https://example.com/j/1a2b3c/pay' },
} as const;
export type ValueSource = keyof typeof VALUE_SOURCES;
/** Sources that are a link: sent as the lead's personal /j/ link. */
export const LINK_SOURCES: readonly string[] = ['class_link', 'payment_link'] satisfies ValueSource[];
export const VALUE_SOURCE_KEYS = Object.keys(VALUE_SOURCES) as [ValueSource, ...ValueSource[]];

/** The filter's batch field: a time of day, or a batch id. */
export const TIME_OF_DAY = { morning: 'Any morning batch', evening: 'Any evening batch' } as const;
