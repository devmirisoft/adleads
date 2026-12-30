import 'server-only';
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { bookableBatches, listableCourses } from '@/modules/enrollments';
import {
  MAX_BUTTONS,
  newQuestionSchema,
  questionUpdateSchema,
  type NewQuestion,
  type QuestionUpdate,
} from '../types';
import { optionValue, orderProblem } from '../utils';
import { slotDescription, timeSlots } from './steps/batch';
import { courseList } from './steps/course';
import { isCustomKey } from './steps/custom';

export function listQuestions() {
  return db.question.findMany({
    include: { options: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { step: 'asc' },
  });
}
export type ScriptQuestion = Awaited<ReturnType<typeof listQuestions>>[number];

function checkLabels(options: { label: string }[]) {
  const labels = options.map((o) => o.label.toLowerCase());
  if (new Set(labels).size !== labels.length) throw new Error('Option labels must be different.');
}

export async function updateQuestion(id: string, input: QuestionUpdate) {
  const q = questionUpdateSchema.parse(input);
  const current = await db.question.findUniqueOrThrow({
    where: { id },
    include: { options: true },
  });
  if (!q.isActive && ['name', 'batch'].includes(current.key)) {
    throw new Error('The name and batch questions are needed to book a trial, so they stay on.');
  }
  checkLabels(q.options);
  const custom = isCustomKey(current.key);
  const knownIds = new Set(current.options.map((o) => o.id));
  const kept = q.options.flatMap((o, sortOrder) =>
    o.id && knownIds.has(o.id) ? [{ id: o.id, label: o.label, sortOrder }] : [],
  );
  const renames = kept.map((o) =>
    db.questionOption.update({
      where: { id: o.id },
      // Custom buttons go out in the order they're listed; built-in ones keep theirs.
      data: { label: o.label, ...(custom && { sortOrder: o.sortOrder }) },
    }),
  );

  if (!custom) {
    await db.$transaction([
      db.question.update({ where: { id }, data: { prompt: q.prompt, isActive: q.isActive } }),
      ...renames,
    ]);
    return;
  }

  // Custom question: its options may be added, renamed or removed. A renamed option keeps its
  // value, so answers already given (and filters on them) still match.
  if (current.inputType === 'BUTTONS' && (q.options.length < 1 || q.options.length > MAX_BUTTONS)) {
    throw new Error('A buttons question needs 1 to 3 buttons.');
  }
  const taken = current.options.map((o) => o.value);
  const added = q.options.flatMap((o, sortOrder) => {
    if (o.id && knownIds.has(o.id)) return [];
    const value = optionValue(o.label, taken);
    taken.push(value);
    return [{ questionId: id, value, label: o.label, sortOrder }];
  });
  await db.$transaction([
    db.question.update({
      where: { id },
      data: { prompt: q.prompt, isActive: q.isActive, ...(q.title && { title: q.title }) },
    }),
    db.questionOption.deleteMany({
      where: { questionId: id, id: { notIn: kept.map((o) => o.id) } },
    }),
    ...renames,
    db.questionOption.createMany({ data: added }),
  ]);
}

/** The DB is ~170 ms away and renumbering is a query or two per question: more than the 5 s default. */
const TX = { timeout: 20_000 };

/**
 * Steps become 1, 2, 3… in the order of `ids` (every question). Leads part-way through the script
 * keep their question: their current_step moves with it. `step` is unique, so everything goes
 * through negative numbers first.
 */
async function renumber(tx: Prisma.TransactionClient, ids: string[]) {
  const before = await tx.question.findMany({ select: { id: true, step: true, key: true } });
  if (before.length !== ids.length || before.some((q) => !ids.includes(q.id))) {
    throw new Error(
      'The question list changed while you were editing. Reload the page and try again.',
    );
  }
  const byId = new Map(before.map((q) => [q.id, q]));
  const problem = orderProblem(ids.map((id) => byId.get(id)!.key));
  if (problem) throw new Error(problem);

  for (const [i, id] of ids.entries()) {
    const from = byId.get(id)!.step;
    const to = i + 1;
    await tx.question.update({ where: { id }, data: { step: -to } });
    if (from !== to) {
      await tx.lead.updateMany({ where: { currentStep: from }, data: { currentStep: -to } });
    }
  }
  await tx.$executeRaw`UPDATE "questions" SET "step" = -"step" WHERE "step" < 0`;
  await tx.$executeRaw`UPDATE "leads" SET "current_step" = -"current_step" WHERE "current_step" < 0`;
}

/** Drag-and-drop order from the Bot script page: every question's id, first to last. */
export async function reorderQuestions(ids: string[]) {
  await db.$transaction((tx) => renumber(tx, ids), TX);
}

/** A new custom question, asked just before the batch question. */
export async function addQuestion(input: NewQuestion) {
  const q = newQuestionSchema.parse(input);
  const options = q.inputType === 'BUTTONS' ? q.options : [];
  checkLabels(options);
  const taken: string[] = [];
  await db.$transaction(async (tx) => {
    const order = await tx.question.findMany({
      orderBy: { step: 'asc' },
      select: { id: true, key: true },
    });
    const created = await tx.question.create({
      data: {
        step: 0, // placeholder: renumber() gives it its place
        key: `custom_${randomBytes(3).toString('hex')}`,
        title: q.title,
        prompt: q.prompt,
        inputType: q.inputType,
        optionsSource: 'STATIC',
        options: {
          create: options.map((o, i) => {
            const value = optionValue(o.label, taken);
            taken.push(value);
            return { value, label: o.label, sortOrder: i };
          }),
        },
      },
    });
    const ids = order.map((o) => o.id);
    const batch = order.findIndex((o) => o.key === 'batch');
    ids.splice(batch === -1 ? ids.length : batch, 0, created.id);
    await renumber(tx, ids);
  }, TX);
}

/**
 * Deletes a custom question. Answers already given stay on the lead. A lead waiting on it moves to
 * the question after it (their reply then answers that one).
 */
export async function deleteQuestion(id: string) {
  await db.$transaction(async (tx) => {
    const order = await tx.question.findMany({
      orderBy: { step: 'asc' },
      select: { id: true, key: true, step: true },
    });
    const i = order.findIndex((q) => q.id === id);
    const q = order[i];
    if (!q) throw new Error('That question was already deleted. Reload the page.');
    if (!isCustomKey(q.key))
      throw new Error('Built-in questions can’t be deleted. Switch it off instead.');
    const next = order[i + 1];
    await tx.lead.updateMany({
      where: { currentStep: q.step },
      data: { currentStep: next?.step ?? null },
    });
    await tx.question.delete({ where: { id } });
    await renumber(
      tx,
      order.filter((o) => o.id !== id).map((o) => o.id),
    );
  }, TX);
}

export type OptionsPreview = {
  button: string;
  groups: { heading?: string; rows: { title: string; description: string }[] }[];
};

/**
 * What the course and batch questions would send right now, built by the same code the bot uses.
 * The Morning / Evening buttons depend on the course, so there's one group per course.
 */
export async function scriptPreview(): Promise<Record<'course' | 'batch', OptionsPreview>> {
  const courses = await listableCourses();
  const batches = await Promise.all(courses.map((c) => bookableBatches(c.id)));
  const { button, rows } = courseList(courses);
  return {
    course: { button: `a “${button}” list`, groups: courses.length ? [{ rows }] : [] },
    batch: {
      button: 'Morning and Evening buttons',
      groups: courses.map((c, i) => ({
        heading:
          timeSlots(batches[i]).length === 1
            ? `In ${c.name}: only one time open, booked without asking`
            : `In ${c.name}`,
        rows: timeSlots(batches[i]).map((s) => ({
          title: s.title,
          description: slotDescription(s.batch),
        })),
      })),
    },
  };
}
