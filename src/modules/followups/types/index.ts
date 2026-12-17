import { z } from 'zod';
import { EVERY_UNITS, MAX_TEXT } from '../constants';
import { textProblem } from '../utils';

/**
 * The follow-up form, shared with its server action. `stage` is checked against the lead stages
 * on the server (the form gets its options from the page).
 */
export const followUpFormSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Write the message')
    .max(MAX_TEXT, `Keep it under ${MAX_TEXT} characters`)
    .superRefine((text, ctx) => {
      const problem = textProblem(text);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
  stage: z.string().min(1, 'Choose who gets it'),
  every: z
    .number({ error: 'Enter a number' })
    .int('Use a whole number')
    .min(1, 'At least 1')
    .max(365, 'At most 365'),
  unit: z.enum(EVERY_UNITS),
  isActive: z.boolean(),
});
export type FollowUpForm = z.infer<typeof followUpFormSchema>;
