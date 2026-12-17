import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

const MIN_COEFF = 0.8;
const MAX_COEFF = 1.2;
const WINDOW_DAYS = 3;

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

export interface DemandCoefficientView {
  productId: string;
  productName: string;
  demandCoefficient: number;
  previousCoefficient?: number;
  soldQtyLastWindow: number;
  avgSoldQty: number;
  ratio: number | null;
  reason: string;
  changed: boolean;
}

export async function getDemandCoefficients(storeId: string, gameId: string) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");

  const [params, products] = await Promise.all([
    prisma.adaptationParameter.findMany({ where: { storeId }, include: { product: true }, orderBy: { product: { name: "asc" } } }),
    prisma.inventory.findMany({ where: { storeId, product: { isActive: true } }, include: { product: true }, orderBy: { product: { name: "asc" } } }),
  ]);

  const byProduct = new Map(params.map((p) => [p.productId, p]));
  const coefficients = products.map((inv) => {
    const p = byProduct.get(inv.productId);
    return {
      productId: inv.productId,
      productName: inv.product.name,
      demandCoefficient: p?.demandCoefficient ?? 1.0,
      baseCoefficient: p?.baseCoefficient ?? 1.0,
      observationsCount: p?.observationsCount ?? 0,
      updatedAt: p?.updatedAt ?? null,
    };
  });

  const logs = await prisma.adaptationLog.findMany({
    where: { storeId },
    include: { product: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return { storeId, gameId: store.gameId, coefficients, logs };
}

export async function resetDemandCoefficients(input: { gameId: string; storeId: string }) {
  const store = await prisma.store.findFirst({ where: { id: input.storeId, gameId: input.gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");

  const existing = await prisma.adaptationParameter.findMany({ where: { storeId: input.storeId } });
  const now = new Date();
  let resetCount = 0;

  for (const param of existing) {
    if (param.demandCoefficient !== 1.0 || param.observationsCount !== 0) {
      await prisma.adaptationParameter.update({
        where: { id: param.id },
        data: { demandCoefficient: 1.0, baseCoefficient: 1.0, observationsCount: 0 },
      });
      await prisma.adaptationLog.create({
        data: {
          gameId: input.gameId,
          storeId: input.storeId,
          productId: param.productId,
          previousCoefficient: param.demandCoefficient,
          newCoefficient: 1.0,
          reason: "Сброс коэффициентов к 1.0",
          metadata: { kind: "RESET", resetAt: now.toISOString() },
        },
      });
      resetCount++;
    }
  }

  return { ok: true, resetCount };
}

export async function analyzeDemand(input: { gameId: string; storeId: string }) {
  const store = await prisma.store.findFirst({ where: { id: input.storeId, gameId: input.gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  const game = await prisma.game.findUnique({ where: { id: input.gameId } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

  const completedDays = game.currentDay; // days 0..currentDay-1 are completed
  const windowToDay = game.currentDay - 1;
  const windowFromDay = game.currentDay - WINDOW_DAYS;

  const inventory = await prisma.inventory.findMany({
    where: { storeId: input.storeId, product: { isActive: true } },
    include: { product: true },
    orderBy: { product: { name: "asc" } },
  });
  if (inventory.length === 0) throw new AppError(400, "NO_PRODUCTS", "В магазине нет активных товаров для анализа");

  if (completedDays < WINDOW_DAYS) {
    const existing = await prisma.adaptationParameter.findMany({ where: { storeId: input.storeId } });
    const byProduct = new Map(existing.map((p) => [p.productId, p]));
    return {
      applied: false,
      reason: `Недостаточно данных: завершено дней ${completedDays} из ${WINDOW_DAYS}. Анализ доступен после ${WINDOW_DAYS} завершённых игровых дней.`,
      window: { fromDay: windowFromDay, toDay: windowToDay, completedDaysRequired: WINDOW_DAYS, completedDays },
      items: inventory.map((inv) => {
        const prev = byProduct.get(inv.productId)?.demandCoefficient ?? 1.0;
        return {
          productId: inv.productId,
          productName: inv.product.name,
          demandCoefficient: prev,
          previousCoefficient: prev,
          soldQtyLastWindow: 0,
          avgSoldQty: 0,
          ratio: null,
          reason: "Недостаточно данных (мало завершённых дней)",
          changed: false,
        };
      }),
    };
  }

  // Aggregate sold qty per product in last 3 completed days.
  const saleItems = await prisma.saleItem.findMany({
    where: {
      sale: {
        storeId: input.storeId,
        operation: { gameDay: { gte: windowFromDay, lte: windowToDay } },
      },
    },
    select: { productId: true, quantity: true },
  });

  const soldByProduct = new Map<string, number>();
  for (const item of saleItems) {
    soldByProduct.set(item.productId, (soldByProduct.get(item.productId) ?? 0) + item.quantity);
  }

  const totalSold = [...soldByProduct.values()].reduce((a, b) => a + b, 0);
  if (totalSold === 0) {
    // keep coefficients unchanged, explain
    const existing = await prisma.adaptationParameter.findMany({ where: { storeId: input.storeId } });
    const byProduct = new Map(existing.map((p) => [p.productId, p]));
    return {
      applied: false,
      reason: `Недостаточно данных: за последние ${WINDOW_DAYS} завершённых дня (дни ${windowFromDay}-${windowToDay}) нет продаж.`,
      window: { fromDay: windowFromDay, toDay: windowToDay, completedDaysRequired: WINDOW_DAYS, completedDays },
      items: inventory.map((inv) => {
        const prev = byProduct.get(inv.productId)?.demandCoefficient ?? 1.0;
        return {
          productId: inv.productId,
          productName: inv.product.name,
          demandCoefficient: prev,
          previousCoefficient: prev,
          soldQtyLastWindow: 0,
          avgSoldQty: 0,
          ratio: null,
          reason: "Нет продаж за окно анализа",
          changed: false,
        };
      }),
    };
  }

  const avgSoldQty = totalSold / inventory.length;
  const items: DemandCoefficientView[] = [];

  for (const inv of inventory) {
    const soldQty = soldByProduct.get(inv.productId) ?? 0;
    const ratio = avgSoldQty > 0 ? soldQty / avgSoldQty : null;

    let newCoefficient = 1.0;
    let reason = "Спрос на обычном уровне";
    if (ratio !== null) {
      if (ratio >= 1.2) {
        newCoefficient = 1.1;
        reason = "Спрос выше обычного (продаж больше среднего)";
      } else if (ratio <= 0.8) {
        newCoefficient = 0.9;
        reason = "Спрос ниже обычного (продаж меньше среднего)";
      } else {
        newCoefficient = 1.0;
        reason = "Спрос около среднего";
      }
      if (soldQty === 0) reason = "Продаж не было за окно анализа";
    }
    newCoefficient = round2(clamp(newCoefficient, MIN_COEFF, MAX_COEFF));

    const existing = await prisma.adaptationParameter.findUnique({
      where: { storeId_productId: { storeId: input.storeId, productId: inv.productId } },
    });
    const previousCoefficient = existing?.demandCoefficient ?? 1.0;
    const changed = Math.abs(previousCoefficient - newCoefficient) > 0.001;

    const param = await prisma.adaptationParameter.upsert({
      where: { storeId_productId: { storeId: input.storeId, productId: inv.productId } },
      create: {
        gameId: input.gameId,
        storeId: input.storeId,
        productId: inv.productId,
        demandCoefficient: newCoefficient,
        baseCoefficient: 1.0,
        observationsCount: WINDOW_DAYS,
      },
      update: {
        demandCoefficient: newCoefficient,
        baseCoefficient: 1.0,
        observationsCount: WINDOW_DAYS,
      },
    });

    if (changed) {
      await prisma.adaptationLog.create({
        data: {
          gameId: input.gameId,
          storeId: input.storeId,
          productId: inv.productId,
          previousCoefficient,
          newCoefficient,
          reason,
          metadata: {
            kind: "DEMAND_ANALYSIS",
            windowFromDay,
            windowToDay,
            soldQty,
            avgSoldQty: round2(avgSoldQty),
            ratio: ratio === null ? null : round2(ratio),
          },
        },
      });
    }

    items.push({
      productId: inv.productId,
      productName: inv.product.name,
      demandCoefficient: param.demandCoefficient,
      previousCoefficient,
      soldQtyLastWindow: soldQty,
      avgSoldQty: round2(avgSoldQty),
      ratio: ratio === null ? null : round2(ratio),
      reason,
      changed,
    });
  }

  return {
    applied: true,
    reason: `Анализ выполнен за последние ${WINDOW_DAYS} завершённых дня (дни ${windowFromDay}-${windowToDay}).`,
    window: { fromDay: windowFromDay, toDay: windowToDay, completedDaysRequired: WINDOW_DAYS, completedDays },
    items,
  };
}
