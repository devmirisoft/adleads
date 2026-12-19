'use client';

import { useState, useTransition } from 'react';
import { AlertTriangle, CloudOff, ImageIcon, Plus, Search } from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  FormField,
  Input,
  SectionCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@/modules/core/components';
import { cn, formatTime } from '@/modules/core/utils';
import type { ApprovedTemplate } from '@/modules/messaging';
import { DAYS_PER_MONTH, MONTHS } from '../constants';
import { moveDailyMessageAction } from '../services/actions';
import type { DailyMessageItem } from '../services/queries';
import type { FilterChoices } from '../types';
import { monthDays } from '../utils';
import { MessageDialog, type DialogTarget } from './MessageDialog';

// Drag payloads: a template from the panel, or a message already on the grid.
const TEMPLATE_DRAG = 'application/x-adleads-template';
const MESSAGE_DRAG = 'application/x-adleads-daily';
const templateKey = (t: { name: string; lang: string }) => `${t.name}|${t.lang}`;

/**
 * Bot script → Daily messages. Pick a month, drag an approved template onto a day (or use a day's
 * + button), set its time and who gets it. Drag a message to another day to move it.
 */
export function DailyMessagesBoard({
  messages,
  templates,
  choices,
  canUpload,
}: {
  messages: DailyMessageItem[];
  /** null: Meta couldn't be reached. */
  templates: ApprovedTemplate[] | null;
  choices: FilterChoices;
  canUpload: boolean;
}) {
  const [month, setMonth] = useState(1);
  const [target, setTarget] = useState<DialogTarget | null>(null);
  const [moving, startMove] = useTransition();

  function move(id: string, day: number) {
    const m = messages.find((x) => x.id === id);
    if (!m || m.day === day) return;
    startMove(async () => {
      const res = await moveDailyMessageAction(id, day);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`“${m.templateName}” moved to day ${day}`);
    });
  }

  function drop(e: React.DragEvent, day: number) {
    e.preventDefault();
    const messageId = e.dataTransfer.getData(MESSAGE_DRAG);
    if (messageId) return move(messageId, day);
    const key = e.dataTransfer.getData(TEMPLATE_DRAG);
    const template = templates?.find((t) => templateKey(t) === key);
    if (template) setTarget({ day, template });
  }

  const inMonth = (m: number) =>
    messages.filter((x) => Math.ceil(x.day / DAYS_PER_MONTH) === m).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <FormField id="dm-month" label="Month">
          <Select value={String(month)} onValueChange={(v) => setMonth(Number(v))}>
            <SelectTrigger id="dm-month" className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: MONTHS }, (_, i) => i + 1).map((m) => {
                const days = monthDays(m);
                const count = inMonth(m);
                return (
                  <SelectItem key={m} value={String(m)}>
                    Month {m} (days {days[0]}–{days.at(-1)})
                    {count > 0 && ` · ${count} message${count === 1 ? '' : 's'}`}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </FormField>
        <p className="text-xs text-muted-foreground">
          Day 1 is the day a lead first messaged us. Messages go out at their time (IST), once per
          lead.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <TemplatePanel templates={templates} />
        <div className="lg:col-span-2">
          <ul
            className={cn(
              'grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5',
              moving && 'opacity-50',
            )}
            aria-label={`Days ${monthDays(month)[0]} to ${monthDays(month).at(-1)}`}
          >
            {monthDays(month).map((day) => (
              <DayCell
                key={day}
                day={day}
                messages={messages.filter((m) => m.day === day)}
                onAdd={() => setTarget({ day })}
                onOpen={(message) => setTarget({ message })}
                onDrop={(e) => drop(e, day)}
                canAdd={!!templates?.length}
              />
            ))}
          </ul>
        </div>
      </div>

      <MessageDialog
        target={target}
        onClose={() => setTarget(null)}
        templates={templates ?? []}
        choices={choices}
        canUpload={canUpload}
      />
    </div>
  );
}

function DayCell({
  day,
  messages,
  onAdd,
  onOpen,
  onDrop,
  canAdd,
}: {
  day: number;
  messages: DailyMessageItem[];
  onAdd: () => void;
  onOpen: (m: DailyMessageItem) => void;
  onDrop: (e: React.DragEvent) => void;
  canAdd: boolean;
}) {
  const [over, setOver] = useState(false);
  return (
    <li
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        onDrop(e);
      }}
      className={cn(
        'flex min-h-24 flex-col gap-1 rounded-lg border border-border p-2',
        over && 'border-primary bg-primary/10',
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">Day {day}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Add a message on day ${day}`}
          disabled={!canAdd}
          onClick={onAdd}
        >
          <Plus className="size-5" />
        </Button>
      </div>
      {messages.map((m) => (
        <Button
          key={m.id}
          variant={m.isActive ? 'outline' : 'ghost'}
          size="xs"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(MESSAGE_DRAG, m.id);
          }}
          onClick={() => onOpen(m)}
          className={cn(
            'h-auto w-full flex-col items-start gap-0 py-1 text-left whitespace-normal',
            !m.isActive && 'text-muted-foreground',
          )}
          title={m.problem ?? `${m.templateName}: sent to ${m.sent} so far`}
          aria-label={`${formatTime(m.sendAt)}, ${m.templateName}${m.isActive ? '' : ', off'}${m.problem ? `, needs attention: ${m.problem}` : ''}`}
        >
          <span className="flex items-center gap-1">
            {m.problem && <AlertTriangle className="size-4 text-warning" aria-hidden />}
            {formatTime(m.sendAt)}
          </span>
          <span className="break-all">{m.templateName}</span>
        </Button>
      ))}
    </li>
  );
}

/** Approved templates, searchable, each draggable onto a day. */
function TemplatePanel({ templates }: { templates: ApprovedTemplate[] | null }) {
  const [q, setQ] = useState('');
  const shown = (templates ?? []).filter((t) =>
    `${t.name} ${t.body}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <SectionCard title="Approved templates" description="Drag one onto a day.">
      {templates === null ? (
        <EmptyState
          icon={CloudOff}
          title="Couldn’t load templates from Meta"
          description="Reload the page to try again. Messages already on the grid still go out."
        />
      ) : templates.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No approved templates yet"
          description="Create one in WhatsApp Manager. It shows here once Meta approves it."
        />
      ) : (
        <div className="flex flex-col gap-3">
          <FormField id="dm-search" label="Search templates">
            <Input id="dm-search" value={q} onChange={(e) => setQ(e.target.value)} />
          </FormField>
          <ul className="flex max-h-screen flex-col gap-2 overflow-y-auto">
            {shown.map((t) => (
              <li
                key={templateKey(t)}
                draggable={!t.unsupported}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'copy';
                  e.dataTransfer.setData(TEMPLATE_DRAG, templateKey(t));
                }}
                className={cn(
                  'flex flex-col gap-1 rounded-lg border border-border p-3',
                  t.unsupported ? 'opacity-50' : 'cursor-grab active:cursor-grabbing',
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{t.name}</span>
                  {t.header === 'IMAGE' && (
                    <ImageIcon className="size-4 text-muted-foreground" aria-label="Has an image" />
                  )}
                  <Badge variant="secondary" className="ml-auto">
                    {t.category.toLowerCase()}
                  </Badge>
                </div>
                <p className="line-clamp-3 text-xs text-muted-foreground">{t.body}</p>
                {t.unsupported && <p className="text-xs text-warning">{t.unsupported}</p>}
              </li>
            ))}
            {shown.length === 0 && (
              <li className="text-xs text-muted-foreground">No template matches “{q}”.</li>
            )}
          </ul>
        </div>
      )}
    </SectionCard>
  );
}
