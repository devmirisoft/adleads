'use client';

import { useState } from 'react';
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Plus, X } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  FormActions,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from '@/modules/core/components';
import { addQuestionAction } from '../services/actions';
import { MAX_BUTTONS, newQuestionSchema, type NewQuestion } from '../types';

const EMPTY: NewQuestion = { title: '', prompt: '', inputType: 'TEXT', options: [] };

/** "Add question": a custom question, asked just before the morning/evening question. */
export function AddQuestionDialog() {
  const [open, setOpen] = useState(false);
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<NewQuestion>({ resolver: zodResolver(newQuestionSchema), defaultValues: EMPTY });
  const { fields, append, remove } = useFieldArray({ control, name: 'options' });
  const buttons = useWatch({ control, name: 'inputType' }) === 'BUTTONS';

  async function onSubmit(values: NewQuestion) {
    const res = await addQuestionAction(values);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`“${values.title}” added before the batch question`);
    reset(EMPTY);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && setOpen(o)}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="size-4" aria-hidden />
          Add question
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add question</DialogTitle>
          <DialogDescription>
            It’s asked just before the batch question. Drag it to change the order.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <FormField
            id="nq-title"
            label="Short name"
            required
            help="Shown on the lead page and in filters, e.g. “Goal”."
            error={errors.title?.message}
          >
            <Input id="nq-title" aria-invalid={!!errors.title} {...register('title')} />
          </FormField>
          <FormField
            id="nq-prompt"
            label="Message the bot sends"
            required
            error={errors.prompt?.message}
          >
            <Textarea
              id="nq-prompt"
              rows={3}
              aria-invalid={!!errors.prompt}
              {...register('prompt')}
            />
          </FormField>
          <FormField id="nq-type" label="Answer" required>
            <Controller
              control={control}
              name="inputType"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => {
                    field.onChange(v);
                    if (v === 'BUTTONS' && fields.length === 0) append({ label: '' });
                  }}
                >
                  <SelectTrigger id="nq-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TEXT">Free text: they type anything</SelectItem>
                    <SelectItem value="BUTTONS">Buttons: they tap one (up to 3)</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
          {buttons && (
            <ButtonFields
              idPrefix="nq"
              fields={fields}
              register={(i) => register(`options.${i}.label`)}
              errors={(i) => errors.options?.[i]?.label?.message}
              listError={errors.options?.message ?? errors.options?.root?.message}
              onAdd={() => append({ label: '' })}
              onRemove={remove}
            />
          )}
          <FormActions>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Add question
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** 1–3 button labels with add and remove. Shared by "Add question" and the question editor. */
export function ButtonFields({
  idPrefix,
  fields,
  register,
  errors,
  listError,
  onAdd,
  onRemove,
}: {
  idPrefix: string;
  fields: { id: string }[];
  register: (i: number) => UseFormRegisterReturn;
  errors: (i: number) => string | undefined;
  listError?: string;
  onAdd: () => void;
  onRemove: (i: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {fields.map((f, i) => (
        <FormField
          key={f.id}
          id={`${idPrefix}-opt-${i}`}
          label={`Button ${i + 1}`}
          required
          error={errors(i)}
        >
          <div className="flex gap-2">
            <Input id={`${idPrefix}-opt-${i}`} aria-invalid={!!errors(i)} {...register(i)} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove button ${i + 1}`}
              disabled={fields.length <= 1}
              onClick={() => onRemove(i)}
            >
              <X className="size-5" />
            </Button>
          </div>
        </FormField>
      ))}
      {listError && (
        <p className="text-xs text-danger" role="alert">
          {listError}
        </p>
      )}
      {fields.length < MAX_BUTTONS && (
        <Button type="button" variant="outline" className="self-start" onClick={onAdd}>
          <Plus className="size-4" aria-hidden />
          Add button
        </Button>
      )}
    </div>
  );
}
