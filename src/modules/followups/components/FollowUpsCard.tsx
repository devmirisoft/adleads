'use client';

import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  Plus,
  Repeat,
  Send,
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
import { EVERY_UNIT_LABEL, EVERY_UNITS, MAX_TEXT } from '../constants';
import {
  deleteFollowUpAction,
  saveFollowUpAction,
  setFollowUpActiveAction,
} from '../services/actions';
import type { FollowUpListItem } from '../services/queries';
import { followUpFormSchema, type FollowUpForm } from '../types';
import { everyLabel, splitHours } from '../utils';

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

const SAVED: Record<FollowUpListItem['review'], string> = {
  APPROVED: 'Follow-up saved',
  PENDING:
    'Follow-up saved. Leads who haven’t written in 24 hours get it once Meta approves the wording.',
  REJECTED:
    'Follow-up saved, but Meta rejected the wording. Only leads who wrote in the last 24 hours will get it.',
};

/** Why it isn't reaching everyone yet, if it isn't. */
function reviewNote(f: FollowUpListItem): { text: string; danger: boolean } | null {
  const older = f.liveText
    ? 'Leads who haven’t written in 24 hours get the last approved version.'
    : null;
  if (f.review === 'PENDING') {
    const until = older ?? 'Until then, only leads who wrote in the last 24 hours get it.';
    return { text: `Waiting for Meta’s approval. ${until}`, danger: false };
  }
  if (f.review === 'REJECTED') {
    const reason = f.rejectedReason ? ` (${f.rejectedReason})` : '';
    const only = older ?? 'Only leads who wrote in the last 24 hours get it.';
    return {
      text: `Meta rejected this wording${reason}. ${only} Edit the message to try again.`,
      danger: true,
    };
  }
  return null;
}

function Note({ f }: { f: FollowUpListItem }) {
  const note = reviewNote(f);
  if (!note) return null;
  return (
    <span className={note.danger ? 'text-xs text-danger' : 'text-xs text-muted-foreground'}>
      {note.text}
    </span>
  );
}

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
          text: followUp.text,
          stage: followUp.stage,
          ...splitHours(followUp.everyHours),
          isActive: followUp.isActive,
        }
      : { text: '', stage: stages[0]?.value ?? '', every: 1, unit: 'days', isActive: true },
  });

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
            For leads who first messaged {ageLabel} ago. The first one goes when a lead enters this
            group, then it repeats while they’re in it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <FormField
            id="f-text"
            label="Message"
            required
            help={
              rightAway
                ? 'You can use {name} and {course}. Everyone in this group wrote to you in the last 24 hours, so it goes out right away as a normal message. Imported leads who haven’t written yet don’t get it.'
                : `You can use {name} and {course}. Leads who wrote in the last 24 hours get it as a normal message. Everyone else gets it once Meta approves the wording, usually within minutes, sometimes up to a day.${followUp ? ' Changing it sends it to Meta again; the current version keeps going out until then.' : ''}`
            }
            error={errors.text?.message}
          >
            <Textarea
              id="f-text"
              rows={5}
              maxLength={MAX_TEXT}
              aria-invalid={!!errors.text}
              {...register('text')}
            />
          </FormField>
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
            <FormField id="f-every" label="Send every" required error={errors.every?.message}>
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
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="f-unit" className="w-full" aria-invalid={!!errors.unit}>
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
        description={`Leads in this group stop getting “${f.text.slice(0, 80)}${f.text.length > 80 ? '…' : ''}”. Messages already sent stay in their chats.`}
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
            <span className="line-clamp-2 whitespace-pre-line">{f.text}</span>
            {!rightAway && <Note f={f} />}
          </div>
        ),
      },
      { id: 'stage', header: 'Who gets it', cell: ({ row }) => stageLabel.get(row.original.stage) },
      { id: 'every', header: 'How often', cell: ({ row }) => everyLabel(row.original.everyHours) },
      ...(rightAway
        ? []
        : [
            {
              id: 'review',
              header: 'Meta review',
              cell: ({ row }) => <StatusBadge status={row.original.review} />,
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
            title: <span className="line-clamp-2 whitespace-pre-line">{f.text}</span>,
            badge: (
              <>
                {!rightAway && <StatusBadge status={f.review} />}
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
              { icon: Repeat, label: everyLabel(f.everyHours) },
              { icon: Send, label: timesLabel(f._count.sends) },
            ],
            footer: !rightAway && reviewNote(f) ? <Note f={f} /> : undefined,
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
