import { beforeEach, describe, expect, it, vi } from 'vitest';
import { importLeads } from '@/modules/leads/services/importLeads';
import { parseCsv, planImport, sheetCsvUrl } from '../../src/modules/leads/utils/importSheet';
import { db, hasTestDb, makeLead, resetDb } from '../helpers/db';

const staff = vi.hoisted(() => ({ id: '' }));
vi.mock('@/modules/auth', async (original) => ({
  ...(await original<typeof import('@/modules/auth')>()),
  guarded: async (_roles: unknown, run: (user: { id: string }) => Promise<unknown>) => {
    try {
      return { ok: true, data: await run(staff) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },
}));

describe('import sheet parsing', () => {
  it('reads quoted CSV cells with commas, quotes, newlines and a BOM', () => {
    expect(parseCsv('﻿Name,Phone\r\n"Sharma, Rahul","9812""3"\n"a\nb",2')).toEqual([
      ['Name', 'Phone'],
      ['Sharma, Rahul', '9812"3'],
      ['a\nb', '2'],
    ]);
  });

  it('maps loosely named columns, normalises phones and reports bad rows', () => {
    const plan = planImport([
      [null, null, null],
      ['Full name', 'Phone number', 'Age'],
      ['Rahul', 9812345678, 32],
      ['', '', ''],
      ['Asha', '+91 98123-45678', '30'], // same number again
      ['Bad', '12345', ''],
      ['  ', '098765 43210', 'old'],
    ]);
    expect(plan.rows).toEqual([
      { phone: '+919812345678', name: 'Rahul', age: 32 },
      { phone: '+919876543210', name: null, age: null },
    ]);
    expect(plan).toMatchObject({ repeated: 1, invalid: [6] });
  });

  it('needs a phone column', () => {
    expect(() => planImport([['Name', 'Age']])).toThrow(/phone number column/);
  });

  it('only ever builds docs.google.com export URLs, keeping the tab', () => {
    const id = '15-A0Wf8EDTo9jLT9SiVCg0HeTiAiC0Y4pXyC1g65I1Q';
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing`)).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/export?format=csv`,
    );
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=42`)).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=42`,
    );
    expect(sheetCsvUrl('https://evil.example/x')).toBeNull();
  });
});

describe.skipIf(!hasTestDb)('importLeads()', () => {
  beforeEach(async () => {
    await resetDb();
    const user = await db.user.create({
      data: { name: 'Staff', email: 'staff@example.com', passwordHash: 'x', role: 'SALES' },
    });
    staff.id = user.id;
  });

  it('creates new leads with a NEW event and age answer, skipping existing numbers', async () => {
    const existing = await makeLead('NEW', { name: 'Already here' });
    const form = new FormData();
    const csv = `Name,Phone number,age\nRahul,9812345678,32\nOld,${existing.phoneE164},40\nNope,123,\n`;
    form.set('file', new File([csv], 'leads.csv', { type: 'text/csv' }));

    const res = await importLeads(form);
    expect(res).toEqual({
      ok: true,
      data: { created: 1, existing: 1, repeated: 0, invalid: [4] },
    });
    const lead = await db.lead.findUniqueOrThrow({
      where: { phoneE164: '+919812345678' },
      include: { events: true, answers: true },
    });
    expect(lead).toMatchObject({ name: 'Rahul', status: 'NEW', source: 'MANUAL' });
    expect(lead.events).toMatchObject([{ toStatus: 'NEW', actor: staff.id }]);
    expect(lead.answers).toMatchObject([{ questionKey: 'age', answerValue: '32' }]);
    expect(await db.lead.findUnique({ where: { id: existing.id } })).toMatchObject({
      name: 'Already here',
    });
  });
});
