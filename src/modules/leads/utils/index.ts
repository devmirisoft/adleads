import { AGE_HOURS, type LeadAge } from '../constants/statuses';

/** Display name: the name they gave the bot, else their WhatsApp profile name. */
export const leadName = (l: { name: string | null; profileName: string | null }) =>
  l.name ?? l.profileName ?? 'Unnamed lead';

const hoursBefore = (at: Date, hours: number) => new Date(at.getTime() - hours * 3_600_000);

/** createdAt filter for an age tab: at least `min` hours old and under `max`, so tabs never overlap. */
export function ageRange(age: LeadAge, at: Date): { lte: Date; gt: Date } {
  const [min, max] = AGE_HOURS[age];
  return { lte: hoursBefore(at, min), gt: hoursBefore(at, max) };
}
