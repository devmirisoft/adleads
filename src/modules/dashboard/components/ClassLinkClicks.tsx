'use client';

import { Clock, MousePointerClick } from 'lucide-react';
import {
  BarMeter,
  DataTable,
  DateTime,
  EmptyState,
  Phone,
  type DataTableCard,
  type DataTableColumn,
} from '@/modules/core/components';
import { formatHour } from '@/modules/core/utils';
import type { ClickerRow } from '../services/reports';

const hourSpan = (h: number) => `${formatHour(h)} – ${formatHour((h + 1) % 24)}`;
const leads = (n: number) => `${n} ${n === 1 ? 'lead' : 'leads'}`;

const empty = (
  <EmptyState
    icon={MousePointerClick}
    title="No clicks in this period"
    description="Leads show up here once they tap their class link."
  />
);

type HourRow = { hour: number; leads: number; max: number };

const hourColumns: DataTableColumn<HourRow>[] = [
  {
    id: 'hour',
    header: 'Hour (IST)',
    cell: ({ row }) => <span className="whitespace-nowrap">{hourSpan(row.original.hour)}</span>,
  },
  {
    id: 'activity',
    header: 'Activity',
    cell: ({ row }) => <BarMeter value={row.original.leads} max={row.original.max} />,
  },
  {
    id: 'leads',
    header: 'Leads',
    cell: ({ row }) => <span className="tabular-nums">{row.original.leads}</span>,
  },
];

/** All 24 hours with a bar each: when leads open their class link. */
export function ClickHoursTable({ byHour }: { byHour: number[] }) {
  const max = Math.max(...byHour);
  if (!max) return empty;
  const peak = byHour.indexOf(max);
  const rows = byHour.map((n, hour) => ({ hour, leads: n, max }));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Busiest hour: <span className="font-semibold">{hourSpan(peak)}</span>{' '}
        <span className="text-muted-foreground">({leads(max)})</span>
      </p>
      <DataTable
        columns={hourColumns}
        data={rows}
        total={24}
        page={1}
        pageSize={24}
        emptyState={empty}
      />
    </div>
  );
}

const clickerColumns: DataTableColumn<ClickerRow>[] = [
  {
    id: 'lead',
    header: 'Lead',
    cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
  },
  { id: 'phone', header: 'Phone', cell: ({ row }) => <Phone e164={row.original.phone} /> },
  { id: 'batch', header: 'Batch', cell: ({ row }) => row.original.batch },
  { id: 'clicks', header: 'Clicks', cell: ({ row }) => row.original.clicks },
  {
    id: 'last',
    header: 'Last click',
    cell: ({ row }) => <DateTime value={row.original.lastClickAt} />,
  },
];

const clickerCard = (r: ClickerRow): DataTableCard => ({
  title: r.name,
  subtitle: r.batch,
  meta: [
    { icon: MousePointerClick, label: `${r.clicks} ${r.clicks === 1 ? 'click' : 'clicks'}` },
    { icon: Clock, label: <DateTime value={r.lastClickAt} /> },
  ],
});

/** Leads who tapped their class link, latest first. Row opens the lead. */
export function ClickersTable({ people }: { people: ClickerRow[] }) {
  return (
    <DataTable
      columns={clickerColumns}
      data={people}
      total={people.length}
      page={1}
      pageSize={Math.max(people.length, 1)}
      onRowHref={(r) => `/leads/${r.leadId}`}
      card={clickerCard}
      emptyState={empty}
    />
  );
}
