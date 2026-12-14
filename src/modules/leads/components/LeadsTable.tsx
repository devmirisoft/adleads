'use client';

import { useMemo, useOptimistic, useState, useTransition } from 'react';
import Link from 'next/link';
import { MessageCircle, MoreHorizontal, PhoneCall, Users } from 'lucide-react';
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
  Phone,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  Switch,
  toast,
  type DataTableColumn,
} from '@/modules/core/components';
import type { ApiResult } from '@/modules/core/types';
import { SOURCE_LABEL } from '../constants/statuses';
import { leadName } from '../utils';
import type { LeadListItem } from '../services/queries';
import { assignLeads, resolveLead, setCalled } from '../services/actions';

type Staff = { id: string; name: string };
type Props = {
  data: LeadListItem[];
  total: number;
  page: number;
  pageSize: number;
  staff: Staff[];
  /** SALES/ADMIN: bulk assign + row actions. VIEWER: read-only. */
  canAct: boolean;
  currentUserId: string;
  /** Bulk payment links, passed in by the page (leads can't import payments). Omit to hide. */
  sendPaymentLinks?: (leadIds: string[]) => Promise<ApiResult<{ queued: number; skipped: number }>>;
};

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

const preview = (body: unknown) =>
  body && typeof body === 'object' && 'text' in body ? String(body.text ?? '') : '';

function columns(canAct: boolean, me: string): DataTableColumn<LeadListItem>[] {
  return [
    {
      id: 'name',
      header: 'Name',
      cell: ({ row: { original: l } }) => (
        <div className="flex flex-col items-start gap-1">
          <span className="font-medium">{leadName(l)}</span>
          {l.needsHuman && <StatusBadge status="NEEDS_HUMAN" />}
        </div>
      ),
    },
    { id: 'phone', header: 'Phone', cell: ({ row }) => <Phone e164={row.original.phoneE164} /> },
    {
      id: 'called',
      header: 'Called',
      cell: ({ row }) => <CalledToggle lead={row.original} canAct={canAct} />,
    },
    { id: 'course', header: 'Course', cell: ({ row }) => row.original.course?.name ?? '—' },
    {
      id: 'batch',
      header: 'Batch',
      cell: ({ row }) => row.original.enrollments[0]?.batch.name ?? '—',
    },
    {
      id: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: 'source',
      header: 'Source',
      cell: ({ row: { original: l } }) => (
        <div className="flex flex-col">
          <span>{SOURCE_LABEL[l.source]}</span>
          {l.adName && <span className="text-xs text-muted-foreground">{l.adName}</span>}
        </div>
      ),
    },
    {
      id: 'last',
      header: 'Last message',
      cell: ({ row }) => {
        const m = row.original.messages[0];
        if (!m) return '—';
        return (
          <div className="flex max-w-xs flex-col">
            <span className="truncate">{preview(m.body) || 'Template / media'}</span>
            <span className="text-xs text-muted-foreground">
              <DateTime value={m.createdAt} />
            </span>
          </div>
        );
      },
    },
    {
      id: 'assigned',
      header: 'Assigned to',
      cell: ({ row }) => row.original.assignedTo?.name ?? '—',
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => <RowActions lead={row.original} canAct={canAct} me={me} />,
    },
  ];
}

/** Flips at once; the refreshed row confirms it, a failure snaps back with a toast. */
function CalledToggle({ lead, canAct }: { lead: LeadListItem; canAct: boolean }) {
  const [called, setOptimistic] = useOptimistic(!!lead.calledAt);
  const [pending, start] = useTransition();
  const toggle = (on: boolean) =>
    start(async () => {
      setOptimistic(on);
      const res = await setCalled(lead.id, on);
      if (!res.ok) toast.error(res.error);
    });
  return (
    <Switch
      checked={called}
      onCheckedChange={toggle}
      disabled={!canAct || pending}
      aria-label={`Called ${leadName(lead)}`}
    />
  );
}

function RowActions({ lead, canAct, me }: { lead: LeadListItem; canAct: boolean; me: string }) {
  const run = async (p: Promise<{ ok: boolean; error?: string }>, success: string) => {
    const res = await p;
    if (res.ok) toast.success(success);
    else toast.error(res.error);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${leadName(lead)}`}>
          <MoreHorizontal className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={`/leads/${lead.id}`}>Open</Link>
        </DropdownMenuItem>
        {canAct && lead.assignedTo?.id !== me && (
          <DropdownMenuItem
            onSelect={() => run(assignLeads([lead.id], me), `${leadName(lead)} assigned to you`)}
          >
            Assign to me
          </DropdownMenuItem>
        )}
        {canAct && lead.needsHuman && (
          <DropdownMenuItem onSelect={() => run(resolveLead(lead.id), 'Marked resolved')}>
            Mark resolved
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const UNASSIGN = '__none';

export function LeadsTable({
  data,
  total,
  page,
  pageSize,
  staff,
  canAct,
  currentUserId,
  sendPaymentLinks,
}: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [assignee, setAssignee] = useState('');
  const [pending, start] = useTransition();
  const cols = useMemo(() => columns(canAct, currentUserId), [canAct, currentUserId]);

  const assign = () =>
    start(async () => {
      const res = await assignLeads(selected, assignee === UNASSIGN ? null : assignee);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${res.data} lead${res.data === 1 ? '' : 's'} updated`);
      setSelected([]);
    });

  const sendLinks =
    sendPaymentLinks &&
    (async () => {
      const res = await sendPaymentLinks(selected);
      if (!res.ok) return void toast.error(res.error);
      const { queued, skipped } = res.data;
      if (!queued) {
        return void toast.error(
          'None of these leads has a trial to pay for, so no payment links were sent.',
        );
      }
      toast.success(
        `Sending ${plural(queued, 'payment link')}${skipped ? `. Skipped ${plural(skipped, 'lead')} with no trial to pay for.` : ''}`,
      );
      setSelected([]);
    });

  return (
    <div className="flex flex-col gap-3">
      {canAct && selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
          <span className="text-sm">{selected.length} selected</span>
          <Select value={assignee} onValueChange={setAssignee}>
            <SelectTrigger className="w-48" aria-label="Assign to">
              <SelectValue placeholder="Assign to…" />
            </SelectTrigger>
            <SelectContent>
              {staff.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
              <SelectItem value={UNASSIGN}>Nobody (unassign)</SelectItem>
            </SelectContent>
          </Select>
          <Button disabled={!assignee || pending} onClick={assign}>
            Assign
          </Button>
          {sendLinks && (
            <ConfirmDialog
              title={`Send payment links to ${plural(selected.length, 'selected lead')}?`}
              description="Each lead on a trial, or whose trial has expired, gets their payment link on WhatsApp. Leads with no trial, who already paid, or who opted out are skipped."
              confirmLabel="Send payment links"
              onConfirm={sendLinks}
              trigger={<Button variant="outline">Send payment links</Button>}
            />
          )}
          <Button variant="outline" onClick={() => setSelected([])}>
            Clear selection
          </Button>
        </div>
      )}
      <DataTable
        columns={cols}
        data={data}
        total={total}
        page={page}
        pageSize={pageSize}
        onRowHref={(l) => `/leads/${l.id}`}
        card={(l) => {
          const m = l.messages[0];
          return {
            title: leadName(l),
            subtitle: <Phone e164={l.phoneE164} />,
            badge: (
              <>
                <StatusBadge status={l.status} />
                {l.needsHuman && <StatusBadge status="NEEDS_HUMAN" />}
              </>
            ),
            actions: <RowActions lead={l} canAct={canAct} me={currentUserId} />,
            meta: [
              ...(m
                ? [
                    {
                      icon: MessageCircle,
                      label: (
                        <div className="flex flex-col">
                          <span className="truncate">{preview(m.body) || 'Template / media'}</span>
                          <span className="text-xs text-muted-foreground">
                            <DateTime value={m.createdAt} />
                          </span>
                        </div>
                      ),
                    },
                  ]
                : []),
              {
                icon: PhoneCall,
                label: (
                  <span className="flex items-center gap-2">
                    <CalledToggle lead={l} canAct={canAct} />
                    Called
                  </span>
                ),
              },
            ],
          };
        }}
        selection={
          canAct ? { getId: (l) => l.id, selectedIds: selected, onChange: setSelected } : undefined
        }
        emptyState={
          <EmptyState
            icon={Users}
            title="No leads match these filters"
            description="Clear the search or pick other filters."
          />
        }
      />
    </div>
  );
}
