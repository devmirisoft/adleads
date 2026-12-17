import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runFollowUps } from '@/modules/followups';
import { saveFollowUp } from '@/modules/followups/services/rules';
import {
  everyLabel,
  fillText,
  leadValues,
  textProblem,
  toTemplate,
} from '../../src/modules/followups/utils';
import { db, hasTestDb, makeLead, resetDb, seedBasics } from '../helpers/db';

// Follow-ups only go out 9 AM–9 PM IST; pin the hour so the test passes at any time of day.
vi.mock('@/modules/core/utils', async (original) => ({
  ...(await original<typeof import('@/modules/core/utils')>()),
  istHour: () => 12,
}));

describe('follow-up text', () => {
  it('numbers every placeholder in order for Meta, and fills them per lead', () => {
    const text = 'Hi {name}, {course} starts soon. See you, {name}!';
    expect(toTemplate(text)).toEqual({
      body: 'Hi {{1}}, {{2}} starts soon. See you, {{3}}!',
      vars: ['name', 'course', 'name'],
    });
    const values = leadValues({
      name: 'Rahul Sharma',
      profileName: null,
      course: { name: 'Yoga' },
    });
    expect(fillText(text, values)).toBe('Hi Rahul, Yoga starts soon. See you, Rahul!');
    expect(leadValues({ name: null, profileName: '  ', course: null })).toEqual({
      name: 'there',
      course: 'our classes',
    });
  });

  it('refuses what Meta would reject', () => {
    expect(textProblem('Hi {name}, your {course} seat is waiting.')).toBeNull();
    expect(textProblem('Hi {batch}!')).toMatch(/\{batch\} isn't a placeholder/);
    expect(textProblem('{name}, come back!')).toMatch(/Start with a word/);
    expect(textProblem('Your seat is waiting {name}')).toMatch(/End with a word/);
    expect(textProblem('Hi {name} {course} is open.')).toMatch(/two in a row/);
  });

  it('labels intervals with the biggest whole unit', () => {
    expect([1, 6, 24, 48, 168, 336, 720, 1440].map(everyLabel)).toEqual([
      'Every hour',
      'Every 6 hours',
      'Every day',
      'Every 2 days',
      'Every week',
      'Every 2 weeks',
      'Every month',
      'Every 2 months',
    ]);
  });
});

const HOUR = 3_600_000;
const hoursAgo = (h: number) => new Date(Date.now() - h * HOUR);

describe.skipIf(!hasTestDb)('runFollowUps()', () => {
  beforeEach(async () => {
    await resetDb();
  });

  /** A lead `ageHours` old who last wrote `silentHours` ago. */
  async function lead(
    status: Parameters<typeof makeLead>[0],
    ageHours: number,
    silentHours: number,
  ) {
    const course = await db.course.findFirstOrThrow();
    const l = await makeLead(status, { courseId: course.id, name: 'Priya Nair' });
    return db.lead.update({
      where: { id: l.id },
      data: { createdAt: hoursAgo(ageHours), lastInboundAt: hoursAgo(silentHours) },
    });
  }
  const outgoing = (leadId: string) =>
    db.message.findMany({ where: { leadId, direction: 'OUT' }, orderBy: { createdAt: 'asc' } });

  it('sends plain text inside the 24 h window, the approved template outside it, then waits', async () => {
    await seedBasics();
    const text = 'Hi {name}, your {course} seat is still open. Reply YES to book.';
    const form = { text, stage: 'no_join', every: 1, unit: 'days' as const, isActive: true };
    const older = await saveFollowUp(null, '24h', form); // fake WhatsApp approves at once
    const fresh = await saveFollowUp(null, '3h', form);
    expect(older).toMatchObject({ review: 'APPROVED', liveText: text });

    const quiet = await lead('DROPPED', 48, 47); // 24 h–7 d tab, window closed
    const chatting = await lead('ASKING', 5, 1); // 3–12 h tab, wrote an hour ago
    const optedOut = await lead('DROPPED', 48, 47);
    await db.lead.update({ where: { id: optedOut.id }, data: { optedOutAt: new Date() } });
    const paid = await lead('ENROLLED', 48, 47); // not "No join"

    expect((await runFollowUps()).sent).toBe(2);

    const [template] = await outgoing(quiet.id);
    expect(template).toMatchObject({ type: 'TEMPLATE', templateName: older.liveTemplateName });
    expect(template.body).toMatchObject({
      params: ['Priya', 'Spoken English'],
      text: 'Hi Priya, your Spoken English seat is still open. Reply YES to book.',
    });
    const [plain] = await outgoing(chatting.id);
    expect(plain).toMatchObject({ type: 'TEXT', templateName: null });
    expect(await db.followUpSend.count({ where: { followUpId: fresh.id } })).toBe(1);
    expect(await outgoing(optedOut.id)).toEqual([]);
    expect(await outgoing(paid.id)).toEqual([]);

    // Nothing again until the rule's interval has passed…
    expect((await runFollowUps()).sent).toBe(0);
    // …and the lead hasn't heard from us for MIN_GAP_HOURS.
    await db.followUpSend.updateMany({ data: { sentAt: hoursAgo(25) } });
    expect((await runFollowUps()).sent).toBe(0);
    await db.message.updateMany({ data: { createdAt: hoursAgo(3) } });
    expect((await runFollowUps()).sent).toBe(2);
    expect(await outgoing(quiet.id)).toHaveLength(2);
  });

  it('3–12 h and 12–24 h follow-ups never go to Meta, and skip leads who never wrote', async () => {
    await seedBasics();
    const text = 'Hi {name}, any questions about {course}?';
    const form = { text, stage: 'no_join', every: 1, unit: 'days' as const, isActive: true };
    const rule = await saveFollowUp(null, '12h', form);
    expect(rule).toMatchObject({ templateId: null, liveTemplateName: null }); // never submitted
    // Saved before this change: an approved template must not reach them either.
    await db.followUp.update({
      where: { id: rule.id },
      data: { liveText: text, liveTemplateName: 'follow_up_old' },
    });
    const chatting = await lead('ASKING', 15, 15);
    const imported = await lead('ASKING', 15, 15);
    await db.lead.update({ where: { id: imported.id }, data: { lastInboundAt: null } });

    expect((await runFollowUps()).sent).toBe(1);
    expect(await outgoing(chatting.id)).toMatchObject([{ type: 'TEXT' }]);
    expect(await outgoing(imported.id)).toEqual([]);

    await saveFollowUp(rule.id, '12h', { ...form, text: 'Hi {name}, still keen on {course}?' });
    expect(await db.followUp.findUniqueOrThrow({ where: { id: rule.id } })).toMatchObject({
      templateName: '',
      templateId: null,
    });
  });

  it('keeps the approved version for leads outside the window while a new text waits', async () => {
    await seedBasics();
    const first = 'Hi {name}, seats for {course} are open this week.';
    const form = { text: first, stage: 'no_join', every: 1, unit: 'days' as const, isActive: true };
    const rule = await saveFollowUp(null, '24h', form);
    // As if Meta were still reviewing an edit: the live version must not change.
    await db.followUp.update({
      where: { id: rule.id },
      data: {
        text: 'Hi {name}, new offer on {course} today.',
        review: 'PENDING',
        templateId: null,
      },
    });
    const quiet = await lead('DROPPED', 48, 47);
    const chatting = await lead('DROPPED', 30, 2);

    expect((await runFollowUps()).sent).toBe(2);
    const [old] = await outgoing(quiet.id);
    expect(old.body).toMatchObject({
      text: 'Hi Priya, seats for Spoken English are open this week.',
    });
    const [latest] = await outgoing(chatting.id);
    expect(latest.body).toMatchObject({ text: 'Hi Priya, new offer on Spoken English today.' });
  });
});
