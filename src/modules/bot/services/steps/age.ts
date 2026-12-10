import 'server-only';
import type { BotStep } from '../../types';
import { parseNameAge } from '../../utils';
import { askText, saveAnswer } from '../shared';

/** Step 2: age in years ("42", "Age 42", "42 saal"). Skipped when it came with the name. */
export const ageStep: BotStep = {
  key: 'age',
  ask: askText,
  async handle({ lead }, msg) {
    const { age } = parseNameAge(msg.kind === 'text' ? (msg.text ?? '') : '');
    if (!age)
      return { result: 'retry', reason: 'Please reply with your age as a number, like 32.' };
    await saveAnswer(lead.id, 'age', String(age), String(age));
    return { result: 'next' };
  },
};
