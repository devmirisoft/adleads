'use client';

import { useMemo, useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  Plus,
  Repeat,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  FormField,
  Input,
  Label,
  SectionCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  Switch,
  Textarea,
  toast,
  type DataTableColumn,
} from '@/modules/core/components';
import type { MetaReview } from '@/generated/prisma/enums';
import {
  EVERY_UNIT_LABEL,
  EVERY_UNITS,
  MAX_MESSAGES,
  MAX_TEXT,
  type EveryUnit,
} from '../constants';
import {
  deleteFollowUpAction,
  saveFollowUpAction,
  setFollowUpActiveAction,
} from '../services/actions';
import type { FollowUpListItem } from '../services/queries';
import { followUpFormSchema, type FollowUpForm } from '../types';
import { sequenceLabel, splitHours, worstReview } from '../utils';

type Option = { value: string; label: string };

type Props = {
  /** Age tab key ("3h") and its label ("3–12 hours"). */
  age: string;
  ageLabel: string;
  /** `sendsRightAway(age)`: plain text only, no Meta review. */
  rightAway: boolean;
  /** Lead stages, first = the default for a new follow-up. */
  stages: Option[];
  followUps: FollowUpListItem[];
  /** ADMIN: add, edit, turn off, delete. Everyone else sees the list. */
  canEdit: boolean;
};

const SAVED: Record<MetaReview, string> = {
  APPROVED: 'Follow-up saved',
  PENDING:
    'Follow-up saved. Leads who haven’t written in 24 hours get new wording once Meta approves it.',
  REJECTED:
    'Follow-up saved, but Meta rejected some wording. Only leads who wrote in the last 24 hours will get it.',
};

type Message = FollowUpListItem['messages'][number];
type ReviewNote = { text: string; danger: boolean };

/** Why a message isn't reaching everyone yet, if it isn't. */
function messageNote(m: Message): ReviewNote | null {
  const older = m.liveText
    ? 'Leads who haven’t written in 24 hours get the last approved version.'
    : null;
  if (m.review === 'PENDING') {
    const until = older ?? 'Until then, only leads who wrote in the last 24 hours get it.';
    return { text: `Waiting for Meta’s approval. ${until}`, danger: false };
  }
  if (m.review === 'REJECTED') {
    const reason = m.rejectedReason ? ` (${m.rejectedReason})` : '';
    const only = older ?? 'Only leads who wrote in the last 24 hours get it.';
    return {
      text: `Meta rejected this wording${reason}. ${only} Edit the message to try again.`,
      danger: true,
    };
  }
  return null;
}

/** One note per message that needs one, named "Message 2: …" in a sequence. */
function reviewNotes(f: FollowUpListItem): ReviewNote[] {
  return f.messages.flatMap((m, i) => {
    const note = messageNote(m);
    if (!note) return [];
    return [f.messages.length > 1 ? { ...note, text: `Message ${i + 1}: ${note.text}` } : note];
  });
}

function Notes({ notes }: { notes: ReviewNote[] }) {
  return notes.map((n) => (
    <span
      key={n.text}
      className={n.danger ? 'text-xs text-danger' : 'text-xs text-muted-foreground'}
    >
      {n.text}
    </span>
  ));
}

function UnitSelect({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: EveryUnit;
  onChange: (u: EveryUnit) => void;
  invalid: boolean;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as EveryUnit)}>
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {EVERY_UNITS.map((u) => (
          <SelectItem key={u} value={u}>
            {EVERY_UNIT_LABEL[u]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const NEW_MESSAGE = { text: '', every: 1, unit: 'days' } as const;

function FollowUpFormDialog({
  open,
  onOpenChange,
  age,
  ageLabel,
  rightAway,
  stages,
  followUp,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  age: string;
  ageLabel: string;
  rightAway: boolean;
  stages: Option[];
  followUp?: FollowUpListItem;
}) {
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FollowUpForm>({
    resolver: zodResolver(followUpFormSchema),
    defaultValues: followUp
      ? {
          // Message 1's wait isn't used; 1 day keeps the hidden field valid.
          messages: followUp.messages.map((m) => ({
            id: m.id,
            text: m.text,
            ...splitHours(m.afterHours || 24),
          })),
          stage: followUp.stage,
          ...splitHours(followUp.everyHours),
          isActive: followUp.isActive,
        }
      : {
          messages: [NEW_MESSAGE],
          stage: stages[0]?.value ?? '',
          every: 1,
          unit: 'days',
          isActive: true,
        },
  });
  // keyName: the messages carry their own `id`, which the default key would hide.
  const { fields, append, remove } = useFieldArray({ control, name: 'messages', keyName: 'key' });

  async function onSubmit(values: FollowUpForm) {
    const res = await saveFollowUpAction(followUp?.id ?? null, age, values);
    if (!res.ok) return void toast.error(res.error);
    if (rightAway) toast.success(SAVED.APPROVED);
    else if (res.data === 'REJECTED') toast.warning(SAVED.REJECTED);
    else toast.success(SAVED[res.data]);
    if (!followUp) reset();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{followUp ? 'Edit follow-up' : 'Add follow-up'}</DialogTitle>
          <DialogDescription>
            For leads who first messaged {ageLabel} ago. Message 1 goes when a lead enters this
            group, each next message after its wait, then the last one repeats while they’re in it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <p className="text-xs text-muted-foreground">
            {rightAway
              ? 'You can use {name} and {course}. Everyone in this group wrote to you in the last 24 hours, so messages go out right away as normal messages. Imported leads who haven’t written yet don’t get them.'
              : `You can use {name} and {course}. Leads who wrote in the last 24 hours get each message as a normal message. Everyone else gets it once Meta approves its wording, usually within minutes, sometimes up to a day.${followUp ? ' Changing a message sends it to Meta again; its current version keeps going out until then.' : ''}`}
          </p>
          {fields.map((field, i) => {
            const err = errors.messages?.[i];
            return (
              <div
                key={field.key}
                className="flex flex-col gap-3 rounded-lg border border-border p-4"
              >
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <FormField
                      id={`f-text-${i}`}
                      label={`Message ${i + 1}`}
                      required
                      help={i === 0 ? 'Goes when a lead enters this group' : undefined}
                      error={err?.text?.message}
                    >
                      <Textarea
                        id={`f-text-${i}`}
                        rows={4}
                        maxLength={MAX_TEXT}
                        aria-invalid={!!err?.text}
                        {...register(`messages.${i}.text`)}
                      />
                    </FormField>
                  </div>
                  {i > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove message ${i + 1}`}
                      onClick={() => remove(i)}
                    >
                      <Trash2 className="size-5" />
                    </Button>
                  )}
                </div>
                {i > 0 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      id={`f-after-${i}`}
                      label="Send after"
                      required
                      help="After the previous message"
                      error={err?.every?.message}
                    >
                      <Input
                        id={`f-after-${i}`}
                        type="number"
                        min={1}
                        max={365}
                        aria-invalid={!!err?.every}
                        {...register(`messages.${i}.every`, { valueAsNumber: true })}
                      />
                    </FormField>
                    <FormField id={`f-after-unit-${i}`} label="Unit" required>
                      <Controller
                        control={control}
                        name={`messages.${i}.unit`}
                        render={({ field: f }) => (
                          <UnitSelect
                            id={`f-after-unit-${i}`}
                            value={f.value}
                            onChange={f.onChange}
                            invalid={!!err?.unit}
                          />
                        )}
                      />
                    </FormField>
                  </div>
                )}
              </div>
            );
          })}
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => append(NEW_MESSAGE)}
              disabled={fields.length >= MAX_MESSAGES}
            >
              <Plus className="size-4" aria-hidden />
              Add message
            </Button>
          </div>
          <FormField id="f-stage" label="Who gets it" required error={errors.stage?.message}>
            <Controller
              control={control}
              name="stage"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="f-stage" className="w-full" aria-invalid={!!errors.stage}>
                    <SelectValue placeholder="Choose leads" />
                  </SelectTrigger>
                  <SelectContent>
                    {stages.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="f-every"
              label={
                fields.length > 1 ? 'Then repeat the last message every' : 'Then repeat it every'
              }
              required
              error={errors.every?.message}
            >
              <Input
                id="f-every"
                type="number"
                min={1}
                max={365}
                aria-invalid={!!errors.every}
                {...register('every', { valueAsNumber: true })}
              />
            </FormField>
            <FormField id="f-unit" label="Unit" required error={errors.unit?.message}>
              <Controller
                control={control}
                name="unit"
                render={({ field }) => (
                  <UnitSelect
                    id="f-unit"
                    value={field.value}
                    onChange={field.onChange}
                    invalid={!!errors.unit}
                  />
                )}
              />
            </FormField>
          </div>
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => (
              <div className="flex items-center gap-2">
                <Switch id="f-active" checked={field.value} onCheckedChange={field.onChange} />
                <Label htmlFor="f-active">Active (sends automatically)</Label>
              </div>
            )}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {followUp ? 'Save changes' : 'Add follow-up'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RowActions({
  followUp: f,
  age,
  ageLabel,
  rightAway,
  stages,
}: {
  followUp: FollowUpListItem;
  age: string;
  ageLabel: string;
  rightAway: boolean;
  stages: Option[];
}) {
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const first = f.messages[0]?.text ?? '';
  const more = f.messages.length > 1 ? ` and the ${f.messages.length - 1} messages after it` : '';

  async function toggle() {
    const res = await setFollowUpActiveAction(f.id, !f.isActive);
    if (!res.ok) return void toast.error(res.error);
    toast.success(f.isActive ? 'Follow-up turned off' : 'Follow-up turned on');
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Follow-up actions">
            <MoreHorizontal className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog('edit')}>Edit follow-up</DropdownMenuItem>
          <DropdownMenuItem onSelect={toggle}>
            {f.isActive ? 'Turn off' : 'Turn on'}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
            Delete follow-up
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FollowUpFormDialog
        open={dialog === 'edit'}
        onOpenChange={(o) => setDialog(o ? 'edit' : null)}
        age={age}
        ageLabel={ageLabel}
        rightAway={rightAway}
        stages={stages}
        followUp={f}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(o) => setDialog(o ? 'delete' : null)}
        tone="danger"
        title={`Delete this follow-up for ${ageLabel}?`}
        description={`Leads in this group stop getting “${first.slice(0, 80)}${first.length > 80 ? '…' : ''}”${more}. Messages already sent stay in their chats.`}
        confirmLabel="Delete follow-up"
        onConfirm={async () => {
          const res = await deleteFollowUpAction(f.id);
          if (res.ok) toast.success('Follow-up deleted');
          else toast.error(res.error);
        }}
      />
    </>
  );
}

/** "+2 more messages" under message 1 in the list. */
function MoreMessages({ f }: { f: FollowUpListItem }) {
  const n = f.messages.length - 1;
  if (n < 1) return null;
  return (
    <span className="text-xs text-muted-foreground">
      +{n} more {n === 1 ? 'message' : 'messages'}
    </span>
  );
}

const timesLabel = (n: number) => (n === 1 ? 'Sent once' : `Sent ${n} times`);

/** Leads page, when an age tab is selected: the messages sent automatically to that group. */
export function FollowUpsCard({ age, ageLabel, rightAway, stages, followUps, canEdit }: Props) {
  const [adding, setAdding] = useState(false);
  const stageLabel = useMemo(() => new Map(stages.map((s) => [s.value, s.label])), [stages]);

  const columns = useMemo<DataTableColumn<FollowUpListItem>[]>(
    () => [
      {
        id: 'text',
        header: 'Message',
        cell: ({ row: { original: f } }) => (
          <div className="flex max-w-md flex-col gap-1">
            <span className="line-clamp-2 whitespace-pre-line">{f.messages[0]?.text}</span>
            <MoreMessages f={f} />
            {!rightAway && <Notes notes={reviewNotes(f)} />}
          </div>
        ),
      },
      { id: 'stage', header: 'Who gets it', cell: ({ row }) => stageLabel.get(row.original.stage) },
      {
        id: 'every',
        header: 'How often',
        cell: ({ row: { original: f } }) => sequenceLabel(f.messages, f.everyHours),
      },
      ...(rightAway
        ? []
        : [
            {
              id: 'review',
              header: 'Meta review',
              cell: ({ row }) => <StatusBadge status={worstReview(row.original.messages)} />,
            } satisfies DataTableColumn<FollowUpListItem>,
          ]),
      {
        id: 'active',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.isActive ? 'ACTIVE' : 'INACTIVE'} />,
      },
      { id: 'sent', header: 'Sent', cell: ({ row }) => row.original._count.sends },
      ...(canEdit
        ? [
            {
              id: 'actions',
              header: () => <span className="sr-only">Actions</span>,
              cell: ({ row }) => (
                <RowActions
                  followUp={row.original}
                  age={age}
                  ageLabel={ageLabel}
                  rightAway={rightAway}
                  stages={stages}
                />
              ),
            } satisfies DataTableColumn<FollowUpListItem>,
          ]
        : []),
    ],
    [age, ageLabel, rightAway, stages, stageLabel, canEdit],
  );

  return (
    <div className="mb-4">
      <SectionCard
        title={`Follow-ups for ${ageLabel}`}
        description={
          rightAway
            ? 'Sent automatically between 9 AM and 9 PM, as a normal message: everyone in this group wrote to you in the last 24 hours.'
            : 'Sent automatically between 9 AM and 9 PM. Leads who wrote in the last 24 hours get a normal message; everyone else gets it once Meta approves the wording.'
        }
        actions={
          canEdit && (
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              Add follow-up
            </Button>
          )
        }
      >
        <DataTable
          columns={columns}
          data={followUps}
          total={followUps.length}
          page={1}
          pageSize={Math.max(followUps.length, 1)}
          card={(f) => ({
            title: <span className="line-clamp-2 whitespace-pre-line">{f.messages[0]?.text}</span>,
            badge: (
              <>
                {!rightAway && <StatusBadge status={worstReview(f.messages)} />}
                <StatusBadge status={f.isActive ? 'ACTIVE' : 'INACTIVE'} />
              </>
            ),
            actions: canEdit ? (
              <RowActions
                followUp={f}
                age={age}
                ageLabel={ageLabel}
                rightAway={rightAway}
                stages={stages}
              />
            ) : undefined,
            meta: [
              { icon: Users, label: stageLabel.get(f.stage) },
              { icon: Repeat, label: sequenceLabel(f.messages, f.everyHours) },
              { icon: Send, label: timesLabel(f._count.sends) },
            ],
            footer:
              !rightAway && reviewNotes(f).length ? (
                <div className="flex flex-col gap-1">
                  <Notes notes={reviewNotes(f)} />
                </div>
              ) : undefined,
          })}
          emptyState={
            <EmptyState
              icon={MessageSquareText}
              title="No follow-ups for this group"
              description={
                canEdit
                  ? 'Add one to message these leads automatically while they’re in this group.'
                  : 'An admin can add one to message these leads automatically.'
              }
            />
          }
        />
      </SectionCard>
      {canEdit && (
        <FollowUpFormDialog
          open={adding}
          onOpenChange={setAdding}
          age={age}
          ageLabel={ageLabel}
          rightAway={rightAway}
          stages={stages}
        />
      )}
    </div>
  );
}
