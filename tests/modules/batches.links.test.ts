import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { batchInputSchema, batchSchedule, isOngoing, needsTrialLink } from '@/modules/batches';
import { atClassTime } from '@/modules/core/utils';
import { StatusBadge } from '@/modules/core/components';

const valid = {
  courseId: '00000000-0000-4000-8000-000000000c01',
  name: 'Evening',
  daysOfWeek: [1],
  startTime: '19:00',
  endTime: '20:00',
  startDate: '2026-01-01',
  endDate: '2026-02-01',
};
const link = (trialLink: unknown, paidLink?: unknown) =>
  batchInputSchema.safeParse({ ...valid, trialLink, paidLink });

describe('batch link validation', () => {
  it.each(['https://us02web.zoom.us/j/81000000001?pwd=abc', 'https://zoom.us/my/room'])(
    'accepts %s',
    (url) => {
      expect(link(url).success).toBe(true);
      expect(link(undefined, url).success).toBe(true);
    },
  );

  it('both links are optional, and blank means none', () => {
    expect(batchInputSchema.safeParse(valid).success).toBe(true);
    expect(link('', '').success).toBe(true);
  });

  it('trims what was pasted', () => {
    expect(link('  https://zoom.us/j/1 \n').data?.trialLink).toBe('https://zoom.us/j/1');
  });

  it.each([
    'http://zoom.us/j/1',
    'zoom.us/j/1',
    'javascript:alert(1)',
    'https:zoom.us/j/1',
    'https://',
    'https://zoom.us/j/1 and a note',
    'ftp://zoom.us/j/1',
  ])('rejects %s', (url) => {
    expect(link(url).success).toBe(false);
    expect(link(undefined, url).success).toBe(false);
  });

  it('caps links at 500 characters', () => {
    const at = (n: number) => `https://zoom.us/${'x'.repeat(n - 'https://zoom.us/'.length)}`;
    expect(at(500)).toHaveLength(500);
    expect(link(at(500)).success).toBe(true);
    expect(link(at(501)).success).toBe(false);
  });
});

describe('missing trial link warning', () => {
  it('shows while the batch takes trials', () => {
    expect(needsTrialLink({ status: 'OPEN', trialLink: null })).toBe(true);
  });

  it('not once a link is set, or on a closed batch', () => {
    expect(needsTrialLink({ status: 'OPEN', trialLink: 'https://zoom.us/j/1' })).toBe(false);
    expect(needsTrialLink({ status: 'CLOSED', trialLink: null })).toBe(false);
  });

  it('the badge says it in words, in the warning tone', () => {
    const html = renderToStaticMarkup(createElement(StatusBadge, { status: 'NO_TRIAL_LINK' }));
    expect(html).toContain('No trial link');
    expect(html).toContain('text-warning');
  });
});

describe('optional times and dates', () => {
  it('blank times and dates are valid; an end before the start is not', () => {
    const blank = { ...valid, startTime: '', endTime: '', startDate: '', endDate: '' };
    expect(batchInputSchema.safeParse(blank).success).toBe(true);
    expect(batchInputSchema.safeParse({ ...blank, startTime: '19:00' }).success).toBe(true);
    expect(batchInputSchema.safeParse({ ...valid, endTime: '18:00' }).success).toBe(false);
  });

  it('all-day batches show no time', () => {
    expect(atClassTime('00:00')).toBe('');
    expect(atClassTime('19:00')).toBe(' at 7:00 PM IST');
    expect(batchSchedule({ daysOfWeek: [1, 2, 3], startTime: '00:00', endTime: '23:59' })).toBe(
      'Mon–Wed · All day',
    );
    expect(isOngoing(new Date('2099-12-31T00:00:00Z'))).toBe(true);
  });
});
