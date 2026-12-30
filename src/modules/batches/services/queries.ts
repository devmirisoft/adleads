import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import type { Paginated } from '@/modules/core/types';
import type { BatchFilters } from '../types';
import { batchSchedule, isOngoing } from '../utils';

const listInclude = { course: { select: { id: true, name: true } } } satisfies Prisma.BatchInclude;
export type BatchListItem = Prisma.BatchGetPayload<{ include: typeof listInclude }>;

const batchWhere = (f: BatchFilters): Prisma.BatchWhereInput => ({
  ...(f.q && { name: { contains: f.q, mode: 'insensitive' } }),
  ...(f.status && { status: f.status }),
  ...(f.courseId && { courseId: f.courseId }),
});
const listOrder = [
  { status: 'asc' },
  { course: { sortOrder: 'asc' } },
  { startTime: 'asc' },
] satisfies Prisma.BatchOrderByWithRelationInput[];

export async function listBatches(f: BatchFilters): Promise<Paginated<BatchListItem>> {
  const where = batchWhere(f);
  const [items, total] = await Promise.all([
    db.batch.findMany({
      where,
      include: listInclude,
      orderBy: listOrder,
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
    db.batch.count({ where }),
  ]);
  return { items, total, page: f.page, pageSize: f.pageSize };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** CSV rows (header first) for every batch matching the filters. */
export async function exportBatches(f: BatchFilters): Promise<unknown[][]> {
  const rows = await db.batch.findMany({
    where: batchWhere(f),
    include: listInclude,
    orderBy: listOrder,
  });
  return [
    [
      'Course',
      'Batch',
      'Days / time (IST)',
      'Starts',
      'Ends',
      'Seats taken',
      'Status',
      'Trial link',
      'Paid link',
    ],
    ...rows.map((b) => [
      b.course.name,
      b.name,
      batchSchedule(b),
      ymd(b.startDate),
      isOngoing(b.endDate) ? '' : ymd(b.endDate),
      b.seatsTaken,
      b.status,
      b.trialLink,
      b.paidLink,
    ]),
  ];
}

/** Every batch, for filters and the dashboard (small table). */
export function listAllBatches() {
  return db.batch.findMany({
    include: listInclude,
    orderBy: [{ course: { sortOrder: 'asc' } }, { startTime: 'asc' }],
  });
}

export function getBatch(id: string) {
  return db.batch.findUnique({ where: { id }, include: listInclude });
}

export function listCourses() {
  return db.course.findMany({
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { batches: true, leads: true } } },
  });
}
export type CourseListItem = Awaited<ReturnType<typeof listCourses>>[number];
