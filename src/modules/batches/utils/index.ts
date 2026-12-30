import { ALL_DAY_START, formatDays, formatTime, NO_END_DATE } from '@/modules/core/utils';

/** Taking trials, with no link to send them. */
export const needsTrialLink = (b: { status: string; trialLink: string | null }) =>
  b.status !== 'CLOSED' && !b.trialLink;

/** "Mon–Fri · 7:00 PM–8:00 PM", or "Mon–Fri · All day" when no start time was set. */
export const batchSchedule = (b: { daysOfWeek: number[]; startTime: string; endTime: string }) =>
  `${formatDays(b.daysOfWeek)} · ${
    b.startTime === ALL_DAY_START
      ? 'All day'
      : `${formatTime(b.startTime)}–${formatTime(b.endTime)}`
  }`;

/** Left blank in the form: the batch never ends. */
export const isOngoing = (endDate: Date | string) =>
  new Date(endDate).toISOString().startsWith(NO_END_DATE);
