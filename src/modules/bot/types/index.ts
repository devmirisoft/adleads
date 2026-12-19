import { z } from 'zod';
import type { Lead, Question, QuestionOption } from '@/generated/prisma/client';
import type { InboundMessage } from '@/modules/messaging';

export type StepKey = 'name' | 'age' | 'course' | 'batch' | 'confirm';

export type StepResult =
  | { result: 'next' }
  /** Invalid answer: re-ask with this hint (a repeat miss also points to HELP). */
  | { result: 'retry'; reason: string }
  | { result: 'goto'; step: StepKey }
  /** The step finished the conversation itself (e.g. waitlisted). */
  | { result: 'done' };

export type StepContext = { lead: Lead; question: Question & { options: QuestionOption[] } };

export type AskOptions = {
  /** Shown before the prompt, e.g. the welcome text, a nudge or a hint. */
  prefix?: string;
  /** Marks the message as a re-ask after an invalid answer. */
  retry?: boolean;
  sentBy?: 'bot' | 'cron';
};

export interface BotStep {
  /** A built-in step, or "custom" for the one step that runs every admin-added question. */
  key: StepKey | 'custom';
  ask(ctx: StepContext, opts?: AskOptions): Promise<void>;
  handle(ctx: StepContext, msg: InboundMessage): Promise<StepResult>;
}

/** WhatsApp reply buttons: at most 3, each title up to 20 characters. */
export const MAX_BUTTONS = 3;

const buttonLabel = z
  .string()
  .trim()
  .min(1, 'Label can’t be empty')
  .max(20, 'WhatsApp buttons fit 20 characters');
const prompt = z
  .string()
  .trim()
  .min(1, 'Write the question')
  .max(900, 'Keep it under 900 characters');
const title = z
  .string()
  .trim()
  .min(1, 'Give the question a short name')
  .max(40, 'Keep the name under 40 characters');

/**
 * Shared by the question editor and its action. Built-in questions: option values stay fixed (the
 * bot logic keys on them), only labels change. Custom questions: options may be added (no id),
 * renamed or removed, and the title changes.
 */
export const questionUpdateSchema = z.object({
  title: title.optional(),
  prompt,
  isActive: z.boolean(),
  options: z.array(z.object({ id: z.uuid().optional(), label: buttonLabel })),
});
export type QuestionUpdate = z.infer<typeof questionUpdateSchema>;

/** "Add question": free text, or 1–3 buttons. */
export const newQuestionSchema = z
  .object({
    title,
    prompt,
    inputType: z.enum(['TEXT', 'BUTTONS']),
    options: z.array(z.object({ label: buttonLabel })),
  })
  .superRefine((q, ctx) => {
    if (q.inputType === 'BUTTONS' && (q.options.length < 1 || q.options.length > MAX_BUTTONS)) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add 1 to 3 buttons' });
    }
  });
export type NewQuestion = z.infer<typeof newQuestionSchema>;
