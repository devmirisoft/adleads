import 'server-only';
import type { DailyMessage } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import type { ApprovedTemplate } from '@/modules/messaging';
import type { ValueSource } from '../constants';
import { dailyFilterSchema, type DailyFilter } from '../types';
import { filterWhere } from './leads';

/** A daily message as the board shows it. */
export type DailyMessageItem = Omit<DailyMessage, 'template' | 'params' | 'filter'> & {
  template: ApprovedTemplate;
  params: Record<string, ValueSource>;
  filter: DailyFilter;
  /** Leads it has gone to so far. */
  sent: number;
};

/** Typed views of the JSON columns. We write them ourselves (saveDailyMessage), so they're trusted. */
export const readMessage = (m: DailyMessage) => ({
  ...m,
  template: m.template as unknown as ApprovedTemplate,
  params: m.params as Record<string, ValueSource>,
  filter: dailyFilterSchema.parse(m.filter),
});

export async function listDailyMessages(): Promise<DailyMessageItem[]> {
  const rows = await db.dailyMessage.findMany({
    include: { _count: { select: { sends: true } } },
    orderBy: [{ day: 'asc' }, { sendAt: 'asc' }],
  });
  return rows.map(({ _count, ...m }) => ({ ...readMessage(m), sent: _count.sends }));
}

/** How many leads a filter matches right now, on any day. */
export function countMatches(filter: DailyFilter) {
  return db.lead.count({ where: filterWhere(filter) });
}
