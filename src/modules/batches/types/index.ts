import { z } from 'zod';
import type { ApiResult, LinkKind } from '@/modules/core/types';

/** Optional: blank = all day / from today / no end (the service fills these in). */
const hhmm = z
  .string()
  .regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Use 24-hour HH:mm, e.g. 19:00')
  .optional();
const ymd = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Pick a date')
  .optional();
const blank = (v: unknown) => (v === '' ? undefined : v);
const isHttpsUrl = (v: string) => /^https:\/\/\S+$/.test(v) && URL.canParse(v);
const PASTE_HTTPS = 'Paste the full link, starting with https://';
/** Optional, and pasted into WhatsApp messages: a real https:// URL with no spaces. Blank = none yet. */
const classLink = z
  .string()
  .trim()
  .max(500, 'Keep it under 500 characters')
  .refine((v) => v === '' || isHttpsUrl(v), { message: PASTE_HTTPS })
  .optional();

/** Shared by the batch form and the create/update services. Dates are IST calendar dates. */
export const batchInputSchema = z
  .object({
    courseId: z.uuid('Pick a course'),
    name: z.string().trim().min(2, 'At least 2 characters').max(60, 'Keep it under 60 characters'),
    /** 1 = Mon … 7 = Sun */
    daysOfWeek: z.array(z.number().int().min(1).max(7)).min(1, 'Pick at least one day'),
    startTime: hhmm,
    endTime: hhmm,
    startDate: ymd,
    endDate: ymd,
    trialLink: classLink,
    paidLink: classLink,
  })
  .refine((b) => !b.startTime || !b.endTime || b.endTime > b.startTime, {
    path: ['endTime'],
    message: 'Must be after the start time',
  })
  .refine((b) => !b.startDate || !b.endDate || b.endDate >= b.startDate, {
    path: ['endDate'],
    message: 'Must be on or after the start date',
  });
export type BatchInput = z.infer<typeof batchInputSchema>;

/** A link this save changed to a new value, and how many people could be sent it. */
export type LinkChange = { kind: LinkKind; recipients: number };
/** Queues the new link for everyone holding the old one. Returns how many sends were queued. */
export type SendNewLink = (batchId: string, kind: LinkKind) => Promise<ApiResult<number>>;

/** What can fill a course-link template's {{…}}. `sample` fills the form's preview. */
export const LINK_TEMPLATE_VALUES = {
  name: { label: 'First name', sample: 'Priya' },
  course: { label: 'Course', sample: 'Yoga basics' },
  batch: { label: 'Batch', sample: 'Morning Mon–Fri' },
  class_time: { label: 'Class time', sample: '7:00 PM' },
  video_number: { label: 'Video number', sample: '3' },
  video_link: { label: 'Video link', sample: 'https://example.com/v/1a2b' },
} as const;
export type LinkTemplateValue = keyof typeof LINK_TEMPLATE_VALUES;
export const LINK_TEMPLATE_VALUE_KEYS = Object.keys(LINK_TEMPLATE_VALUES) as [
  LinkTemplateValue,
  ...LinkTemplateValue[],
];

/** The approved template a course's links go out in: a copy of what sending needs + what fills each {{…}}. */
export const linkTemplateSchema = z
  .object({
    name: z.string().min(1).max(512),
    lang: z.string().min(1).max(16),
    named: z.boolean(),
    body: z.string().max(1024),
    /** Body placeholders in sending order: "1", "2"… or "first_name". */
    placeholders: z.array(z.string().max(64)).max(20),
    params: z.record(z.string(), z.enum(LINK_TEMPLATE_VALUE_KEYS)),
  })
  .refine((t) => t.placeholders.every((p) => t.params[p]), 'Choose what fills each {{…}}');
export type LinkTemplate = z.infer<typeof linkTemplateSchema>;

/** The parts of an approved Meta template the course form reads (messaging's ApprovedTemplate fits). */
export type TemplateChoice = {
  name: string;
  lang: string;
  category: string;
  header: string;
  body: string;
  named: boolean;
  placeholders: string[];
  unsupported?: string;
};

/** Shared by the course form and its server action. Fee entered in rupees. */
export const courseInputSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(100, 'Keep it under 100 characters'),
  description: z
    .string()
    .trim()
    .min(1, 'Add a short description')
    .max(72, 'WhatsApp shows at most 72 characters here'),
  feeRupees: z
    .number('Enter the fee')
    .positive('Enter the fee')
    .max(1_000_000)
    .multipleOf(0.01, 'Use at most 2 decimals'),
  /** null → the default from Settings. */
  trialDays: z.number().int('Whole days only').min(1).max(30).nullable(),
  sortOrder: z.number('Enter a number').int('Whole numbers only').min(0).max(999),
  isActive: z.boolean(),
  /** Objects, not strings: react-hook-form's useFieldArray needs them. The service stores the urls. */
  links: z
    .array(
      z.object({
        url: z
          .string()
          .trim()
          .max(500, 'Keep it under 500 characters')
          .refine(isHttpsUrl, PASTE_HTTPS),
      }),
    )
    .max(400, 'At most 400 links'),
  linkIntervalDays: z
    .number('Enter a number')
    .int('Whole days only')
    .min(1, 'At least 1')
    .max(30, 'At most 30'),
  /** null = the built-in course link message. */
  linkTemplate: linkTemplateSchema.nullable(),
});
export type CourseInput = z.infer<typeof courseInputSchema>;

export const batchFiltersSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  status: z.preprocess(blank, z.enum(['OPEN', 'CLOSED']).optional()).catch(undefined),
  courseId: z.preprocess(blank, z.uuid().optional()).catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(10).max(100).catch(25),
});
export type BatchFilters = z.infer<typeof batchFiltersSchema>;
