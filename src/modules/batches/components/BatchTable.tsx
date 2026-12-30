'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Clock, MoreHorizontal, Plus, Users } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DateTime,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  FilterBar,
  FilterSelect,
  StatusBadge,
  statusLabel,
  toast,
  type DataTableColumn,
} from '@/modules/core/components';
import { batchSchedule, isOngoing, needsTrialLink } from '../utils';
import { closeBatchAction } from '../services/actions';
import type { BatchListItem } from '../services/queries';
import type { SendNewLink } from '../types';
import { BatchFormDialog } from './BatchForm';

type Course = { id: string; name: string };

/** ⋯ Edit / Close for one batch (ADMIN). Also used on the batch detail page header. */
export function BatchActions({
  batch,
  courses,
  sendNewLink,
}: {
  batch: BatchListItem;
  courses: Course[];
  sendNewLink: SendNewLink;
}) {
  const [dialog, setDialog] = useState<'edit' | 'close' | null>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${batch.name}`}>
            <MoreHorizontal className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog('edit')}>Edit batch</DropdownMenuItem>
          {batch.status !== 'CLOSED' && (
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog('close')}>
              Close batch
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <BatchFormDialog
        open={dialog === 'edit'}
        onOpenChange={(o) => setDialog(o ? 'edit' : null)}
        courses={courses}
        batch={batch}
        sendNewLink={sendNewLink}
      />
      <ConfirmDialog
        open={dialog === 'close'}
        onOpenChange={(o) => setDialog(o ? 'close' : null)}
        tone="danger"
        title={`Close ${batch.course.name} — ${batch.name}?`}
        description={`No new trials will be booked into it. The ${batch.seatsTaken} current student(s) keep their seats and class links.`}
        confirmLabel="Close batch"
        onConfirm={async () => {
          const res = await closeBatchAction(batch.id);
          if (res.ok) toast.success(`${batch.name} closed`);
          else toast.error(res.error);
        }}
      />
    </>
  );
}

/** "Add batch" button + dialog (ADMIN). */
export function AddBatchButton({ courses }: { courses: Course[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden />
        Add batch
      </Button>
      <BatchFormDialog open={open} onOpenChange={setOpen} courses={courses} />
    </>
  );
}

type Props = {
  data: BatchListItem[];
  total: number;
  page: number;
  pageSize: number;
  courses: Course[];
  canEdit: boolean;
  /** Needed with `canEdit`. */
  sendNewLink?: SendNewLink;
};

export function BatchTable({ data, total, page, pageSize, courses, canEdit, sendNewLink }: Props) {
  const columns = useMemo<DataTableColumn<BatchListItem>[]>(() => {
    const cols: DataTableColumn<BatchListItem>[] = [
      {
        id: 'name',
        header: 'Batch',
        cell: ({ row: { original: b } }) => (
          <div className="flex flex-col">
            <span className="font-medium">{b.name}</span>
            <span className="text-xs text-muted-foreground">{b.course.name}</span>
          </div>
        ),
      },
      {
        id: 'schedule',
        header: 'Days / time (IST)',
        cell: ({ row }) => batchSchedule(row.original),
      },
      {
        id: 'dates',
        header: 'Runs',
        cell: ({ row: { original: b } }) => (
          <span>
            <DateTime value={b.startDate} dateOnly /> –{' '}
            {isOngoing(b.endDate) ? 'Ongoing' : <DateTime value={b.endDate} dateOnly />}
          </span>
        ),
      },
      {
        id: 'seats',
        header: 'Seats taken',
        cell: ({ row }) => <span className="tabular-nums">{row.original.seatsTaken}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row: { original: b } }) => (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={b.status} />
            {needsTrialLink(b) && <StatusBadge status="NO_TRIAL_LINK" />}
          </div>
        ),
      },
    ];
    if (canEdit && sendNewLink) {
      cols.push({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <BatchActions batch={row.original} courses={courses} sendNewLink={sendNewLink} />
        ),
      });
    }
    return cols;
  }, [canEdit, courses, sendNewLink]);

  return (
    <DataTable
      columns={columns}
      data={data}
      total={total}
      page={page}
      pageSize={pageSize}
      onRowHref={(b) => `/batches/${b.id}`}
      card={(b) => ({
        title: b.name,
        subtitle: <span className="text-muted-foreground">{b.course.name}</span>,
        badge: (
          <>
            <StatusBadge status={b.status} />
            {needsTrialLink(b) && <StatusBadge status="NO_TRIAL_LINK" />}
          </>
        ),
        actions:
          canEdit && sendNewLink ? (
            <BatchActions batch={b} courses={courses} sendNewLink={sendNewLink} />
          ) : undefined,
        meta: [
          { icon: Clock, label: batchSchedule(b) },
          {
            icon: CalendarDays,
            label: (
              <span>
                <DateTime value={b.startDate} dateOnly /> –{' '}
                {isOngoing(b.endDate) ? 'Ongoing' : <DateTime value={b.endDate} dateOnly />}
              </span>
            ),
          },
          { icon: Users, label: `${b.seatsTaken} seat${b.seatsTaken === 1 ? '' : 's'} taken` },
        ],
      })}
      emptyState={
        <EmptyState
          icon={CalendarDays}
          title="No batches here"
          description={
            canEdit
              ? 'Add a batch to start taking trial bookings.'
              : 'Clear the filters to see all batches.'
          }
          action={
            canEdit ? (
              <Button variant="outline" asChild>
                <Link href="/batches">Show all batches</Link>
              </Button>
            ) : undefined
          }
        />
      }
    />
  );
}

/** search → status → course. */
export function BatchFilterBar({ courses }: { courses: Course[] }) {
  return (
    <FilterBar searchPlaceholder="Batch name">
      <FilterSelect
        param="status"
        label="Status"
        options={(['OPEN', 'CLOSED'] as const).map((s) => ({
          value: s,
          label: statusLabel(s),
        }))}
      />
      <FilterSelect
        param="courseId"
        label="Course"
        options={courses.map((c) => ({ value: c.id, label: c.name }))}
      />
    </FilterBar>
  );
}
