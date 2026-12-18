import { z } from 'zod';

/**
 * Words a lead can send at any time, and what the bot does. Staff can turn each one off; an off
 * word is read as a normal reply. STOP isn't here: opting out always works (WhatsApp requires it).
 */
export const KEYWORDS = {
  HELP: 'Hands the chat to staff.',
  AGENT: 'Same as HELP.',
  RESTART: 'Starts the questions again from the name.',
  CHANGE: 'Goes back to choosing a course.',
  'CHANGE NAME': 'Goes back to the name question.',
  'CHANGE COURSE': 'Goes back to choosing a course.',
  'CHANGE BATCH': 'Goes back to choosing a batch.',
} as const;
export type Keyword = keyof typeof KEYWORDS;
export const KEYWORD_LIST = Object.keys(KEYWORDS) as [Keyword, ...Keyword[]];

/** Every setting key, its type and default. The settings table may lack a row — the default applies. */
export const SETTINGS = {
  /** Keywords turned off on the Settings page. */
  keywords_off: { schema: z.array(z.enum(KEYWORD_LIST)), default: [] as Keyword[] },
  default_trial_days: { schema: z.number().int().min(1).max(30), default: 3 },
  /** The course the bot books when the course question is off (null: the first listed course). */
  default_course_id: { schema: z.uuid().nullable(), default: null as string | null },
  /** Days between payment links, after the first one 24 h after the trial link. */
  payment_link_interval_days: { schema: z.number().int().min(1).max(30), default: 2 },
  payment_link_expiry_hours: { schema: z.number().int().min(1).max(720), default: 72 },
  nudge_after_hours: {
    schema: z.array(z.number().int().min(1).max(23)).max(2),
    default: [3, 22] as number[],
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]['default'];
export type AllSettings = { [K in SettingKey]: SettingValue<K> };

const whole = (label: string, min: number, max: number) =>
  z
    .number(`Enter ${label}`)
    .int('Whole numbers only')
    .min(min, `At least ${min}`)
    .max(max, `At most ${max}`);

/** The General tab form (shared with its server action). */
export const settingsFormSchema = z
  .object({
    default_trial_days: whole('the trial length', 1, 30),
    default_course_id: z.uuid().nullable(),
    payment_link_interval_days: whole('days', 1, 30),
    payment_link_expiry_hours: whole('hours', 1, 720),
    first_nudge_hours: whole('hours', 1, 23),
    second_nudge_hours: whole('hours', 1, 23),
    keywords_off: z.array(z.enum(KEYWORD_LIST)),
  })
  .refine((s) => s.second_nudge_hours > s.first_nudge_hours, {
    path: ['second_nudge_hours'],
    message: 'Must be later than the first reminder',
  });
export type SettingsForm = z.infer<typeof settingsFormSchema>;

export const ROLE_LABEL = { ADMIN: 'Admin', SALES: 'Sales', VIEWER: 'Viewer' } as const;

/** Add user form (shared with its server action). */
export const newUserSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(80),
  email: z.email('Enter a valid email'),
  role: z.enum(['ADMIN', 'SALES', 'VIEWER'], 'Choose a role'),
  password: z.string().min(10, 'At least 10 characters').max(200),
});
export type NewUser = z.infer<typeof newUserSchema>;
