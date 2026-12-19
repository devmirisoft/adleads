import 'server-only';
import { sendButtons } from '@/modules/messaging';
import type { BotStep, StepContext } from '../../types';
import { pickOption } from '../../utils';
import { askText, saveAnswer, sendOptions, withPrefix } from '../shared';

/** Custom questions are keyed "custom_<hex>"; the answer is saved under that key. */
export const isCustomKey = (key: string) => key.startsWith('custom_');

/** Longest free-text answer kept. */
const MAX_TEXT_ANSWER = 200;

/** Button ids carry the question key, so a tap on an older question's button never matches. */
const buttonsOf = ({ question }: StepContext) =>
  question.options.map((o) => ({ id: `${question.key}:${o.value}`, name: o.label, option: o }));

/** Every question an admin added: free text (any reply) or 1–3 buttons (tap or type one). */
export const customStep: BotStep = {
  key: 'custom',
  async ask(ctx, opts) {
    if (ctx.question.inputType !== 'BUTTONS') return askText(ctx, opts);
    await sendButtons(
      ctx.lead.id,
      {
        body: withPrefix(ctx.question.prompt, opts?.prefix),
        buttons: buttonsOf(ctx).map((b) => ({ id: b.id, title: b.name })),
      },
      sendOptions(ctx, opts),
    );
  },
  async handle(ctx, msg) {
    const { lead, question } = ctx;
    if (question.inputType === 'BUTTONS') {
      const picked = pickOption(buttonsOf(ctx), msg);
      if (!picked) return { result: 'retry', reason: 'Please tap one of the buttons.' };
      await saveAnswer(lead.id, question.key, picked.option.value, picked.option.label);
      return { result: 'next' };
    }
    const text = msg.kind === 'text' ? (msg.text ?? '').replace(/\s+/g, ' ').trim() : '';
    if (!text) return { result: 'retry', reason: 'Please reply with a message.' };
    const answer = text.slice(0, MAX_TEXT_ANSWER);
    await saveAnswer(lead.id, question.key, answer, answer);
    return { result: 'next' };
  },
};
