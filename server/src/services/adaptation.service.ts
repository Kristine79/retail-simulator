import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { computeAdaptationAnalysis, ADAPTATION_WINDOW_DAYS, ADAPTATION_MIN_COEFF, ADAPTATION_MAX_COEFF, round2, clampCoeff } from "./adaptationFormula.js";

const MIN_COEFF = ADAPTATION_MIN_COEFF;
const MAX_COEFF = ADAPTATION_MAX_COEFF;
const WINDOW_DAYS = ADAPTATION_WINDOW_DAYS;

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
  const game = await prisma.game.findUnique({ where: { id: gameId }, select: { currentDay: true } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

  const completedDays = game.currentDay; // days 0..currentDay-1 are completed
  const windowToDay = game.currentDay - 1;
  const windowFromDay = game.currentDay - WINDOW_DAYS;

  const [params, products, salesCount, windowSaleItems] = await Promise.all([
    prisma.adaptationParameter.findMany({ where: { storeId }, include: { product: true }, orderBy: { product: { name: "asc" } } }),
    prisma.inventory.findMany({ where: { storeId, product: { isActive: true } }, include: { product: true }, orderBy: { product: { name: "asc" } } }),
    prisma.sale.count({ where: { storeId } }),
    completedDays >= WINDOW_DAYS
      ? prisma.saleItem.findMany({
          where: {
            sale: {
              storeId,
              operation: { gameDay: { gte: windowFromDay, lte: windowToDay } },
            },
          },
          select: { productId: true, quantity: true },
        })
      : Promise.resolve([] as { productId: string; quantity: number }[]),
  ]);

  const byProduct = new Map(params.map((p) => [p.productId, p]));
  const soldByProduct = new Map<string, number>();
  for (const item of windowSaleItems) {
    soldByProduct.set(item.productId, (soldByProduct.get(item.productId) ?? 0) + item.quantity);
  }
  const totalSoldInWindow = [...soldByProduct.values()].reduce((a, b) => a + b, 0);

  const coefficients = products.map((inv) => {
    const p = byProduct.get(inv.productId);
    return {
      productId: inv.productId,
      productName: inv.product.name,
      demandCoefficient: p?.demandCoefficient ?? 1.0,
      baseCoefficient: p?.baseCoefficient ?? 1.0,
      observationsCount: p?.observationsCount ?? 0,
      updatedAt: p?.updatedAt ?? null,
      // Read-only sales fact for the current adaptation window (no mutation of coefficients).
      soldQtyLastWindow: soldByProduct.get(inv.productId) ?? 0,
    };
  });

  const logs = await prisma.adaptationLog.findMany({
    where: { storeId },
    include: { product: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return {
    storeId,
    gameId: store.gameId,
    coefficients,
    logs,
    status: {
      hasSales: salesCount > 0,
      totalSalesCount: salesCount,
      completedDays,
      completedDaysRequired: WINDOW_DAYS,
      window: { fromDay: windowFromDay, toDay: windowToDay },
      windowHasSales: totalSoldInWindow > 0,
      totalSoldInWindow,
    },
  };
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

  const existing = await prisma.adaptationParameter.findMany({ where: { storeId: input.storeId } });
  const byProduct = new Map(existing.map((p) => [p.productId, p]));

  // Aggregate sold qty per product in last 3 completed days (only when window is valid).
  const soldByProduct: Record<string, number> = {};
  if (completedDays >= WINDOW_DAYS) {
    const saleItems = await prisma.saleItem.findMany({
      where: {
        sale: {
          storeId: input.storeId,
          operation: { gameDay: { gte: windowFromDay, lte: windowToDay } },
        },
      },
      select: { productId: true, quantity: true },
    });
    for (const item of saleItems) {
      soldByProduct[item.productId] = (soldByProduct[item.productId] ?? 0) + item.quantity;
    }
  }

  const analysis = computeAdaptationAnalysis({
    products: inventory.map((inv) => ({ productId: inv.productId, productName: inv.product.name })),
    soldByProduct,
    previousCoefficients: Object.fromEntries(inventory.map((inv) => [inv.productId, byProduct.get(inv.productId)?.demandCoefficient])),
    completedDays,
    windowDays: WINDOW_DAYS,
  });

  if (!analysis.applied) {
    return analysis;
  }

  // Apply computed coefficients to DB (same rules/side effects as before).
  const items: any[] = [];
  for (const item of analysis.items) {
    const param = await prisma.adaptationParameter.upsert({
      where: { storeId_productId: { storeId: input.storeId, productId: item.productId } },
      create: {
        gameId: input.gameId,
        storeId: input.storeId,
        productId: item.productId,
        demandCoefficient: item.demandCoefficient,
        baseCoefficient: 1.0,
        observationsCount: WINDOW_DAYS,
      },
      update: {
        demandCoefficient: item.demandCoefficient,
        baseCoefficient: 1.0,
        observationsCount: WINDOW_DAYS,
      },
    });

    if (item.changed) {
      await prisma.adaptationLog.create({
        data: {
          gameId: input.gameId,
          storeId: input.storeId,
          productId: item.productId,
          previousCoefficient: item.previousCoefficient,
          newCoefficient: item.demandCoefficient,
          reason: item.reason,
          metadata: {
            kind: "DEMAND_ANALYSIS",
            windowFromDay,
            windowToDay,
            soldQty: item.soldQtyLastWindow,
            avgSoldQty: item.avgSoldQty,
            ratio: item.ratio,
          },
        },
      });
    }

    items.push({
      ...item,
      demandCoefficient: param.demandCoefficient,
    });
  }

  return {
    ...analysis,
    items,
  };
}
