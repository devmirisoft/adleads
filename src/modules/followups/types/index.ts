import { z } from 'zod';
import { EVERY_UNITS, MAX_MESSAGES, MAX_TEXT } from '../constants';
import { textProblem } from '../utils';

const count = z
  .number({ error: 'Enter a number' })
  .int('Use a whole number')
  .min(1, 'At least 1')
  .max(365, 'At most 365');

/** One message of the sequence. `id` when it's already saved; message 1's wait is ignored. */
export const followUpMessageSchema = z.object({
  id: z.uuid().optional(),
  text: z
    .string()
    .trim()
    .min(1, 'Write the message')
    .max(MAX_TEXT, `Keep it under ${MAX_TEXT} characters`)
    .superRefine((text, ctx) => {
      const problem = textProblem(text);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
  every: count,
  unit: z.enum(EVERY_UNITS),
});

/**
 * The follow-up form, shared with its server action. `stage` is checked against the lead stages
 * on the server (the form gets its options from the page). `every`/`unit`: how often the last
 * message repeats once the sequence has run.
 */
export const followUpFormSchema = z.object({
  messages: z
    .array(followUpMessageSchema)
    .min(1, 'Add a message')
    .max(MAX_MESSAGES, `At most ${MAX_MESSAGES} messages`),
  stage: z.string().min(1, 'Choose who gets it'),
  every: count,
  unit: z.enum(EVERY_UNITS),
  isActive: z.boolean(),
});
export type FollowUpForm = z.infer<typeof followUpFormSchema>;
