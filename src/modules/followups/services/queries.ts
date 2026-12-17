import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import type { LeadAge } from '@/modules/leads';

const listArgs = {
  orderBy: { createdAt: 'asc' },
  include: {
    messages: { orderBy: { position: 'asc' } },
    _count: { select: { sends: true } },
  },
} satisfies Prisma.FollowUpFindManyArgs;

export type FollowUpListItem = Prisma.FollowUpGetPayload<typeof listArgs>;

/** The follow-ups set up for one age tab, oldest first. */
export function listFollowUps(age: LeadAge): Promise<FollowUpListItem[]> {
  return db.followUp.findMany({ where: { age }, ...listArgs });
}
