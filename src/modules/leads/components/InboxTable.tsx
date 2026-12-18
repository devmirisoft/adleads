'use client';

import { Inbox, MessageCircle, NotebookPen, UserRound } from 'lucide-react';
import {
  DataTable,
  DateTime,
  EmptyState,
  Phone,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
  type DataTableColumn,
} from '@/modules/core/components';
import { useQueryState } from '@/modules/core/hooks';
import type { LeadListItem } from '../services/queries';
import { leadName } from '../utils';
import { ResolveButton } from './ResolveButton';

const preview = (body: unknown) =>
  body && typeof body === 'object' && 'text' in body ? String(body.text ?? '') : '';

/** First line of the staff notes, for the list. */
const notePreview = (l: LeadListItem) => l.notes?.split('\n', 1)[0] ?? '';

const Delivery = ({ lead }: { lead: LeadListItem }) => (
  <StatusBadge status={lead.deliveredAt ? 'DELIVERED' : 'NOT_DELIVERED'} />
);

const isUnread = (l: LeadListItem) =>
  l.messages[0]?.direction === 'IN' && l.messages[0].status !== 'READ';

const baseColumns: DataTableColumn<LeadListItem>[] = [
  {
    id: 'lead',
    header: 'Lead',
    cell: ({ row: { original: l } }) => (
      <div className="flex flex-col items-start gap-1">
        <span className="font-medium">{leadName(l)}</span>
        <Phone e164={l.phoneE164} />
      </div>
    ),
  },
  {
    id: 'why',
    header: 'Why',
    cell: ({ row: { original: l } }) => (
      <div className="flex flex-wrap gap-1">
        {l.needsHuman && <StatusBadge status="NEEDS_HUMAN" />}
        {isUnread(l) && <StatusBadge status="UNREAD" />}
      </div>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    id: 'last',
    header: 'Last message',
    cell: ({ row }) => {
      const m = row.original.messages[0];
      return m ? (
        <div className="flex max-w-sm flex-col">
          <span className="truncate">{preview(m.body) || 'Template / media'}</span>
          <span className="text-xs text-muted-foreground">
            <DateTime value={m.createdAt} relative />
          </span>
        </div>
      ) : (
        '—'
      );
    },
  },
  {
    id: 'delivery',
    header: 'Delivery',
    cell: ({ row }) => <Delivery lead={row.original} />,
  },
  {
    id: 'note',
    header: 'Note',
    cell: ({ row }) => {
      const note = notePreview(row.original);
      return note ? (
        <span
          className="block max-w-xs truncate text-xs text-muted-foreground"
          title={row.original.notes ?? ''}
        >
          {note}
        </span>
      ) : (
        '—'
      );
    },
  },
  {
    id: 'assigned',
    header: 'Assigned to',
    cell: ({ row }) => row.original.assignedTo?.name ?? '—',
  },
];

const withResolve: DataTableColumn<LeadListItem>[] = [
  ...baseColumns,
  {
    id: 'actions',
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row: { original: l } }) =>
      (l.needsHuman || isUnread(l)) && <ResolveButton leadId={l.id} />,
  },
];

export function InboxTable({
  data,
  total,
  page,
  pageSize,
  canAct,
}: {
  data: LeadListItem[];
  total: number;
  page: number;
  pageSize: number;
  canAct: boolean;
}) {
  const [view, setView] = useQueryState('view');
  return (
    <div className="flex flex-col gap-4">
      <Tabs value={view || 'needs'} onValueChange={(v) => setView(v === 'needs' ? null : v)}>
        <TabsList>
          <TabsTrigger value="needs">Needs a person</TabsTrigger>
          <TabsTrigger value="mine">Assigned to me</TabsTrigger>
          <TabsTrigger value="all">All conversations</TabsTrigger>
        </TabsList>
      </Tabs>
      <DataTable
        columns={canAct ? withResolve : baseColumns}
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
                {isUnread(l) && <StatusBadge status="UNREAD" />}
                <Delivery lead={l} />
              </>
            ),
            meta: [
              ...(m
                ? [
                    {
                      icon: MessageCircle,
                      label: (
                        <div className="flex flex-col">
                          <span className="truncate">{preview(m.body) || 'Template / media'}</span>
                          <span className="text-xs text-muted-foreground">
                            <DateTime value={m.createdAt} relative />
                          </span>
                        </div>
                      ),
                    },
                  ]
                : []),
              ...(notePreview(l)
                ? [{ icon: NotebookPen, label: <span className="truncate">{notePreview(l)}</span> }]
                : []),
              ...(l.assignedTo ? [{ icon: UserRound, label: l.assignedTo.name }] : []),
            ],
            footer:
              canAct && (l.needsHuman || isUnread(l)) ? <ResolveButton leadId={l.id} /> : undefined,
          };
        }}
        emptyState={
          <EmptyState
            icon={Inbox}
            title={view === 'all' ? 'No conversations yet' : 'Inbox zero'}
            description={
              view === 'all'
                ? 'Conversations show here once a lead messages on WhatsApp.'
                : view === 'mine'
                  ? 'Nothing assigned to you is waiting. Check “Needs a person”.'
                  : 'No lead is waiting for a reply.'
            }
          />
        }
      />
    </div>
  );
}
