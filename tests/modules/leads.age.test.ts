import { describe, expect, it } from 'vitest';
import { LEAD_AGES } from '../../src/modules/leads/constants/statuses';
import { ageRange } from '../../src/modules/leads/utils';
import { botMessageSchema, fillMessage } from '../../src/modules/settings/constants/messages';

const at = new Date('2026-11-14T12:00:00Z');
const hoursAgo = (h: number) => new Date(at.getTime() - h * 3_600_000);
/** Which age tabs a lead created `h` hours ago falls in. */
const tabsFor = (h: number) =>
  LEAD_AGES.filter((age) => {
    const { lte, gt } = ageRange(age, at);
    const created = hoursAgo(h);
    return created <= lte && created > gt;
  });

describe('lead age tabs', () => {
  it('every lead is in at most one tab, with the edges going to the older tab', () => {
    expect(tabsFor(2.9)).toEqual([]);
    expect(tabsFor(3)).toEqual(['3h']);
    expect(tabsFor(11.9)).toEqual(['3h']);
    expect(tabsFor(12)).toEqual(['12h']);
    expect(tabsFor(24)).toEqual(['24h']);
    expect(tabsFor(7 * 24)).toEqual(['7d']);
    expect(tabsFor(14 * 24)).toEqual(['14d']);
    expect(tabsFor(30 * 24)).toEqual(['1m']);
    expect(tabsFor(90 * 24)).toEqual(['3m']);
    expect(tabsFor(364 * 24)).toEqual(['3m']);
    expect(tabsFor(365 * 24)).toEqual([]);
  });
});

describe('bot messages', () => {
  it('fills known placeholders and leaves unknown ones visible', () => {
    expect(fillMessage('Hi {name}, {batch} {oops}', { name: 'Rahul', batch: 'Morning' })).toBe(
      'Hi Rahul, Morning {oops}',
    );
  });

  it('a link message must keep {link}', () => {
    expect(botMessageSchema.safeParse({ key: 'msg_trial_link', text: 'Welcome!' }).success).toBe(
      false,
    );
    expect(
      botMessageSchema.safeParse({ key: 'msg_trial_link', text: 'Join here: {link}' }).success,
    ).toBe(true);
    expect(botMessageSchema.safeParse({ key: 'msg_stuck', text: 'Reply HELP' }).success).toBe(true);
  });
});
