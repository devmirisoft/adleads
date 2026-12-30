'use client';

import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Trash2 } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  FormActions,
  FormField,
  Input,
  KeyValueList,
  Label,
  SectionCard,
  Switch,
  Textarea,
  toast,
} from '@/modules/core/components';
import { deleteQuestionAction, saveQuestionAction } from '../services/actions';
import type { OptionsPreview, ScriptQuestion } from '../services/script';
import { questionUpdateSchema, type QuestionUpdate } from '../types';
import { ButtonFields } from './AddQuestionDialog';

const INPUT_LABEL = { TEXT: 'Free text', BUTTONS: 'Buttons', LIST: 'List' } as const;
const SOURCE_HINT = {
  STATIC: '',
  COURSES:
    'Options: the active courses (edit them on the Courses tab). Switched off, it’s asked on trial day 7 instead and the lead gets the default course from Settings until then.',
  BATCHES:
    'Each button books the earliest open batch of that time (before or after 12 PM) in their course. With only one time open, the bot books it without asking and sends the trial link.',
} as const;
const CONFIRM_HINT = 'Their name, age, course and batch are listed above this message.';
const CUSTOM_HINT = {
  TEXT: 'Any reply is saved as the answer.',
  BUTTONS: 'The lead taps one; a typed reply that matches a button counts too.',
  LIST: '',
} as const;

const isCustom = (q: ScriptQuestion) => q.key.startsWith('custom_');

/** A question's name for staff: a custom one's short name, else its key ("Step 2: age"). */
export const questionName = (q: ScriptQuestion) => (isCustom(q) ? (q.title ?? 'Question') : q.key);

/** One bot question: prompt, option labels, on/off, and the list it sends (`preview`). */
export function QuestionEditor({
  question: q,
  preview,
}: {
  question: ScriptQuestion;
  preview?: OptionsPreview;
}) {
  const custom = isCustom(q);
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    reset,
  } = useForm<QuestionUpdate>({
    resolver: zodResolver(questionUpdateSchema),
    defaultValues: {
      ...(custom && { title: q.title ?? '' }),
      prompt: q.prompt,
      isActive: q.isActive,
      options: q.options.map((o) => ({ id: o.id, label: o.label })),
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'options' });

  async function onSubmit(values: QuestionUpdate) {
    const res = await saveQuestionAction(q.id, values);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`“${custom ? values.title : q.key}” saved`);
    reset(values);
  }

  const description = custom
    ? `Custom · ${INPUT_LABEL[q.inputType]}. ${CUSTOM_HINT[q.inputType]}`
    : `${INPUT_LABEL[q.inputType]}. ${q.key === 'confirm' ? CONFIRM_HINT : SOURCE_HINT[q.optionsSource]}`;

  return (
    <SectionCard
      title={`Step ${q.step}: ${questionName(q)}`}
      description={description}
      actions={
        custom && (
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="icon" aria-label={`Delete the ${q.title} question`}>
                <Trash2 className="size-5" />
              </Button>
            }
            tone="danger"
            title={`Delete the “${q.title}” question?`}
            description="Leads already asked keep their answers. Anyone waiting on it moves to the next question."
            confirmLabel="Delete question"
            onConfirm={async () => {
              const res = await deleteQuestionAction(q.id);
              if (!res.ok) return void toast.error(res.error);
              toast.success(`“${q.title}” deleted`);
            }}
          />
        )
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        {custom && (
          <FormField
            id={`q-${q.id}-title`}
            label="Short name"
            required
            help="Shown on the lead page and in filters."
            error={errors.title?.message}
          >
            <Input id={`q-${q.id}-title`} aria-invalid={!!errors.title} {...register('title')} />
          </FormField>
        )}
        <FormField
          id={`q-${q.id}-prompt`}
          label="Message the bot sends"
          required
          help="You can use {name}: the lead's first name, once they've given it."
          error={errors.prompt?.message}
        >
          <Textarea
            id={`q-${q.id}-prompt`}
            rows={3}
            aria-invalid={!!errors.prompt}
            {...register('prompt')}
          />
        </FormField>
        {preview && <OptionsPreviewList preview={preview} />}
        {custom && q.inputType === 'BUTTONS' && (
          <ButtonFields
            idPrefix={`q-${q.id}`}
            fields={fields}
            register={(i) => register(`options.${i}.label`)}
            errors={(i) => errors.options?.[i]?.label?.message}
            listError={errors.options?.message}
            onAdd={() => append({ label: '' })}
            onRemove={remove}
          />
        )}
        {!custom && fields.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f, i) => (
              <FormField
                key={f.id}
                id={`q-${q.id}-opt-${i}`}
                label={`Button: ${q.options[i]?.value}`}
                required
                error={errors.options?.[i]?.label?.message}
              >
                <Input
                  id={`q-${q.id}-opt-${i}`}
                  aria-invalid={!!errors.options?.[i]?.label}
                  {...register(`options.${i}.label`)}
                />
              </FormField>
            ))}
          </div>
        )}
        <FormActions>
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => (
              <div className="flex items-center gap-2 sm:mr-auto">
                <Switch
                  id={`q-${q.id}-active`}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
                <Label htmlFor={`q-${q.id}-active`}>Ask this question</Label>
              </div>
            )}
          />
          <Button type="submit" disabled={isSubmitting || !isDirty}>
            {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Save changes
          </Button>
        </FormActions>
      </form>
    </SectionCard>
  );
}

const NOTHING_OPEN =
  'No course has an open batch right now, so the bot hands the lead to staff here.';

/** The list the lead gets under this question, as the bot would build it right now. */
function OptionsPreviewList({ preview }: { preview: OptionsPreview }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <p className="text-sm font-medium">What the lead sees: {preview.button}</p>
      {preview.groups.length === 0 && (
        <p className="text-xs text-muted-foreground">{NOTHING_OPEN}</p>
      )}
      {preview.groups.map((g, i) => (
        <div key={g.heading ?? i} className="flex flex-col gap-2">
          {g.heading && <p className="text-xs text-muted-foreground">{g.heading}</p>}
          <KeyValueList items={g.rows.map((r) => ({ label: r.title, value: r.description }))} />
        </div>
      ))}
    </div>
  );
}
