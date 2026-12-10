import 'server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@/generated/prisma/client';
import { config } from './config';

// One client per process; reused across dev hot reloads.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: config.DATABASE_URL,
      max: 10,
      // pg applies this both to opening a connection and to waiting for a free one. The DB is a
      // ~170 ms round trip away and a new connection takes ~1 s (3 s+ from WSL), so a busy page
      // queued past 5 s and crashed with "timeout exceeded when trying to connect".
      connectionTimeoutMillis: 15_000,
      // Keep connections open between clicks instead of paying that setup again after each pause.
      idleTimeoutMillis: 300_000,
      keepAlive: true, // so routers/NAT don't silently drop the idle ones
    }),
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;

/** The client inside `db.$transaction(async (tx) => …)`. Services that may run inside a caller's transaction take `tx = db`. */
export type Tx = Prisma.TransactionClient;

/** Unique-constraint violation (duplicate key) — how we detect "already processed". */
export const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
