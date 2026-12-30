import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@/generated/prisma/client';
import { runJobsNow } from '@/app/_jobs/handlers';
import { now } from '@/lib/clock';
import { askCourseOnDay7, runNudges } from '@/modules/bot';
import { addQuestion, deleteQuestion, reorderQuestions } from '@/modules/bot/services/script';
import { addDays, istDate } from '@/modules/core/utils';
import { whatsapp } from '@/lib/whatsapp/client';
import { recordWebhook } from '@/modules/jobs';
import {
  buildMetaPayload,
  metaEventKey,
  sendText,
  type MessageBody,
  type SimulatedInbound,
} from '@/modules/messaging';
import { db, hasTestDb, resetDb, seedBasics, TRIAL_LINK } from '../helpers/db';

// Replays WhatsApp webhooks through the real pipeline: store event → processWebhook job → bot.
const WA = '919812345678'; // the sender in tests/fixtures/meta/text_with_referral.json
const PHONE = `+${WA}`;
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/meta/${name}.json`, import.meta.url), 'utf8'),
  ) as Prisma.InputJsonValue;

async function deliver(payload: Prisma.InputJsonValue) {
  await recordWebhook('META', metaEventKey(payload, JSON.stringify(payload)), payload);
  const { failed } = await runJobsNow();
  expect(failed).toEqual([]);
}
const say = (message: SimulatedInbound) =>
  deliver(buildMetaPayload({ waId: WA, profileName: 'Rahul', message }) as Prisma.InputJsonValue);
const lead = () => db.lead.findUniqueOrThrow({ where: { phoneE164: PHONE } });
const lastOut = async () => {
  const m = await db.message.findFirst({
    where: { lead: { phoneE164: PHONE }, direction: 'OUT' },
    orderBy: { createdAt: 'desc' },
  });
  return (m?.body ?? {}) as MessageBody;
};
const outCount = () =>
  db.message.count({ where: { lead: { phoneE164: PHONE }, direction: 'OUT' } });

/** Hi (from an ad) → valid name → course list. */
async function startAndName() {
  await deliver(fixture('text_with_referral'));
  await say({ kind: 'text', text: 'Rahul Sharma' });
}

/**
 * A morning batch beside the seeded evening one, so the lead gets Morning / Evening buttons.
 * With only one time open the bot books it without asking.
 */
const addMorning = async () =>
  db.batch.create({
    data: {
      courseId: (await db.course.findFirstOrThrow({ orderBy: { sortOrder: 'asc' } })).id,
      name: 'Morning Mon–Fri',
      daysOfWeek: [1, 2, 3, 4, 5],
      startTime: '07:00',
      endTime: '08:00',
      startDate: new Date('2026-01-01'),
      endDate: new Date('2099-12-31'),
      trialLink: TRIAL_LINK,
    },
  });

describe.skipIf(!hasTestDb)('bot engine', () => {
  let ids: Awaited<ReturnType<typeof seedBasics>>;
  beforeEach(async () => {
    await resetDb();
    ids = await seedBasics();
  });

  it('full script: Hi → name → course → Evening → Confirm → trial link', async () => {
    await addMorning();
    await deliver(fixture('text_with_referral'));
    let l = await lead();
    expect(l).toMatchObject({
      status: 'ASKING',
      source: 'CTWA_AD',
      adId: '120210000000001',
      currentStep: 1,
    });
    expect((await lastOut()).text).toContain("What's your full name?");

    // Same webhook redelivered: stored once, no second reply.
    const n = await outCount();
    await deliver(fixture('text_with_referral'));
    expect(await outCount()).toBe(n);

    await say({ kind: 'text', text: 'Rahul Sharma' });
    expect((await lastOut()).rows?.map((r) => r.id)).toEqual([ids.course.id]);

    await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
    expect((await lastOut()).buttons).toEqual([
      { id: 'morning', title: 'Morning' },
      { id: 'evening', title: 'Evening' },
    ]);

    await say({ kind: 'button', id: 'evening', title: 'Evening' });
    expect((await lastOut()).buttons?.map((b) => b.id)).toEqual(['confirm', 'change']);

    await say({ kind: 'button', id: 'confirm', title: 'Confirm' });
    l = await lead();
    expect(l).toMatchObject({ status: 'TRIAL_ACTIVE', name: 'Rahul Sharma', currentStep: null });
    const e = await db.enrollment.findFirstOrThrow({ where: { leadId: l.id } });
    expect(e.zoomJoinUrl).toBe(TRIAL_LINK);
    const sent = (await lastOut()).text;
    expect(sent).toContain(TRIAL_LINK);
    expect(sent).toContain('for your trial days');
    expect(sent).toContain('regular class link after payment');
    const answers = await db.answer.findMany({ where: { leadId: l.id } });
    expect(answers.map((a) => a.questionKey).sort()).toEqual(['batch', 'course', 'name']);
  });

  it('shows "typing…" before a bot reply, but not once a person has the chat', async () => {
    const markRead = vi.spyOn(whatsapp, 'markRead');
    await deliver(fixture('text_with_referral'));
    expect(markRead).toHaveBeenCalledOnce();
    expect(markRead).toHaveBeenLastCalledWith(expect.any(String), { typing: true });

    await db.lead.update({ where: { phoneE164: PHONE }, data: { needsHuman: true } });
    markRead.mockClear();
    await say({ kind: 'text', text: 'Anyone there?' });
    expect(markRead).not.toHaveBeenCalled();
    markRead.mockRestore();
  });

  it('two senders in one batch become two separate leads and threads', async () => {
    await deliver(fixture('multi_entry'));
    const leads = await db.lead.findMany({
      include: { messages: { where: { direction: 'IN' } } },
      orderBy: { phoneE164: 'asc' },
    });
    expect(leads.map((l) => [l.phoneE164, l.messages.length])).toEqual([
      ['+919810000001', 1],
      ['+919810000002', 1],
    ]);
  });

  it('events with nothing to do are processed with a note and never retried', async () => {
    await deliver({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'calls', value: { calls: [{ id: 'c1' }] } }] }],
    });
    await deliver({ object: 'page', entry: [] });
    const events = await db.webhookEvent.findMany({ orderBy: { id: 'asc' } });
    expect(events.map((e) => [!!e.processedAt, e.error])).toEqual([
      [true, 'Ignored field: calls'],
      [true, 'Not a WhatsApp Business webhook'],
    ]);
    expect(await db.job.count({ where: { status: { not: 'DONE' } } })).toBe(0);
  });

  it('a failed send keeps the reason on the message and puts the lead in the inbox', async () => {
    await deliver(fixture('text_with_referral'));
    const { id } = await lead();
    expect((await lead()).needsHuman).toBe(false);

    // Rejected on the way out (the fake enforces Meta's limits).
    await expect(sendText(id, 'x'.repeat(5000), { sentBy: 'bot' })).rejects.toThrow();
    const failed = await db.message.findFirstOrThrow({ where: { leadId: id, status: 'FAILED' } });
    expect(failed.errorCode).toContain('WhatsAppLimitError');
    expect((await lead()).needsHuman).toBe(true);

    // Rejected later, by a delivery receipt.
    await db.lead.update({ where: { id }, data: { needsHuman: false } });
    const sent = await db.message.findFirstOrThrow({ where: { leadId: id, status: 'SENT' } });
    await deliver({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                statuses: [
                  {
                    id: sent.waMessageId,
                    status: 'failed',
                    errors: [{ code: 131026, title: 'Message undeliverable' }],
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(await db.message.findUniqueOrThrow({ where: { id: sent.id } })).toMatchObject({
      status: 'FAILED',
      errorCode: '131026: Message undeliverable',
    });
    expect((await lead()).needsHuman).toBe(true);
  });

  it('invalid answers never stop the script: HELP hint from the 2nd miss, staff flagged quietly from the 3rd', async () => {
    await deliver(fixture('text_with_referral'));
    await say({ kind: 'text', text: 'x' });
    const hint = await lastOut();
    expect(hint.text).toMatch(/^Please reply with just your full name/);
    expect(hint.text).not.toContain('HELP');
    expect(hint.retryStep).toBe(1);

    for (const [text, flagged] of [
      ['12345', false],
      ['???', true],
      ['Hi', true],
    ] as const) {
      await say({ kind: 'text', text });
      const again = await lastOut();
      expect(again.text).toMatch(/^Please reply with just your full name/);
      expect(again.text).toContain('Reply HELP');
      expect((await lead()).needsHuman).toBe(flagged);
    }
    // Flagged without telling the lead: every reply was a re-ask.
    const outs = await db.message.findMany({
      where: { lead: { phoneE164: PHONE }, direction: 'OUT' },
    });
    expect(JSON.stringify(outs)).not.toContain('Someone from our team');

    await say({ kind: 'text', text: 'Rahul Sharma' });
    expect((await lastOut()).button).toBe('Choose course');
  });

  it('typed answers work: course by name, "evening batch", "ok" to confirm', async () => {
    await addMorning();
    await startAndName();
    await say({ kind: 'text', text: 'spoken english please' });
    expect((await lastOut()).buttons?.map((b) => b.id)).toEqual(['morning', 'evening']);
    await say({ kind: 'text', text: 'evening batch' });
    expect((await lastOut()).buttons?.map((b) => b.id)).toEqual(['confirm', 'change']);
    await say({ kind: 'text', text: 'ok' });
    expect((await lead()).status).toBe('TRIAL_ACTIVE');
  });

  it('CHANGE BATCH goes back to the time buttons, keeping the course', async () => {
    await addMorning();
    await startAndName();
    await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
    await say({ kind: 'button', id: 'evening', title: 'Evening' });
    await say({ kind: 'text', text: 'change batch' });
    const out = await lastOut();
    expect(out.buttons?.map((b) => b.id)).toEqual(['morning', 'evening']);
    expect(out.text).toMatch(/^No problem, let’s change that/);
  });

  it('a flagged lead still gets an answer, but the bot never talks over staff', async () => {
    await startAndName();
    const { id } = await lead();
    await db.lead.update({ where: { id }, data: { needsHuman: true } }); // flagged for another reason
    await say({ kind: 'text', text: 'HELP' });
    expect((await lastOut()).text).toContain('Someone from our team will reply');

    // A burst of messages gets one reply.
    const n = await outCount();
    await say({ kind: 'text', text: 'help' });
    expect(await outCount()).toBe(n);

    await sendText(id, 'Hi Rahul, Priya here.', { sentBy: 'staff-user-id' });
    await say({ kind: 'text', text: 'HELP' });
    expect((await lastOut()).text).toBe('Hi Rahul, Priya here.');
  });

  it('a keyword turned off in Settings is read as a normal reply', async () => {
    await db.setting.upsert({
      where: { key: 'keywords_off' },
      create: { key: 'keywords_off', value: ['HELP', 'CHANGE BATCH'] },
      update: { value: ['HELP', 'CHANGE BATCH'] },
    });
    await addMorning();
    await startAndName();
    await say({ kind: 'text', text: 'HELP' });
    expect((await lead()).needsHuman).toBe(false);
    expect((await lastOut()).button).toBe('Choose course'); // asked again, not handed over

    await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
    await say({ kind: 'text', text: 'change batch' });
    expect((await lastOut()).text).toMatch(/^Please tap Morning or Evening\./); // a wrong time answer

    await say({ kind: 'text', text: 'AGENT' }); // still on
    expect((await lead()).needsHuman).toBe(true);
  });

  it('Change at confirm loops back to the course list', async () => {
    await addMorning();
    await startAndName();
    await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
    await say({ kind: 'button', id: 'evening', title: 'Evening' });
    await say({ kind: 'button', id: 'change', title: 'Change' });
    expect((await lastOut()).button).toBe('Choose course');
    expect((await lead()).currentStep).toBe(2);

    await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
    await say({ kind: 'button', id: 'evening', title: 'Evening' });
    await say({ kind: 'button', id: 'confirm', title: 'Confirm' });
    expect((await lead()).status).toBe('TRIAL_ACTIVE');
  });

  it('24 h of silence flags the lead for staff once, without dropping them', async () => {
    await startAndName();
    const { id } = await lead();
    const quietFor = (h: number) =>
      db.lead.update({
        where: { id },
        data: { lastInboundAt: new Date(Date.now() - h * 3_600_000) },
      });
    await quietFor(25);
    expect((await runNudges()).handedOver).toBe(1);
    expect(await lead()).toMatchObject({ status: 'ASKING', needsHuman: true });

    await db.lead.update({ where: { id }, data: { needsHuman: false } }); // staff clear it
    expect((await runNudges()).handedOver).toBe(0);
    expect((await lead()).needsHuman).toBe(false);

    // They answer, then go quiet again: flagged again.
    await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
    await quietFor(25);
    expect((await runNudges()).handedOver).toBe(1);
    expect((await lead()).needsHuman).toBe(true);
  });

  it('STOP opts out and the bot goes silent', async () => {
    await startAndName();
    await say({ kind: 'text', text: 'STOP' });
    const l = await lead();
    expect(l.status).toBe('OPTED_OUT');
    expect(l.optedOutAt).not.toBeNull();
    const n = await outCount();
    await say({ kind: 'text', text: 'Hi again' });
    expect(await outCount()).toBe(n);
    expect(await db.message.count({ where: { leadId: l.id, direction: 'IN' } })).toBe(4); // still logged
  });

  describe('which courses are offered', () => {
    /**
     * A second course, so hiding the first still leaves a list to look at. Morning and evening
     * batches, so picking it shows the time buttons.
     */
    async function otherCourse() {
      const course = await db.course.create({
        data: { name: 'Python Basics', description: 'Start coding', feePaise: 100, sortOrder: 2 },
      });
      const batch = (name: string, startTime: string, endTime: string) =>
        db.batch.create({
          data: {
            courseId: course.id,
            name,
            daysOfWeek: [6, 7],
            startTime,
            endTime,
            startDate: new Date('2026-01-01'),
            endDate: new Date('2099-12-31'),
            trialLink: 'https://zoom.example/j/py',
          },
        });
      await batch('Python Weekend Evening', '18:00', '19:00');
      return { course, batch: await batch('Python Weekend', '10:00', '11:00') };
    }
    /** Seats are unlimited, so only this waitlists: the batches close while the lead is picking. */
    async function batchClosesMidPick(courseId: string) {
      await db.batch.updateMany({ where: { courseId }, data: { status: 'CLOSED' } });
      await say({ kind: 'text', text: 'hmm' }); // not a pick → the batch list is asked again
    }

    it('a batch that closes while the lead is picking waitlists them and flags staff', async () => {
      await addMorning();
      await startAndName();
      await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
      await batchClosesMidPick(ids.course.id);

      const l = await lead();
      expect(l).toMatchObject({ status: 'WAITLISTED', needsHuman: true, currentStep: null });
      const { text } = await lastOut();
      expect(text).toContain(
        'There are currently no available seats in Spoken English. Our team will follow up with you.',
      );
      expect(text).not.toContain('as soon as a seat opens');
      const trail = await db.leadEvent.findMany({
        where: { leadId: l.id },
        orderBy: { id: 'asc' },
      });
      expect(trail.map((e) => e.toStatus)).toEqual(['NEW', 'ASKING', 'QUALIFIED', 'WAITLISTED']);
    });

    it.each([
      ['closed', { status: 'CLOSED' as const }],
      ['ended', { endDate: new Date('2020-01-01') }],
    ])('a course whose only batch is %s is hidden', async (_name, change) => {
      await db.batch.update({ where: { id: ids.batch.id }, data: change });
      await otherCourse();
      await startAndName();
      const list = JSON.stringify(await lastOut());
      expect(list).toContain('Python Basics');
      expect(list).not.toContain('Spoken English');
    });

    it('a course with no batches is hidden', async () => {
      const empty = await db.course.create({
        data: { name: 'No Batches', description: 'Nothing yet', feePaise: 100, sortOrder: 3 },
      });
      await startAndName();
      expect(JSON.stringify(await lastOut())).not.toContain('No Batches');

      // A tap on an old list can't reach it either.
      await say({ kind: 'list', id: empty.id, title: empty.name });
      expect(await lead()).toMatchObject({ status: 'ASKING', courseId: null });
    });

    it('a waitlisted lead keeps getting answers and can CHANGE to another course', async () => {
      const python = await otherCourse();
      await addMorning();
      await startAndName();
      await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' });
      await batchClosesMidPick(ids.course.id);
      const { id } = await lead();
      expect(await lead()).toMatchObject({ status: 'WAITLISTED', needsHuman: true });
      const offer = await db.waitlistOffer.create({
        data: {
          leadId: id,
          batchId: ids.batch.id,
          offeredBy: 'test',
          offeredAt: new Date(),
          expiresAt: new Date('2099-01-01'),
        },
      });

      // Already flagged, yet still answered — once per burst.
      await say({ kind: 'text', text: 'hello?' });
      expect((await lastOut()).text).toContain("You're on our waitlist");
      expect((await lastOut()).text).toContain('Reply CHANGE');
      const n = await outCount();
      await say({ kind: 'text', text: 'ok' });
      expect(await outCount()).toBe(n);

      await say({ kind: 'text', text: 'Change' });
      expect(await lead()).toMatchObject({ status: 'ASKING', needsHuman: false, currentStep: 2 });
      expect((await lastOut()).button).toBe('Choose course');
      // The old seat offer can't book Spoken English later.
      expect(await db.waitlistOffer.findUniqueOrThrow({ where: { id: offer.id } })).toMatchObject({
        status: 'CANCELLED',
      });

      await say({ kind: 'text', text: 'python' });
      await say({ kind: 'text', text: 'morning' });
      await say({ kind: 'button', id: 'confirm', title: 'Confirm' });
      expect(await lead()).toMatchObject({ status: 'TRIAL_ACTIVE', courseId: python.course.id });
    });

    it('with nothing to list at all, the lead goes to staff', async () => {
      await db.batch.update({ where: { id: ids.batch.id }, data: { status: 'CLOSED' } });
      await startAndName();
      expect(await lead()).toMatchObject({ status: 'ASKING', needsHuman: true });
    });

    it('changing course drops the old batch, so "yes" can never book the wrong course', async () => {
      const python = await otherCourse();
      await startAndName();
      await say({ kind: 'list', id: ids.course.id, title: 'Spoken English' }); // one time: booked
      await say({ kind: 'button', id: 'change', title: 'Change' });
      await say({ kind: 'list', id: python.course.id, title: 'Python Basics' });
      await batchClosesMidPick(python.course.id);

      const l = await lead();
      expect(l).toMatchObject({ status: 'WAITLISTED', courseId: python.course.id });
      expect(await db.answer.count({ where: { leadId: l.id, questionKey: 'batch' } })).toBe(0);

      await say({ kind: 'text', text: 'yes' });

      expect(await lead()).toMatchObject({ status: 'WAITLISTED', courseId: python.course.id });
      expect(await db.enrollment.count()).toBe(0);
      expect((await lastOut()).text).toContain("we don't have a seat held for you");
    });
  });
});

describe.skipIf(!hasTestDb)('bot age question', () => {
  beforeEach(async () => {
    await resetDb();
    await seedBasics({ age: true });
  });
  const age = async () =>
    (await db.answer.findFirst({ where: { lead: { phoneE164: PHONE }, questionKey: 'age' } }))
      ?.answerValue;

  it('name and age in two messages', async () => {
    await deliver(fixture('text_with_referral'));
    await say({ kind: 'text', text: 'Name Jasveer kaur' });
    expect((await lead()).name).toBe('Jasveer kaur');
    expect((await lastOut()).text).toBe('How old are you?');

    await say({ kind: 'text', text: 'Age42' });
    expect(await age()).toBe('42');
    expect((await lastOut()).button).toBe('Choose course');
  });

  it('name and age in one message: the age question is skipped and shown at confirm', async () => {
    await deliver(fixture('text_with_referral'));
    await say({ kind: 'text', text: 'Heena ...age 29' });
    expect((await lead()).name).toBe('Heena');
    expect(await age()).toBe('29');
    expect((await lastOut()).button).toBe('Choose course');

    await say({ kind: 'text', text: '1' }); // one time open: booked, straight to confirm
    expect((await lastOut()).text).toContain('Name: Heena\nAge: 29\n');
  });

  it('age before name: kept, then the name, and the age is not asked again', async () => {
    await deliver(fixture('text_with_referral'));
    await say({ kind: 'text', text: 'Age 42' });
    expect(await age()).toBe('42');
    expect((await lastOut()).text).toMatch(/^Thanks! Now please send your full name\./);

    await say({ kind: 'text', text: 'Jasveer Kaur' });
    expect((await lastOut()).button).toBe('Choose course');
  });

  it('an answer without a usable age is asked again', async () => {
    await deliver(fixture('text_with_referral'));
    await say({ kind: 'text', text: 'Jasveer Kaur' });
    await say({ kind: 'text', text: 'forty two' });
    expect((await lastOut()).text).toBe(
      'Please reply with your age as a number, like 32.\n\nHow old are you?',
    );
    expect(await age()).toBeUndefined();
  });
});

describe.skipIf(!hasTestDb)('short script: course and confirm off (production)', () => {
  let ids: Awaited<ReturnType<typeof seedBasics>>;
  beforeEach(async () => {
    await resetDb();
    ids = await seedBasics({ short: true });
  });
  const EVENING = { kind: 'button', id: 'evening', title: 'Evening' } as const;
  const quietFor = async (h: number) =>
    db.lead.update({
      where: { phoneE164: PHONE },
      data: { lastInboundAt: new Date(Date.now() - h * 3_600_000) },
    });
  /** A second course with a morning batch. */
  async function python() {
    const course = await db.course.create({
      data: { name: 'Python Basics', description: 'Start coding', feePaise: 100, sortOrder: 2 },
    });
    const batch = await db.batch.create({
      data: {
        courseId: course.id,
        name: 'Python Mornings',
        daysOfWeek: [1, 2, 3, 4, 5],
        startTime: '10:00',
        endTime: '11:00',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2099-12-31'),
        trialLink: 'https://zoom.example/j/py',
      },
    });
    return { course, batch };
  }

  it('Hi → name → Morning / Evening → trial link, with no "seat booked" message', async () => {
    await addMorning();
    await startAndName();
    expect((await lastOut()).buttons).toEqual([
      { id: 'morning', title: 'Morning' },
      { id: 'evening', title: 'Evening' },
    ]);
    expect((await lead()).courseId).toBe(ids.course.id); // the default course

    await say(EVENING);
    const l = await lead();
    expect(l.status).toBe('TRIAL_ACTIVE');
    const e = await db.enrollment.findFirstOrThrow({ where: { leadId: l.id } });
    expect(e.batchId).toBe(ids.batch.id);
    const outs = await db.message.findMany({
      where: { leadId: l.id, direction: 'OUT' },
      orderBy: { createdAt: 'asc' },
    });
    expect(outs.map((m) => (m.body as MessageBody).text).slice(-2)).toEqual([
      expect.stringContaining('Which time suits you?'),
      expect.stringContaining(TRIAL_LINK),
    ]);
    // Invite a friend waits for the next morning (an evening batch).
    const invite = await db.job.findFirstOrThrow({ where: { type: 'sendInvite' } });
    expect(invite.runAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('one time open: booked without asking, the trial link comes right after the name', async () => {
    await startAndName();
    const l = await lead();
    expect(l.status).toBe('TRIAL_ACTIVE');
    const e = await db.enrollment.findFirstOrThrow({ where: { leadId: l.id } });
    expect(e.batchId).toBe(ids.batch.id);
    const outs = await db.message.findMany({ where: { leadId: l.id, direction: 'OUT' } });
    expect(JSON.stringify(outs)).not.toContain('Which time suits you?');
    expect((await lastOut()).text).toContain(TRIAL_LINK);
  });

  it('books the default course from Settings', async () => {
    const py = await python();
    await db.setting.create({ data: { key: 'default_course_id', value: py.course.id } });
    await startAndName();
    const l = await lead();
    expect(l.courseId).toBe(py.course.id);
    const e = await db.enrollment.findFirstOrThrow({ where: { leadId: l.id } });
    expect(e.batchId).toBe(py.batch.id); // its only time
  });

  it('CHANGE asks the time again', async () => {
    await addMorning();
    await startAndName();
    await say({ kind: 'text', text: 'change' });
    const out = await lastOut();
    expect(out.text).toMatch(/^No problem, let’s change that/);
    expect(out.buttons?.map((b) => b.id)).toEqual(['morning', 'evening']);
  });

  it('quiet after the name: booked anyway at the first reminder', async () => {
    await addMorning();
    await startAndName();
    await quietFor(4);
    expect(await runNudges()).toMatchObject({ booked: 1, nudged: 0 });
    await runJobsNow();
    expect((await lead()).status).toBe('TRIAL_ACTIVE');
    expect((await lastOut()).text).toContain(TRIAL_LINK);
  });

  it('quiet before giving a name: only reminded', async () => {
    await deliver(fixture('text_with_referral'));
    await quietFor(4);
    expect(await runNudges()).toMatchObject({ booked: 0, nudged: 1 });
    expect((await lead()).status).toBe('ASKING');
  });

  describe('trial day 7', () => {
    async function onDay7() {
      await startAndName(); // one time open: booked
      expect((await lead()).status).toBe('TRIAL_ACTIVE');
      const today = istDate(await now());
      await db.enrollment.updateMany({ data: { trialStart: addDays(today, -6) } });
    }

    it('asks for the course once; picking another moves the trial to its batch', async () => {
      const py = await python();
      await onDay7();
      expect((await askCourseOnDay7()).asked).toBe(1);
      expect((await lastOut()).button).toBe('Choose course'); // the window is open: the list
      expect((await askCourseOnDay7()).asked).toBe(0);

      await say({ kind: 'list', id: py.course.id, title: 'Python Basics' });
      const l = await lead();
      expect(l.courseId).toBe(py.course.id);
      const e = await db.enrollment.findFirstOrThrow({ where: { leadId: l.id } });
      expect(e.batchId).toBe(py.batch.id);
      expect((await lastOut()).text).toContain('https://zoom.example/j/py');
    });

    it('outside the window: the template, whose button gets the list', async () => {
      await onDay7();
      await quietFor(48);
      await askCourseOnDay7();
      const m = await db.message.findFirstOrThrow({
        where: { lead: { phoneE164: PHONE }, direction: 'OUT' },
        orderBy: { createdAt: 'desc' },
      });
      expect(m.templateName).toBe('course_question');

      await say({ kind: 'button', id: 'choose_course', title: 'Choose course' });
      expect((await lastOut()).button).toBe('Choose course');
    });
  });
});

describe.skipIf(!hasTestDb)('custom questions', () => {
  beforeEach(async () => {
    await resetDb();
    await seedBasics({ short: true }); // name 1, course 2 (off), batch 3, confirm 4 (off)
  });
  const keys = async () =>
    (await db.question.findMany({ orderBy: { step: 'asc' } })).map((q) => q.title ?? q.key);
  const custom = (title: string) => db.question.findFirstOrThrow({ where: { title } });

  it('asks added questions before the batch one and saves the answers', async () => {
    await addQuestion({
      title: 'Goal',
      prompt: 'What is your goal?',
      inputType: 'TEXT',
      options: [],
    });
    await addQuestion({
      title: 'Level',
      prompt: 'Your level?',
      inputType: 'BUTTONS',
      options: [{ label: 'New' }, { label: 'Some experience' }],
    });
    expect(await keys()).toEqual(['name', 'course', 'Goal', 'Level', 'batch', 'confirm']);

    await addMorning();
    await startAndName();
    expect((await lastOut()).text).toContain('What is your goal?');
    await say({ kind: 'text', text: '  Speak   at work ' });
    const level = await custom('Level');
    expect((await lastOut()).buttons).toEqual([
      { id: `${level.key}:new`, title: 'New' },
      { id: `${level.key}:some_experience`, title: 'Some experience' },
    ]);
    await say({ kind: 'text', text: 'banana' }); // not a button: asked again
    expect((await lastOut()).text).toContain('Please tap one of the buttons.');
    await say({ kind: 'button', id: `${level.key}:new`, title: 'New' });
    expect((await lastOut()).buttons?.map((b) => b.id)).toEqual(['morning', 'evening']);

    const answers = await db.answer.findMany({ where: { lead: { phoneE164: PHONE } } });
    const byKey = Object.fromEntries(answers.map((a) => [a.questionKey, a.answerLabel]));
    expect(byKey[(await custom('Goal')).key]).toBe('Speak at work');
    expect(byKey[level.key]).toBe('New');
  });

  it('reordering keeps a lead on their question; deleting it moves them on, not back', async () => {
    await addQuestion({
      title: 'Goal',
      prompt: 'What is your goal?',
      inputType: 'TEXT',
      options: [],
    });
    await addQuestion({ title: 'City', prompt: 'Which city?', inputType: 'TEXT', options: [] });
    await startAndName(); // now on Goal (step 3)
    const goal = await custom('Goal');
    expect((await lead()).currentStep).toBe(goal.step);

    const order = await db.question.findMany({ orderBy: { step: 'asc' } });
    const ids = order.map((q) => q.id);
    const [g, c] = [ids.indexOf(goal.id), ids.indexOf((await custom('City')).id)];
    [ids[g], ids[c]] = [ids[c], ids[g]]; // City before Goal
    await reorderQuestions(ids);
    expect(await keys()).toEqual(['name', 'course', 'City', 'Goal', 'batch', 'confirm']);
    expect((await lead()).currentStep).toBe((await custom('Goal')).step); // still on Goal

    await expect(reorderQuestions([...ids].reverse())).rejects.toThrow(/name question/);

    await deleteQuestion(goal.id);
    const batch = await db.question.findFirstOrThrow({ where: { key: 'batch' } });
    expect((await lead()).currentStep).toBe(batch.step);
    await say({ kind: 'button', id: 'evening', title: 'Evening' });
    expect((await lead()).status).toBe('TRIAL_ACTIVE');
  });
});
