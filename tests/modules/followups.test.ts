import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runFollowUps } from '@/modules/followups';
import { saveFollowUp } from '@/modules/followups/services/rules';
import {
  dueMessage,
  everyLabel,
  sequenceLabel,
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

  it('labels a sequence and picks the message each lead is due', () => {
    const msgs = [{ afterHours: 0 }, { afterHours: 48 }, { afterHours: 72 }];
    expect(sequenceLabel(msgs.slice(0, 1), 168)).toBe('Every week');
    expect(sequenceLabel(msgs, 168)).toBe('3 messages over 5 days, then every week');
    expect(sequenceLabel(msgs.slice(0, 2), 24)).toBe('2 messages over 2 days, then every day');

    const at = new Date('2026-12-17T06:00:00Z');
    const ago = (h: number) => new Date(at.getTime() - h * HOUR);
    expect(dueMessage(msgs, 168, 0, null, at)).toBe(msgs[0]);
    expect(dueMessage(msgs, 168, 1, ago(47), at)).toBeNull();
    expect(dueMessage(msgs, 168, 1, ago(48), at)).toBe(msgs[1]);
    expect(dueMessage(msgs, 168, 2, ago(72), at)).toBe(msgs[2]);
    expect(dueMessage(msgs, 168, 3, ago(167), at)).toBeNull(); // then the last one, weekly
    expect(dueMessage(msgs, 168, 9, ago(168), at)).toBe(msgs[2]);
    expect(dueMessage([], 168, 0, null, at)).toBeNull();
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

  const msg = (text: string, every = 1) => ({ text, every, unit: 'days' as const });
  const form = (...messages: (ReturnType<typeof msg> & { id?: string })[]) => ({
    messages,
    stage: 'no_join',
    every: 1,
    unit: 'days' as const,
    isActive: true,
  });
  /** As if `h` hours had passed since everything we sent. */
  const later = async (h: number) => {
    await db.$executeRaw`UPDATE follow_up_sends SET sent_at = sent_at - make_interval(hours => ${h}::int)`;
    await db.$executeRaw`UPDATE messages SET created_at = created_at - make_interval(hours => ${h}::int)`;
  };

  it('sends plain text inside the 24 h window, the approved template outside it, then waits', async () => {
    await seedBasics();
    const text = 'Hi {name}, your {course} seat is still open. Reply YES to book.';
    const older = await saveFollowUp(null, '24h', form(msg(text))); // fake WhatsApp approves at once
    const fresh = await saveFollowUp(null, '3h', form(msg(text)));
    expect(older.messages[0]).toMatchObject({ review: 'APPROVED', liveText: text });

    const quiet = await lead('DROPPED', 48, 47); // 24 h–7 d tab, window closed
    const chatting = await lead('ASKING', 5, 1); // 3–12 h tab, wrote an hour ago
    const optedOut = await lead('DROPPED', 48, 47);
    await db.lead.update({ where: { id: optedOut.id }, data: { optedOutAt: new Date() } });
    const paid = await lead('ENROLLED', 48, 47); // not "No join"

    expect((await runFollowUps()).sent).toBe(2);

    const [template] = await outgoing(quiet.id);
    expect(template).toMatchObject({
      type: 'TEMPLATE',
      templateName: older.messages[0].liveTemplateName,
    });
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

  it('runs a sequence: each message after its wait, then the last one again', async () => {
    await seedBasics();
    const rule = await saveFollowUp(null, '24h', {
      ...form(msg('Hi {name}, one.'), msg('Hi {name}, two.', 2), msg('Hi {name}, three.', 3)),
      unit: 'weeks', // then message 3 every week
    });
    const quiet = await lead('DROPPED', 48, 47); // window closed: each message's own template
    const sent = async () =>
      (await outgoing(quiet.id)).map((m) => [m.templateName, (m.body as { text: string }).text]);
    const [one, two, three] = rule.messages.map((m) => m.liveTemplateName);

    expect((await runFollowUps()).sent).toBe(1);
    expect(await sent()).toEqual([[one, 'Hi Priya, one.']]);

    // Message 2 isn't approved yet: the sequence waits, and nothing is recorded.
    const approved = { review: 'APPROVED' as const, liveTemplateName: two };
    await db.followUpMessage.update({
      where: { id: rule.messages[1].id },
      data: { review: 'PENDING', templateId: null, liveTemplateName: null }, // still in review
    });
    await later(48);
    expect((await runFollowUps()).sent).toBe(0);
    expect(await db.followUpSend.count()).toBe(1);
    await db.followUpMessage.update({ where: { id: rule.messages[1].id }, data: approved });
    expect((await runFollowUps()).sent).toBe(1);

    await later(71);
    expect((await runFollowUps()).sent).toBe(0); // 3 days after message 2, not before
    await later(1);
    expect((await runFollowUps()).sent).toBe(1);
    await later(167);
    expect((await runFollowUps()).sent).toBe(0);
    await later(1);
    expect((await runFollowUps()).sent).toBe(1);

    expect(await sent()).toEqual([
      [one, 'Hi Priya, one.'],
      [two, 'Hi Priya, two.'],
      [three, 'Hi Priya, three.'],
      [three, 'Hi Priya, three.'],
    ]);
  });

  it('editing keeps unchanged messages, sends only changed ones to Meta, and renumbers', async () => {
    await seedBasics();
    const rule = await saveFollowUp(
      null,
      '24h',
      form(msg('Hi {name}, one.'), msg('Hi {name}, two.')),
    );
    const [m1, m2] = rule.messages;
    const keep = (m: typeof m1, every = 1) => ({
      id: m.id,
      text: m.text,
      every,
      unit: 'days' as const,
    });

    const edited = await saveFollowUp(rule.id, '24h', {
      ...form(
        keep(m1),
        { ...keep(m2, 3), text: 'Hi {name}, two again.' },
        msg('Hi {name}, three.'),
      ),
    });
    expect(edited.messages.map((m) => [m.position, m.afterHours, m.text])).toEqual([
      [1, 0, 'Hi {name}, one.'],
      [2, 72, 'Hi {name}, two again.'],
      [3, 24, 'Hi {name}, three.'],
    ]);
    expect(edited.messages[0].templateName).toBe(m1.templateName); // not sent to Meta again
    expect(edited.messages[1].templateName).not.toBe(m2.templateName);

    const m3 = edited.messages[2];
    const trimmed = await saveFollowUp(rule.id, '24h', form(keep(m1), keep(m3)));
    expect(trimmed.messages.map((m) => [m.id, m.position])).toEqual([
      [m1.id, 1],
      [m3.id, 2],
    ]);
  });

  it('3–12 h and 12–24 h follow-ups never go to Meta, and skip leads who never wrote', async () => {
    await seedBasics();
    const text = 'Hi {name}, any questions about {course}?';
    const rule = await saveFollowUp(null, '12h', form(msg(text)));
    const [m] = rule.messages;
    expect(m).toMatchObject({ templateId: null, liveTemplateName: null }); // never submitted
    // Saved before this change: an approved template must not reach them either.
    await db.followUpMessage.update({
      where: { id: m.id },
      data: { liveText: text, liveTemplateName: 'follow_up_old' },
    });
    const chatting = await lead('ASKING', 15, 15);
    const imported = await lead('ASKING', 15, 15);
    await db.lead.update({ where: { id: imported.id }, data: { lastInboundAt: null } });

    expect((await runFollowUps()).sent).toBe(1);
    expect(await outgoing(chatting.id)).toMatchObject([{ type: 'TEXT' }]);
    expect(await outgoing(imported.id)).toEqual([]);

    const edited = await saveFollowUp(
      rule.id,
      '12h',
      form({ id: m.id, text: 'Hi {name}, still keen on {course}?', every: 1, unit: 'days' }),
    );
    expect(edited.messages[0]).toMatchObject({ templateName: '', templateId: null });
  });

  it('keeps the approved version for leads outside the window while a new text waits', async () => {
    await seedBasics();
    const first = 'Hi {name}, seats for {course} are open this week.';
    const rule = await saveFollowUp(null, '24h', form(msg(first)));
    // As if Meta were still reviewing an edit: the live version must not change.
    await db.followUpMessage.update({
      where: { id: rule.messages[0].id },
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
