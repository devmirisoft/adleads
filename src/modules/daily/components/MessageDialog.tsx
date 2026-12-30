'use client';

import { useEffect, useState } from 'react';
import {
  Controller,
  useForm,
  useWatch,
  type Control,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ImageIcon, Loader2, Trash2, Upload } from 'lucide-react';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormActions,
  FormField,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from '@/modules/core/components';
import { formatTime } from '@/modules/core/utils';
import type { ApprovedTemplate } from '@/modules/messaging';
import {
  TIME_OF_DAY,
  TIMES,
  VALUE_SOURCE_KEYS,
  VALUE_SOURCES,
  type ValueSource,
} from '../constants';
import type { DailyMessageItem } from '../services/queries';
import {
  countMatchesAction,
  deleteDailyMessageAction,
  saveDailyMessageAction,
  uploadDailyImageAction,
} from '../services/actions';
import {
  dailyMessageSchema,
  type DailyFilterInput,
  type DailyMessageInput,
  type DailyMessageValues,
  type FilterChoices,
} from '../types';
import { fillTemplate } from '../utils';

/** Radix Select has no empty value: "all" stands for "no filter on this". */
const ALL = 'all';
const templateKey = (t: { name: string; lang: string }) => `${t.name}|${t.lang}`;

/** What the dialog opens with: an existing message, or a new one on a day (maybe with a template). */
export type DialogTarget =
  { message: DailyMessageItem } | { day: number; template?: ApprovedTemplate };

function defaults(target: DialogTarget): DailyMessageInput {
  if ('message' in target) {
    const m = target.message;
    return {
      day: m.day,
      sendAt: m.sendAt,
      templateName: m.templateName,
      templateLang: m.templateLang,
      params: m.params,
      imageUrl: m.imageUrl ?? '',
      filter: m.filter,
      isActive: m.isActive,
    };
  }
  return {
    day: target.day,
    sendAt: '10:00',
    templateName: target.template?.name ?? '',
    templateLang: target.template?.lang ?? '',
    params: target.template ? guessParams(target.template) : {},
    imageUrl: '',
    filter: { stages: [] },
    isActive: true,
  };
}

/** A head start for placeholders: {{1}} / {{first_name}} → first name, a link button → payment link. */
function guessParams(t: ApprovedTemplate): DailyMessageInput['params'] {
  return Object.fromEntries(
    t.placeholders.flatMap((p, i): [string, ValueSource][] => {
      if (p.startsWith('button_')) return [[p, 'payment_link']];
      if (i === 0 || /name/i.test(p)) return [[p, 'name']];
      return [];
    }),
  );
}

/** A placeholder's label: "{{1}}", or the button it fills ("Link of the “Pay now” button"). */
function placeholderLabel(t: ApprovedTemplate, p: string) {
  if (!p.startsWith('button_')) return `What fills {{${p}}}`;
  const button = t.buttons[Number(p.slice('button_'.length))];
  return `End of the “${button?.text ?? 'link'}” button’s link`;
}

export function MessageDialog({
  target,
  onClose,
  templates,
  choices,
  canUpload,
}: {
  /** null = closed. */
  target: DialogTarget | null;
  onClose: () => void;
  templates: ApprovedTemplate[];
  choices: FilterChoices;
  canUpload: boolean;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-2xl">
        {target && (
          <MessageForm
            // A fresh form for each message opened.
            key={
              'message' in target ? target.message.id : `new-${target.day}-${target.template?.name}`
            }
            target={target}
            onDone={onClose}
            templates={templates}
            choices={choices}
            canUpload={canUpload}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function MessageForm({
  target,
  onDone,
  templates,
  choices,
  canUpload,
}: {
  target: DialogTarget;
  onDone: () => void;
  templates: ApprovedTemplate[];
  choices: FilterChoices;
  canUpload: boolean;
}) {
  const existing = 'message' in target ? target.message : null;
  const {
    control,
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<DailyMessageInput, unknown, DailyMessageValues>({
    resolver: zodResolver(dailyMessageSchema),
    defaultValues: defaults(target),
  });
  const [name, lang, params] = useWatch({
    control,
    name: ['templateName', 'templateLang', 'params'],
  });
  // The saved copy if Meta's list doesn't have it any more, so an old message still opens.
  const template =
    templates.find((t) => t.name === name && t.lang === lang) ??
    (existing?.templateName === name ? existing.template : undefined);
  const usable = templates.filter((t) => !t.unsupported);

  async function onSubmit(values: DailyMessageValues) {
    const res = await saveDailyMessageAction(existing?.id ?? null, values);
    if (!res.ok) return void toast.error(res.error);
    toast.success(
      `Day ${values.day}, ${formatTime(values.sendAt)}: “${values.templateName}” saved`,
    );
    onDone();
  }

  const samples = Object.fromEntries(
    Object.entries(params ?? {}).map(([p, source]) => [p, VALUE_SOURCES[source].sample]),
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{existing ? 'Edit daily message' : 'Add daily message'}</DialogTitle>
        <DialogDescription>
          Day 1 is the day the lead first messaged us. Times are IST.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="dm-day" label="Day" required error={errors.day?.message}>
            <Input
              id="dm-day"
              type="number"
              min={1}
              inputMode="numeric"
              aria-invalid={!!errors.day}
              {...register('day', { valueAsNumber: true })}
            />
          </FormField>
          <FormField id="dm-time" label="Time" required error={errors.sendAt?.message}>
            <Controller
              control={control}
              name="sendAt"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="dm-time" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {formatTime(t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        </div>

        <FormField id="dm-template" label="Template" required error={errors.templateName?.message}>
          <Select
            value={template ? templateKey(template) : ''}
            onValueChange={(v) => {
              const t = usable.find((x) => templateKey(x) === v);
              if (!t) return;
              setValue('templateName', t.name, { shouldDirty: true });
              setValue('templateLang', t.lang);
              setValue('params', guessParams(t));
            }}
          >
            <SelectTrigger id="dm-template" className="w-full" aria-invalid={!!errors.templateName}>
              <SelectValue placeholder="Choose an approved template" />
            </SelectTrigger>
            <SelectContent>
              {usable.map((t) => (
                <SelectItem key={templateKey(t)} value={templateKey(t)}>
                  {t.name} · {t.category.toLowerCase()}
                  {t.lang !== 'en' && ` · ${t.lang}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        {template && (
          <>
            <Preview template={template} values={samples} />
            {template.placeholders.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {template.placeholders.map((p) => (
                  <FormField
                    key={p}
                    id={`dm-param-${p}`}
                    label={placeholderLabel(template, p)}
                    required
                  >
                    <Select
                      value={params?.[p] ?? ''}
                      onValueChange={(v) =>
                        setValue('params', { ...params, [p]: v as ValueSource })
                      }
                    >
                      <SelectTrigger id={`dm-param-${p}`} className="w-full">
                        <SelectValue placeholder="Choose" />
                      </SelectTrigger>
                      <SelectContent>
                        {VALUE_SOURCE_KEYS.map((k) => (
                          <SelectItem key={k} value={k}>
                            {VALUE_SOURCES[k].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                ))}
              </div>
            )}
            {template.placeholders.length > 0 && (
              <p className="text-xs text-muted-foreground">
                A lead with no value for one of these (no batch yet, say) is skipped that day.
                Class and payment links go out as the lead’s personal link, so taps are checked and
                counted. A link typed into the template itself goes out as it is.
              </p>
            )}
            {template.header === 'IMAGE' && (
              <ImageField
                control={control}
                canUpload={canUpload}
                onUploaded={(url) => setValue('imageUrl', url, { shouldDirty: true })}
                register={register('imageUrl')}
                error={errors.imageUrl?.message}
              />
            )}
          </>
        )}

        <FilterFields control={control} choices={choices} />

        <FormActions>
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => (
              <div className="flex items-center gap-2 sm:mr-auto">
                <Switch id="dm-active" checked={field.value} onCheckedChange={field.onChange} />
                <Label htmlFor="dm-active">Send this message</Label>
              </div>
            )}
          />
          {existing && (
            <ConfirmDialog
              trigger={
                <Button type="button" variant="outline">
                  <Trash2 className="size-4" aria-hidden />
                  Delete
                </Button>
              }
              tone="danger"
              title={`Delete the day ${existing.day}, ${formatTime(existing.sendAt)} message “${existing.templateName}”?`}
              description="Leads won’t get it any more. Leads who already got it keep it in their chat."
              confirmLabel="Delete message"
              onConfirm={async () => {
                const res = await deleteDailyMessageAction(existing.id);
                if (!res.ok) return void toast.error(res.error);
                toast.success('Daily message deleted');
                onDone();
              }}
            />
          )}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Save message
          </Button>
        </FormActions>
      </form>
    </>
  );
}

/** The template as the lead will see it, with sample values. */
function Preview({
  template: t,
  values,
}: {
  template: ApprovedTemplate;
  values: Record<string, string>;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted p-4">
      <p className="text-xs text-muted-foreground">Preview with sample values</p>
      {t.header === 'IMAGE' && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ImageIcon className="size-4" aria-hidden /> Image at the top
        </p>
      )}
      {t.headerText && <p className="text-sm font-semibold">{t.headerText}</p>}
      <p className="text-sm whitespace-pre-wrap">{fillTemplate(t.body, values)}</p>
      {t.footer && <p className="text-xs text-muted-foreground">{t.footer}</p>}
      {t.buttons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {t.buttons.map((b, i) => (
            <span
              key={i}
              className="rounded-lg border border-border bg-background px-3 py-1 text-xs"
            >
              {b.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function ImageField({
  control,
  canUpload,
  onUploaded,
  register,
  error,
}: {
  control: Control<DailyMessageInput, unknown, DailyMessageValues>;
  canUpload: boolean;
  onUploaded: (url: string) => void;
  register: UseFormRegisterReturn<'imageUrl'>;
  error?: string;
}) {
  const [uploading, setUploading] = useState(false);
  const url = useWatch({ control, name: 'imageUrl' });

  async function upload(file: File) {
    setUploading(true);
    const form = new FormData();
    form.set('file', file);
    const res = await uploadDailyImageAction(form);
    setUploading(false);
    if (!res.ok) return void toast.error(res.error);
    onUploaded(res.data);
    toast.success('Image uploaded');
  }

  return (
    <div className="flex flex-col gap-3">
      <FormField
        id="dm-image"
        label="Image link"
        required
        help={
          canUpload
            ? 'Upload a JPG or PNG under 4 MB, or paste a public https link.'
            : 'Paste a public https link to a JPG or PNG. Uploads aren’t set up yet.'
        }
        error={error}
      >
        <Input id="dm-image" placeholder="https://" aria-invalid={!!error} {...register} />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        {canUpload && (
          <>
            <Label htmlFor="dm-image-file" className="sr-only">
              Upload image
            </Label>
            <Input
              id="dm-image-file"
              type="file"
              accept="image/jpeg,image/png"
              className="w-auto"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = '';
              }}
            />
            {uploading ? (
              <Loader2
                className="size-4 animate-spin text-muted-foreground"
                aria-label="Uploading"
              />
            ) : (
              <Upload className="size-4 text-muted-foreground" aria-hidden />
            )}
          </>
        )}
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-primary underline-offset-4 hover:underline"
          >
            View image
          </a>
        )}
      </div>
    </div>
  );
}

/** "Who gets it", in the leads-page order: stage → course → batch → answer. */
function FilterFields({
  control,
  choices,
}: {
  control: Control<DailyMessageInput, unknown, DailyMessageValues>;
  choices: FilterChoices;
}) {
  const filter = useWatch({ control, name: 'filter' });
  const count = useMatchCount(filter);

  return (
    <fieldset className="flex flex-col gap-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-medium">Who gets it</legend>
      <Controller
        control={control}
        name="filter.stages"
        render={({ field }) => (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Stage</p>
            <div className="flex flex-wrap gap-4">
              {choices.stages.map((s) => {
                const checked = (field.value ?? []).includes(s.value);
                return (
                  <div key={s.value} className="flex items-center gap-2">
                    <Checkbox
                      id={`dm-stage-${s.value}`}
                      checked={checked}
                      onCheckedChange={(on) =>
                        field.onChange(
                          on
                            ? [...(field.value ?? []), s.value]
                            : (field.value ?? []).filter((v) => v !== s.value),
                        )
                      }
                    />
                    <Label htmlFor={`dm-stage-${s.value}`}>{s.label}</Label>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">None ticked: every stage.</p>
          </div>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="dm-course" label="Course">
          <Controller
            control={control}
            name="filter.courseId"
            render={({ field }) => (
              <Select
                value={field.value ?? ALL}
                onValueChange={(v) => field.onChange(v === ALL ? undefined : v)}
              >
                <SelectTrigger id="dm-course" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any course</SelectItem>
                  {choices.courses.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        <FormField id="dm-batch" label="Batch">
          <Controller
            control={control}
            name="filter.batch"
            render={({ field }) => (
              <Select
                value={field.value ?? ALL}
                onValueChange={(v) => field.onChange(v === ALL ? undefined : v)}
              >
                <SelectTrigger id="dm-batch" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any batch</SelectItem>
                  <SelectItem value="morning">{TIME_OF_DAY.morning}</SelectItem>
                  <SelectItem value="evening">{TIME_OF_DAY.evening}</SelectItem>
                  {choices.batches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        <FormField id="dm-answer" label="Answer">
          <Controller
            control={control}
            name="filter.answer"
            render={({ field }) => (
              <Select
                value={field.value ? `${field.value.questionKey}=${field.value.value}` : ALL}
                onValueChange={(v) => {
                  if (v === ALL) return field.onChange(undefined);
                  const [questionKey, value] = v.split('=');
                  field.onChange({ questionKey, value });
                }}
                disabled={choices.answers.length === 0}
              >
                <SelectTrigger id="dm-answer" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any answer</SelectItem>
                  {choices.answers.map((q) => (
                    <SelectGroup key={q.questionKey}>
                      <SelectLabel>{q.title}</SelectLabel>
                      {q.options.map((o) => (
                        <SelectItem key={o.value} value={`${q.questionKey}=${o.value}`}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {count === null
          ? 'Counting leads…'
          : `Matches ${count.toLocaleString('en-IN')} lead${count === 1 ? '' : 's'} right now.`}
      </p>
    </fieldset>
  );
}

/** Leads the filter matches now, re-counted half a second after it stops changing. */
function useMatchCount(filter: DailyFilterInput | undefined) {
  const [count, setCount] = useState<number | null>(null);
  const key = JSON.stringify(filter ?? {});
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const res = await countMatchesAction(JSON.parse(key) as DailyFilterInput);
      if (live && res.ok) setCount(res.data);
    }, 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key]);
  return count;
}
