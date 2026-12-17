'use client';

import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import {
  Button,
  FormActions,
  FormField,
  Input,
  Label,
  SectionCard,
  Switch,
  toast,
} from '@/modules/core/components';
import {
  KEYWORD_LIST,
  KEYWORDS,
  settingsFormSchema,
  type AllSettings,
  type SettingsForm as Values,
} from '../constants/keys';
import { saveSettingsAction } from '../services/actions';

type RowProps = {
  id: string;
  word: string;
  does: string;
  on: boolean;
  onChange?: (on: boolean) => void;
};

function KeywordRow({ id, word, does, on, onChange }: RowProps) {
  return (
    <li className="flex items-start gap-3">
      <Switch
        id={id}
        checked={on}
        onCheckedChange={onChange}
        disabled={!onChange}
        aria-describedby={`${id}-help`}
      />
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{word}</Label>
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {does}
        </p>
      </div>
    </li>
  );
}

/** General tab: typed inputs for every settings key. */
export function SettingsForm({ settings }: { settings: AllSettings }) {
  const [first = 3, second = 22] = settings.nudge_after_hours;
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: {
      default_trial_days: settings.default_trial_days,
      reminder_days_before: settings.reminder_days_before,
      payment_link_expiry_hours: settings.payment_link_expiry_hours,
      first_nudge_hours: first,
      second_nudge_hours: second,
      keywords_off: settings.keywords_off,
    },
  });
  const num = { valueAsNumber: true } as const;

  async function onSubmit(values: Values) {
    const res = await saveSettingsAction(values);
    if (!res.ok) return void toast.error(res.error);
    toast.success('Settings saved');
    reset(values);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6" noValidate>
      <SectionCard title="Trials and payments">
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            id="s-trial"
            label="Default trial length (days)"
            required
            help="Courses can override this"
            error={errors.default_trial_days?.message}
          >
            <Input
              id="s-trial"
              type="number"
              min={1}
              max={30}
              aria-invalid={!!errors.default_trial_days}
              {...register('default_trial_days', num)}
            />
          </FormField>
          <FormField
            id="s-remind"
            label="Send payment link (days before trial ends)"
            required
            error={errors.reminder_days_before?.message}
          >
            <Input
              id="s-remind"
              type="number"
              min={0}
              max={14}
              aria-invalid={!!errors.reminder_days_before}
              {...register('reminder_days_before', num)}
            />
          </FormField>
          <FormField
            id="s-expiry"
            label="Payment link valid for (hours)"
            required
            error={errors.payment_link_expiry_hours?.message}
          >
            <Input
              id="s-expiry"
              type="number"
              min={1}
              max={720}
              aria-invalid={!!errors.payment_link_expiry_hours}
              {...register('payment_link_expiry_hours', num)}
            />
          </FormField>
        </div>
      </SectionCard>
      <SectionCard title="Bot" description="The bot's messages are edited on the Bot script page.">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="s-nudge1"
            label="First reminder (hours of silence)"
            required
            help="Leads stuck mid-questions get the question again"
            error={errors.first_nudge_hours?.message}
          >
            <Input
              id="s-nudge1"
              type="number"
              min={1}
              max={23}
              aria-invalid={!!errors.first_nudge_hours}
              {...register('first_nudge_hours', num)}
            />
          </FormField>
          <FormField
            id="s-nudge2"
            label="Second reminder (hours of silence)"
            required
            help="Under 24 — after that only templates are allowed"
            error={errors.second_nudge_hours?.message}
          >
            <Input
              id="s-nudge2"
              type="number"
              min={1}
              max={23}
              aria-invalid={!!errors.second_nudge_hours}
              {...register('second_nudge_hours', num)}
            />
          </FormField>
        </div>
      </SectionCard>
      <SectionCard
        title="Keywords"
        description="Words a lead can send at any time. Turn one off and the bot reads it as a normal reply. RESTART and the CHANGE words only work until a seat is booked. If a bot message mentions a word you turn off, edit it on the Bot script page."
      >
        <Controller
          control={control}
          name="keywords_off"
          render={({ field }) => (
            <ul className="grid gap-4 sm:grid-cols-2">
              <KeywordRow
                id="k-stop"
                word="STOP"
                does="Unsubscribes the lead. Always on: WhatsApp requires a way to opt out."
                on
              />
              {KEYWORD_LIST.map((word, i) => (
                <KeywordRow
                  key={word}
                  id={`k-${i}`}
                  word={word}
                  does={KEYWORDS[word]}
                  on={!field.value.includes(word)}
                  onChange={(on) =>
                    // Keep the list's order, so switching a word back on leaves the form clean.
                    field.onChange(
                      KEYWORD_LIST.filter((k) => (k === word ? !on : field.value.includes(k))),
                    )
                  }
                />
              ))}
            </ul>
          )}
        />
      </SectionCard>
      <FormActions>
        <Button type="submit" disabled={isSubmitting || !isDirty}>
          {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Save changes
        </Button>
      </FormActions>
    </form>
  );
}
