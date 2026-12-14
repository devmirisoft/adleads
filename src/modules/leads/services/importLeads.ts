'use server';
import 'server-only';
import { readSheet } from 'read-excel-file/universal-single-thread';
import { db } from '@/lib/db';
import { CAN_ACT, guarded } from '@/modules/auth';
import { parseCsv, planImport, sheetCsvUrl } from '../utils/importSheet';

export type ImportSummary = {
  created: number;
  /** Phone numbers that were already leads; left untouched. */
  existing: number;
  repeated: number;
  invalid: number[];
};

const NOT_SHARED =
  'Couldn\'t open that Google Sheet. Click Share, set General access to "Anyone with the link", then try again.';

/** The uploaded .xlsx / .csv file, or the Google Sheet behind the pasted link, as rows of cells. */
async function readSource(form: FormData) {
  const file = form.get('file');
  if (file instanceof File && file.size) {
    if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
    return readSheet(file).catch(() => {
      throw new Error(
        "Couldn't read that file. Upload an .xlsx file (for an old .xls, open it in Excel and save as .xlsx).",
      );
    });
  }
  const url = sheetCsvUrl(String(form.get('url') ?? ''));
  if (!url) throw new Error('Choose an Excel file or paste a Google Sheets link.');
  // A private sheet redirects to Google's sign-in page (HTML), not an error status.
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok || !res.headers.get('content-type')?.startsWith('text/csv')) {
    throw new Error(NOT_SHARED);
  }
  return parseCsv(await res.text());
}

/**
 * "Import leads": creates a NEW, MANUAL-source lead per new phone number in the sheet, with its
 * name and an `age` answer (as if the bot had asked). Phone numbers already in leads are skipped.
 */
export async function importLeads(form: FormData) {
  return guarded(CAN_ACT, async (user): Promise<ImportSummary> => {
    const plan = planImport(await readSource(form));
    if (!plan.rows.length && !plan.invalid.length) {
      throw new Error('No leads found under the header row.');
    }
    const ages = new Map(plan.rows.map((r) => [r.phone, r.age]));
    const created = await db.$transaction(
      async (tx) => {
        const leads = await tx.lead.createManyAndReturn({
          data: plan.rows.map((r) => ({ phoneE164: r.phone, name: r.name, source: 'MANUAL' })),
          skipDuplicates: true,
          select: { id: true, phoneE164: true },
        });
        await tx.leadEvent.createMany({
          data: leads.map((l) => ({
            leadId: l.id,
            toStatus: 'NEW',
            actor: user.id,
            note: 'Imported from a spreadsheet',
          })),
        });
        await tx.answer.createMany({
          data: leads.flatMap((l) => {
            const age = ages.get(l.phoneE164);
            return age
              ? [{ leadId: l.id, questionKey: 'age', answerValue: `${age}`, answerLabel: `${age}` }]
              : [];
          }),
        });
        return leads.length;
      },
      { timeout: 30_000 }, // a few thousand rows over a ~170 ms link
    );
    return {
      created,
      existing: plan.rows.length - created,
      repeated: plan.repeated,
      invalid: plan.invalid,
    };
  });
}
