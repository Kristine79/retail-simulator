import { createHash } from "node:crypto";
import { OperationType, Prisma, VisitStatus } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { isIdempotencyConflict } from "../utils/prisma-errors.js";
import { createRng } from "../utils/random.js";
import { createSale } from "./sale.service.js";
import { advanceDay } from "./game.service.js";

function isP2034(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";
}

async function withP2034Retry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isP2034(err) || i === attempts - 1) throw err;
    }
  }
  throw lastErr;
}

export interface SimulateInput {
  gameId: string;
  storeId: string;
  days: number;
  customersPerDay: number;
  seed?: string | number;
  idempotencyKey: string;
}

export interface SimulationSummary {
  runKey: string;
  gameId: string;
  storeId: string;
  startDay: number;
  endDay: number;
  daysSimulated: number;
  customersPerDay: number;
  seed: string | number | null;
  totalVisits: number;
  servedVisits: number;
  partiallyServedVisits: number;
  unmetVisits: number;
  salesOperations: number;
  unmetDemandOperations: number;
  totalRevenue: string;
  totalUnmetDemandQty: number;
  finalBalance: string;
  idempotent: boolean;
}

type SimParams = {
  gameId: string;
  storeId: string;
  days: number;
  customersPerDay: number;
  seed: string | number | null;
};

function normalizeSeed(seed: string | number | undefined): string | number | null {
  if (seed === undefined) return null;
  if (typeof seed === "number") {
    if (!Number.isInteger(seed)) throw new AppError(400, "VALIDATION_ERROR", "seed должен быть целым числом или строкой");
    return seed;
  }
  const trimmed = seed.trim();
  if (!trimmed) throw new AppError(400, "VALIDATION_ERROR", "seed не может быть пустым");
  return trimmed;
}

function stableId(prefix: string, runKey: string, ...parts: Array<string | number>): string {
  const hash = createHash("sha256").update([runKey, ...parts.map(String)].join("|")).digest("hex").slice(0, 24);
  return `${prefix}_${hash}`;
}

function sameParams(a: SimParams, b: SimParams): boolean {
  return a.gameId === b.gameId
    && a.storeId === b.storeId
    && a.days === b.days
    && a.customersPerDay === b.customersPerDay
    && a.seed === b.seed;
}

function parseParams(metadata: unknown, expectedKind?: string): SimParams | null {
  if (!metadata || typeof metadata !== "object") return null;
  const m = metadata as any;
  if (expectedKind && m.kind !== expectedKind) return null;
  const p = m.params;
  if (!p || typeof p !== "object") return null;
  if (typeof m.gameId !== "string" || typeof m.storeId !== "string") return null;
  if (typeof p.days !== "number" || typeof p.customersPerDay !== "number") return null;
  const seed = p.seed === undefined || p.seed === null || typeof p.seed === "string" || typeof p.seed === "number" ? (p.seed ?? null) : null;
  return { gameId: m.gameId, storeId: m.storeId, days: p.days, customersPerDay: p.customersPerDay, seed };
}

function summaryFromMetadata(metadata: unknown): SimulationSummary | null {
  if (!metadata || typeof metadata !== "object") return null;
  const m = metadata as any;
  if (m.kind !== "SIMULATION_RUN_COMPLETED" || !m.summary) return null;
  return m.summary as SimulationSummary;
}

function assertCompletedSimulationRecord(
  existing: { gameId: string; type: OperationType; metadata: Prisma.JsonValue },
  input: SimulateInput,
  params: SimParams,
) {
  if (existing.gameId !== input.gameId || existing.type !== OperationType.SYSTEM) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другой операции");
  }
  const existingParams = parseParams(existing.metadata, "SIMULATION_RUN_COMPLETED");
  if (!existingParams || !sameParams(existingParams, params)) {
    throw new AppError(409, "SIMULATION_PARAMS_CONFLICT", "Запуск симуляции с этим Idempotency-Key уже существует с другими параметрами");
  }
  const summary = summaryFromMetadata(existing.metadata);
  if (!summary || summary.runKey !== input.idempotencyKey || summary.gameId !== input.gameId || summary.storeId !== input.storeId) {
    throw new AppError(409, "SIMULATION_PARAMS_CONFLICT", "Завершённый запуск симуляции с этим Idempotency-Key повреждён");
  }
  return summary;
}

async function getStoreOrThrow(gameId: string, storeId: string) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  return store;
}

async function loadPlanData(gameId: string, storeId: string) {
  const [customers, inventory, coeffs] = await Promise.all([
    prisma.customer.findMany({ where: { gameId }, orderBy: { id: "asc" } }),
    prisma.inventory.findMany({
      where: { storeId, product: { isActive: true } },
      include: { product: true },
      orderBy: { productId: "asc" },
    }),
    prisma.adaptationParameter.findMany({ where: { storeId }, select: { productId: true, demandCoefficient: true } }),
  ]);
  if (customers.length === 0) throw new AppError(400, "NO_CUSTOMERS", "В игре нет покупателей");
  if (inventory.length === 0) throw new AppError(400, "NO_PRODUCTS", "В магазине нет товаров для симуляции");
  const coeffByProduct = new Map(coeffs.map((c) => [c.productId, c.demandCoefficient]));
  const products = inventory.map((i) => ({ product: i.product, demandCoefficient: coeffByProduct.get(i.productId) ?? 1.0 }));
  return { customers, products };
}

async function ensureStartedRecord(input: SimulateInput, startDay: number, params: SimParams) {
  const existing = await prisma.operation.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.gameId !== input.gameId || existing.type !== OperationType.SYSTEM) {
      throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другой операции");
    }
    const existingParams = parseParams(existing.metadata, "SIMULATION_RUN_STARTED");
    if (!existingParams || !sameParams(existingParams, params)) {
      throw new AppError(409, "SIMULATION_PARAMS_CONFLICT", "Запуск симуляции с этим Idempotency-Key уже существует с другими параметрами");
    }
    return { record: existing, fresh: false };
  }

  const game = await prisma.game.findUnique({ where: { id: input.gameId } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

  try {
    return {
      record: await prisma.operation.create({
      data: {
        gameId: input.gameId,
        storeId: input.storeId,
        type: OperationType.SYSTEM,
        amount: 0n,
        balanceBefore: game.balance,
        balanceAfter: game.balance,
        gameDay: startDay,
        description: `Симуляция запущена: ${params.days} дн., ${params.customersPerDay} покуп./день`,
        idempotencyKey: input.idempotencyKey,
        metadata: {
          kind: "SIMULATION_RUN_STARTED",
          status: "STARTED",
          gameId: input.gameId,
          storeId: input.storeId,
          startDay,
          params: { days: params.days, customersPerDay: params.customersPerDay, seed: params.seed },
        },
      },
    }),
      fresh: true,
    };
  } catch (err) {
    if (isIdempotencyConflict(err)) {
      const raced = await prisma.operation.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (raced) {
        if (raced.gameId !== input.gameId || raced.type !== OperationType.SYSTEM) {
          throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другой операции");
        }
        const existingParams = parseParams(raced.metadata, "SIMULATION_RUN_STARTED");
        if (!existingParams || !sameParams(existingParams, params)) {
          throw new AppError(409, "SIMULATION_PARAMS_CONFLICT", "Запуск симуляции с этим Idempotency-Key уже существует с другими параметрами");
        }
        return { record: raced, fresh: false };
      }
    }
    throw err;
  }
}

export async function simulateDays(input: SimulateInput): Promise<SimulationSummary> {
  if (!input.gameId || typeof input.gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!input.storeId || typeof input.storeId !== "string") throw new AppError(400, "VALIDATION_ERROR", "storeId обязателен");
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 30) {
    throw new AppError(400, "VALIDATION_ERROR", "days должен быть целым числом от 1 до 30");
  }
  if (!Number.isInteger(input.customersPerDay) || input.customersPerDay < 1 || input.customersPerDay > 50) {
    throw new AppError(400, "VALIDATION_ERROR", "customersPerDay должен быть целым числом от 1 до 50");
  }
  if (input.days * input.customersPerDay > 300) {
    throw new AppError(400, "VALIDATION_ERROR", "Слишком большой запуск: days * customersPerDay не должен превышать 300");
  }
  if (typeof input.idempotencyKey !== "string" || !input.idempotencyKey.trim()) {
    throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key обязателен для симуляции");
  }

  const seed = normalizeSeed(input.seed);
  const params: SimParams = {
    gameId: input.gameId,
    storeId: input.storeId,
    days: input.days,
    customersPerDay: input.customersPerDay,
    seed,
  };

  await getStoreOrThrow(input.gameId, input.storeId);
  const game = await prisma.game.findUnique({ where: { id: input.gameId } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

  const completedKey = `${input.idempotencyKey}:completed`;
  const completedExisting = await prisma.operation.findUnique({ where: { idempotencyKey: completedKey } });
  if (completedExisting) {
    const summary = assertCompletedSimulationRecord(completedExisting, input, params);
    return { ...summary, idempotent: true };
  }

  const started = await ensureStartedRecord(input, game.currentDay, params);
  const startedParams = parseParams(started.record.metadata, "SIMULATION_RUN_STARTED");
  if (!startedParams || !sameParams(startedParams, params)) {
    throw new AppError(409, "SIMULATION_PARAMS_CONFLICT", "Запуск симуляции с этим Idempotency-Key уже существует с другими параметрами");
  }

  const startDay = typeof (started.record.metadata as any)?.startDay === "number" ? (started.record.metadata as any).startDay : game.currentDay;
  const canSkipResumeChecks = started.fresh;
  const { customers, products } = await loadPlanData(input.gameId, input.storeId);
  const rng = createRng(seed ?? undefined);

  let totalVisits = 0;
  let servedVisits = 0;
  let partiallyServedVisits = 0;
  let unmetVisits = 0;
  let salesOperations = 0;
  let unmetDemandOperations = 0;
  let totalRevenue = 0n;
  let totalUnmetDemandQty = 0;

  // Rebuild deterministic plan in the same order for both fresh run and resume.
  for (let dayOffset = 0; dayOffset < input.days; dayOffset++) {
    const plannedDay = startDay + dayOffset;
    for (let i = 0; i < input.customersPerDay; i++) {
      const customer = rng.pick(customers);
      const picked = rng.pickWeighted(products, (p) => p.demandCoefficient);
      const product = picked.product;
      const requestedQty = rng.int(1, 3);
      const stepKey = `${input.idempotencyKey}:d:${dayOffset}:c:${i}`;
      const visitId = stableId("sv", input.idempotencyKey, dayOffset, i);

      const existingStepOp = canSkipResumeChecks ? null : await prisma.operation.findUnique({ where: { idempotencyKey: stepKey } });
      if (existingStepOp) {
        // Already applied (sale or unmet demand) - include in summary.
        totalVisits += 1;
        const meta = (existingStepOp.metadata ?? {}) as any;
        const servedQty = Number(meta.soldQty ?? meta.servedQty ?? 0);
        const unmetQty = Number(meta.unmetQty ?? 0);
        if (existingStepOp.type === OperationType.SALE) {
          salesOperations += 1;
          totalRevenue += existingStepOp.amount;
          if (unmetQty > 0) { partiallyServedVisits += 1; unmetDemandOperations += 1; totalUnmetDemandQty += unmetQty; }
          else { servedVisits += 1; }
        } else if (existingStepOp.type === OperationType.UNMET_DEMAND) {
          unmetDemandOperations += 1;
          unmetVisits += 1;
          totalUnmetDemandQty += unmetQty || requestedQty;
        } else {
          // Unexpected, but don't double-count as sale.
          servedVisits += servedQty > 0 ? 1 : 0;
        }
        continue;
      }

      // Ensure visit exists (resume after crash between visit create and sale).
      let visit = canSkipResumeChecks ? null : await prisma.customerVisit.findUnique({ where: { id: visitId } });
      if (!visit) {
        try {
          visit = await prisma.customerVisit.create({
            data: {
              id: visitId,
              storeId: input.storeId,
              customerId: customer.id,
              productId: product.id,
              requestedQty,
              status: VisitStatus.WAITING,
              note: `Симуляция: ${customer.name} хочет ${product.name} x${requestedQty}`,
            },
          });
        } catch (err) {
          // In case of race/retry, reuse existing visit.
          visit = await prisma.customerVisit.findUnique({ where: { id: visitId } });
          if (!visit) throw err;
        }
      }

      const result = await withP2034Retry(() => createSale({
        gameId: input.gameId,
        storeId: input.storeId,
        productId: product.id,
        quantity: requestedQty,
        customerVisitId: visit.id,
        allowPartial: true,
        idempotencyKey: stepKey,
      }));

      totalVisits += 1;
      if (result.sale) {
        salesOperations += 1;
        totalRevenue += BigInt((result.sale as any).totalAmount ?? 0n);
        const unmetQty = (result as any).unmetDemand?.unmetQty ?? 0;
        const servedQty = (result as any).unmetDemand?.servedQty ?? (result.sale.items[0]?.quantity ?? 0);
        if (unmetQty > 0) {
          partiallyServedVisits += 1;
          unmetDemandOperations += 1;
          totalUnmetDemandQty += unmetQty;
        } else {
          servedVisits += 1;
          void servedQty;
        }
      } else {
        unmetVisits += 1;
        unmetDemandOperations += 1;
        totalUnmetDemandQty += (result as any).unmetDemand?.unmetQty ?? requestedQty;
      }
    }

    const dayKey = `${input.idempotencyKey}:advance:${dayOffset}`;
    await withP2034Retry(() => advanceDay(input.gameId, dayKey));
  }

  const finalGame = await prisma.game.findUniqueOrThrow({ where: { id: input.gameId } });
  const summary: SimulationSummary = {
    runKey: input.idempotencyKey,
    gameId: input.gameId,
    storeId: input.storeId,
    startDay,
    endDay: finalGame.currentDay,
    daysSimulated: input.days,
    customersPerDay: input.customersPerDay,
    seed,
    totalVisits,
    servedVisits,
    partiallyServedVisits,
    unmetVisits,
    salesOperations,
    unmetDemandOperations,
    totalRevenue: totalRevenue.toString(),
    totalUnmetDemandQty,
    finalBalance: finalGame.balance.toString(),
    idempotent: false,
  };

  try {
    await prisma.operation.create({
      data: {
        gameId: input.gameId,
        storeId: input.storeId,
        type: OperationType.SYSTEM,
        amount: 0n,
        balanceBefore: finalGame.balance,
        balanceAfter: finalGame.balance,
        gameDay: finalGame.currentDay,
        description: `Симуляция завершена: ${input.days} дн., ${totalVisits} визитов`,
        idempotencyKey: completedKey,
        metadata: {
          kind: "SIMULATION_RUN_COMPLETED",
          status: "COMPLETED",
          runKey: input.idempotencyKey,
          gameId: input.gameId,
          storeId: input.storeId,
          startDay,
          endDay: finalGame.currentDay,
          params: { days: params.days, customersPerDay: params.customersPerDay, seed: params.seed },
          summary: summary as unknown as Prisma.InputJsonValue,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    if (isIdempotencyConflict(err)) {
      const raced = await prisma.operation.findUnique({ where: { idempotencyKey: completedKey } });
      if (raced) {
        const racedSummary = assertCompletedSimulationRecord(raced, input, params);
        return { ...racedSummary, idempotent: true };
      }
    }
    throw err;
  }

  return summary;
}
