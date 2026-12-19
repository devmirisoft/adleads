import { z } from 'zod';
import { MAX_DAY, TIMES, VALUE_SOURCE_KEYS } from '../constants';

/**
 * Who gets a daily message. Every field is optional; empty = everyone. Shared by the form and the
 * server, so it holds no lead-module import: stage keys are checked against LEAD_STAGES server-side.
 */
export const dailyFilterSchema = z.object({
  /** LEAD_STAGES keys; any of them. */
  stages: z.array(z.string().max(32)).max(10).default([]),
  courseId: z.uuid().optional(),
  /** "morning" | "evening" | a batch id */
  batch: z.union([z.enum(['morning', 'evening']), z.uuid()]).optional(),
  /** The lead answered this custom (buttons) question with this option value. */
  answer: z.object({ questionKey: z.string().max(40), value: z.string().max(24) }).optional(),
});
export type DailyFilter = z.infer<typeof dailyFilterSchema>;
export type DailyFilterInput = z.input<typeof dailyFilterSchema>;

const httpsLink = z
  .string()
  .trim()
  .max(2000)
  .refine((s) => s === '' || /^https:\/\/\S+$/.test(s), 'Use a link that starts with https://');

export const dailyMessageSchema = z.object({
  day: z
    .number('Enter a day')
    .int('Use a whole number')
    .min(1, 'Days start at 1')
    .max(MAX_DAY, `Up to day ${MAX_DAY}`),
  sendAt: z.enum(TIMES as [string, ...string[]]),
  templateName: z.string().min(1, 'Choose a template').max(512),
  templateLang: z.string().min(1).max(16),
  /** Placeholder → value source; the server checks every placeholder has one. */
  params: z.record(z.string(), z.enum(VALUE_SOURCE_KEYS)),
  imageUrl: httpsLink,
  filter: dailyFilterSchema,
  isActive: z.boolean(),
});
export type DailyMessageInput = z.input<typeof dailyMessageSchema>;
export type DailyMessageValues = z.output<typeof dailyMessageSchema>;

/** The choices the board's filter offers, loaded by the page from the modules that own them. */
export type FilterChoices = {
  stages: { value: string; label: string }[];
  courses: { id: string; name: string }[];
  batches: { id: string; name: string }[];
  /** Custom button questions: "Goal" → Weight loss / Flexibility. */
  answers: { questionKey: string; title: string; options: { value: string; label: string }[] }[];
};
