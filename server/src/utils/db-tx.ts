import type { Prisma } from "@prisma/client";

/**
 * Remote Neon Postgres can exceed Prisma's 5s interactive transaction default
 * under cold starts / parallel test load. Keep this modest to avoid masking
 * real deadlocks while tolerating normal network latency.
 */
export const INTERACTIVE_TX_OPTIONS: { timeout: number; maxWait: number; isolationLevel?: Prisma.TransactionIsolationLevel } = {
  maxWait: 10_000,
  timeout: 15_000,
};
