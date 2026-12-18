import 'server-only';
import { db } from '@/lib/db';
import type { BotStep } from '../../types';
import { isNotAName, parseNameAge } from '../../utils';
import { askText, saveAnswer } from '../shared';

// Starts with a letter; then letters, spaces and ' - . ("D'Souza", "Anne-Marie", "R. K. Sharma").
const DEFAULT_NAME = /^\p{L}[\p{L}\p{M} '’.-]{1,59}$/u;

/**
 * Step 1: free-text name, 2–60 characters. "Name …" / "My name is …" is stripped off. An age in the
 * same reply ("Heena, age 29") or sent before the name is saved, and the engine skips the age question.
 */
export const nameStep: BotStep = {
  key: 'name',
  ask: askText,
  async handle({ lead, question }, msg) {
    const { name, age } = parseNameAge(msg.kind === 'text' ? (msg.text ?? '') : '');
    if (age) await saveAnswer(lead.id, 'age', String(age), String(age));
    const pattern = question.validationRegex
      ? new RegExp(question.validationRegex, 'u')
      : DEFAULT_NAME;
    if (!pattern.test(name) || isNotAName(name)) {
      return {
        result: 'retry',
        reason: age ? 'Thanks! Now please send your full name.' : '',
      };
    }
    await db.lead.update({ where: { id: lead.id }, data: { name } });
    await saveAnswer(lead.id, 'name', name, name);
    return { result: 'next' }; // the engine skips the age question once an age is saved
  },
};
