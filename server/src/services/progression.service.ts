import { ExpenseCategory, GameStage, OperationType, Prisma, StoreType } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { isIdempotencyConflict } from "../utils/prisma-errors.js";
import { INTERACTIVE_TX_OPTIONS } from "../utils/db-tx.js";

const KIOSK_TO_STORE = {
  minDay: 5,
  minBalanceKopecks: 7_000_000n, // 70 000 ₽
  minRevenueKopecks: 1_500_000n, // 15 000 ₽
  minSalesCount: 30,
};

const STORE_TO_CHAIN = {
  minDay: 10,
  minBalanceKopecks: 12_000_000n, // 120 000 ₽
  minRevenueKopecks: 5_000_000n, // 50 000 ₽
};

const BRANCH_OPEN_COST = 3_000_000n; // 30 000 ₽
const MAX_STORES_TOTAL = 3;

const STORE_EXTRA_PRODUCTS = [
  { name: "Йогурт питьевой", category: "Молочка", description: "Питьевой йогурт", purchasePrice: 4500n, sellingPrice: 7500n },
  { name: "Печенье", category: "Сладости", description: "Песочное печенье", purchasePrice: 3000n, sellingPrice: 5500n },
  { name: "Сок 1л", category: "Напитки", description: "Фруктовый сок", purchasePrice: 6500n, sellingPrice: 11000n },
];

function stageLabel(stage: GameStage) {
  switch (stage) {
    case "KIOSK": return "Киоск";
    case "STORE": return "Магазин";
    case "CHAIN": return "Торговая сеть";
  }
}

async function getMetrics(gameId: string) {
  const game = await prisma.game.findUnique({ where: { id: gameId }, include: { stores: { orderBy: { createdAt: "asc" } } } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

  const [salesAgg, saleOpsCount] = await Promise.all([
    prisma.sale.aggregate({
      where: { store: { gameId } },
      _sum: { totalAmount: true },
      _count: true,
    }),
    prisma.operation.count({
      where: { gameId, type: OperationType.SALE },
    }),
  ]);

  return {
    game,
    revenue: salesAgg._sum.totalAmount ?? 0n,
    salesCount: saleOpsCount, // completed SALE operations
    saleRecordsCount: salesAgg._count,
  };
}

export async function getProgressionStatus(gameId: string) {
  const { game, revenue, salesCount } = await getMetrics(gameId);
  const balance = game.balance;
  const day = game.currentDay;
  const storesCount = game.stores.length;
  const canOpenBranch = game.currentStage === GameStage.CHAIN && storesCount < MAX_STORES_TOTAL && balance >= BRANCH_OPEN_COST;

  const base = {
    gameId,
    currentStage: game.currentStage,
    currentStageLabel: stageLabel(game.currentStage),
    metrics: { day, balance: balance.toString(), revenue: revenue.toString(), salesCount },
    storesCount,
    maxStores: MAX_STORES_TOTAL,
    branchOpenCost: BRANCH_OPEN_COST.toString(),
    canOpenBranch,
  };

  if (game.currentStage === "KIOSK") {
    const conditions = [
      { key: "days", label: `Игровых дней: ${day} / ${KIOSK_TO_STORE.minDay}`, met: day >= KIOSK_TO_STORE.minDay, current: String(day), target: String(KIOSK_TO_STORE.minDay) },
      { key: "balance", label: `Баланс: ${(Number(balance) / 100).toFixed(2)} ₽ / ${(Number(KIOSK_TO_STORE.minBalanceKopecks) / 100).toFixed(2)} ₽`, met: balance >= KIOSK_TO_STORE.minBalanceKopecks, current: balance.toString(), target: KIOSK_TO_STORE.minBalanceKopecks.toString() },
      { key: "sales", label: `Выручка ${(Number(revenue) / 100).toFixed(2)} ₽ / ${(Number(KIOSK_TO_STORE.minRevenueKopecks) / 100).toFixed(2)} ₽ ИЛИ продаж ${salesCount} / ${KIOSK_TO_STORE.minSalesCount}`, met: revenue >= KIOSK_TO_STORE.minRevenueKopecks || salesCount >= KIOSK_TO_STORE.minSalesCount, current: revenue.toString(), target: KIOSK_TO_STORE.minRevenueKopecks.toString(), salesCount, minSalesCount: KIOSK_TO_STORE.minSalesCount },
    ];
    return {
      ...base,
      nextStage: "STORE" as const,
      nextStageLabel: stageLabel("STORE"),
      canUpgrade: conditions.every(c => c.met),
      conditions,
      unlocked: [
        "Одна торговая точка (ларёк)",
        "Базовый ассортимент",
        "Ручные закупки, симуляция, автозаказ, адаптация спроса",
      ],
      nextUnlocks: [
        "Расширенный ассортимент товаров",
        "Увеличенная вместимость магазина",
        "Подготовка к открытию сети",
      ],
    };
  }

  if (game.currentStage === "STORE") {
    const conditions = [
      { key: "days", label: `Игровых дней: ${day} / ${STORE_TO_CHAIN.minDay}`, met: day >= STORE_TO_CHAIN.minDay, current: String(day), target: String(STORE_TO_CHAIN.minDay) },
      { key: "balance", label: `Баланс: ${(Number(balance) / 100).toFixed(2)} ₽ / ${(Number(STORE_TO_CHAIN.minBalanceKopecks) / 100).toFixed(2)} ₽`, met: balance >= STORE_TO_CHAIN.minBalanceKopecks, current: balance.toString(), target: STORE_TO_CHAIN.minBalanceKopecks.toString() },
      { key: "revenue", label: `Выручка: ${(Number(revenue) / 100).toFixed(2)} ₽ / ${(Number(STORE_TO_CHAIN.minRevenueKopecks) / 100).toFixed(2)} ₽`, met: revenue >= STORE_TO_CHAIN.minRevenueKopecks, current: revenue.toString(), target: STORE_TO_CHAIN.minRevenueKopecks.toString() },
    ];
    return {
      ...base,
      nextStage: "CHAIN" as const,
      nextStageLabel: stageLabel("CHAIN"),
      canUpgrade: conditions.every(c => c.met),
      conditions,
      unlocked: [
        "Расширенный ассортимент товаров",
        "Увеличенная вместимость магазина",
        "Все возможности ларька",
      ],
      nextUnlocks: [
        "Открытие дополнительных торговых точек",
        "Управление сетью магазинов (переключение точек)",
      ],
    };
  }

  return {
    ...base,
    nextStage: null,
    nextStageLabel: null,
    canUpgrade: false,
    conditions: [],
    unlocked: [
      "Торговая сеть",
      "Открытие дополнительных точек (до 3 всего)",
      "Расширенный ассортимент и управление",
    ],
    nextUnlocks: [],
  };
}

async function ensureStoreExtraProducts(storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден");

  for (const p of STORE_EXTRA_PRODUCTS) {
    let product = await prisma.product.findFirst({ where: { name: p.name } });
    if (!product) {
      product = await prisma.product.create({ data: { name: p.name, category: p.category, description: p.description, purchasePrice: p.purchasePrice, sellingPrice: p.sellingPrice, isActive: true } });
    } else {
      product = await prisma.product.update({ where: { id: product.id }, data: { category: p.category, description: p.description, purchasePrice: p.purchasePrice, sellingPrice: p.sellingPrice, isActive: true } });
    }

    const existingInv = await prisma.inventory.findUnique({ where: { storeId_productId: { storeId, productId: product.id } } });
    if (!existingInv) {
      await prisma.inventory.create({
        data: {
          storeId,
          productId: product.id,
          quantity: 0, // no free stock
          averageCost: 0n,
        },
      });
    }
  }
}

export async function upgradeStage(gameId: string) {
  if (!gameId || typeof gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");

  return prisma.$transaction(async (tx) => {
    const game = await tx.game.findUnique({ where: { id: gameId }, include: { stores: { orderBy: { createdAt: "asc" } } } });
    if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");
    const primaryStore = game.stores[0];
    if (!primaryStore) throw new AppError(400, "STORE_NOT_FOUND", "У игры нет магазина");

    const status = await getProgressionStatus(gameId); // reads committed state; ok for button click
    if (!status.canUpgrade || !status.nextStage) {
      throw new AppError(400, "UPGRADE_CONDITIONS_NOT_MET", "Условия перехода не выполнены");
    }

    const from = game.currentStage;
    const to = status.nextStage as GameStage;

    // Re-check inside tx for safety
    const fresh = await tx.game.findUnique({ where: { id: gameId } });
    if (!fresh || fresh.currentStage !== from) {
      throw new AppError(409, "STAGE_CHANGED", "Стадия игры уже изменилась, обновите экран");
    }

    const updatedGame = await tx.game.update({
      where: { id: gameId },
      data: { currentStage: to },
      include: { stores: { orderBy: { createdAt: "asc" } } },
    });

    if (to === "STORE") {
      await tx.store.update({
        where: { id: primaryStore.id },
        data: { stage: GameStage.STORE, type: StoreType.SHOP, capacity: 250, name: primaryStore.name === "Ларёк у метро" ? "Магазин у метро" : primaryStore.name },
      });
    } else if (to === "CHAIN") {
      await tx.store.update({
        where: { id: primaryStore.id },
        data: { stage: GameStage.CHAIN },
      });
    }

    await tx.operation.create({
      data: {
        gameId,
        storeId: primaryStore.id,
        type: OperationType.SYSTEM,
        amount: 0n,
        balanceBefore: updatedGame.balance,
        balanceAfter: updatedGame.balance,
        gameDay: updatedGame.currentDay,
        description: `Переход уровня: ${stageLabel(from)} → ${stageLabel(to)}`,
        metadata: { kind: "STAGE_UPGRADE", from, to },
      },
    });

    await tx.gameEvent.create({
      data: {
        gameId,
        storeId: primaryStore.id,
        type: "STAGE_UPGRADED",
        description: `Уровень повышен: ${stageLabel(from)} → ${stageLabel(to)}`,
        metadata: { from, to },
      },
    });

    return { from, to, gameId };
  }, { ...INTERACTIVE_TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).then(async (result) => {
    // Post-tx: add extra products for STORE (idempotent, no money). Uses prisma client.
    if (result.to === "STORE") {
      const game = await prisma.game.findUnique({ where: { id: result.gameId }, include: { stores: { orderBy: { createdAt: "asc" } } } });
      const primaryStore = game?.stores[0];
      if (primaryStore) await ensureStoreExtraProducts(primaryStore.id);
    }
    const status = await getProgressionStatus(result.gameId);
    return { ...result, status };
  });
}

async function getBranchOpenResultByIdempotencyKey(key: string) {
  const existing = await prisma.operation.findUnique({
    where: { idempotencyKey: key },
    include: { expense: true, store: true },
  });
  if (!existing) return null;
  const meta = (existing.metadata ?? {}) as any;
  if (meta?.kind !== "BRANCH_OPEN") return null;
  const branchStoreId = meta.branchStoreId as string | undefined;
  const store = branchStoreId ? await prisma.store.findUnique({ where: { id: branchStoreId } }) : existing.store;
  return { operation: existing, expense: existing.expense, store, idempotent: true as const };
}

export async function openBranch(input: { gameId: string; idempotencyKey: string; name?: string }) {
  const { gameId, idempotencyKey, name } = input;
  if (!gameId || typeof gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!idempotencyKey || typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
    throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key обязателен");
  }

  const existing = await getBranchOpenResultByIdempotencyKey(idempotencyKey);
  if (existing) {
    const status = await getProgressionStatus(gameId);
    return { ...existing, status };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const game = await tx.game.findUnique({
        where: { id: gameId },
        include: { stores: { orderBy: { createdAt: "asc" } } },
      });
      if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");
      if (game.currentStage !== GameStage.CHAIN) {
        throw new AppError(400, "BRANCH_OPEN_NOT_ALLOWED", "Открывать филиалы можно только на уровне Торговая сеть");
      }
      if (game.stores.length >= MAX_STORES_TOTAL) {
        throw new AppError(400, "BRANCH_LIMIT_REACHED", `Достигнут лимит торговых точек (${MAX_STORES_TOTAL})`);
      }
      if (game.balance < BRANCH_OPEN_COST) {
        throw new AppError(400, "INSUFFICIENT_FUNDS", `Недостаточно средств для открытия филиала. Нужно ${(Number(BRANCH_OPEN_COST) / 100).toFixed(2)} ₽`, {
          required: BRANCH_OPEN_COST.toString(),
          available: game.balance.toString(),
          missing: (BRANCH_OPEN_COST - game.balance).toString(),
        });
      }

      const primaryStore = game.stores[0];
      if (!primaryStore) throw new AppError(400, "STORE_NOT_FOUND", "У игры нет основной точки");

      // Use same assortment as primary store (base + unlocked extras), but zero stock.
      const primaryInventory = await tx.inventory.findMany({
        where: { storeId: primaryStore.id },
        select: { productId: true },
      });

      const branchIndex = game.stores.length; // 2nd store => index 1 => "Филиал №1"
      const branchName = name?.trim() || `Филиал №${branchIndex}`;
      const branch = await tx.store.create({
        data: {
          gameId,
          name: branchName,
          type: StoreType.BRANCH,
          stage: GameStage.CHAIN,
          location: "Новая точка",
          capacity: 250,
          isActive: true,
        },
      });

      const balanceBefore = game.balance;
      const balanceAfter = game.balance - BRANCH_OPEN_COST;
      const description = `Открытие филиала: ${branch.name}`;

      const operation = await tx.operation.create({
        data: {
          gameId,
          storeId: branch.id,
          type: OperationType.OPERATING_EXPENSE,
          amount: BRANCH_OPEN_COST,
          balanceBefore,
          balanceAfter,
          gameDay: game.currentDay,
          description,
          idempotencyKey,
          metadata: { kind: "BRANCH_OPEN", branchStoreId: branch.id, branchName: branch.name, cost: BRANCH_OPEN_COST.toString() },
        },
      });

      const expense = await tx.expense.create({
        data: {
          storeId: branch.id,
          operationId: operation.id,
          category: ExpenseCategory.OTHER,
          amount: BRANCH_OPEN_COST,
          description,
        },
      });

      await tx.game.update({ where: { id: gameId }, data: { balance: balanceAfter } });

      if (primaryInventory.length > 0) {
        await tx.inventory.createMany({
          data: primaryInventory.map((i) => ({
            storeId: branch.id,
            productId: i.productId,
            quantity: 0,
            averageCost: 0n,
          })),
          skipDuplicates: true,
        });
      }

      await tx.gameEvent.create({
        data: {
          gameId,
          storeId: branch.id,
          type: "BRANCH_OPENED",
          description: `Открыт филиал: ${branch.name} (стоимость ${(Number(BRANCH_OPEN_COST) / 100).toFixed(2)} ₽)`,
          metadata: { storeId: branch.id, branchName: branch.name, cost: BRANCH_OPEN_COST.toString() },
        },
      });

      return { operation, expense, store: branch, idempotent: false as const };
    }, { ...INTERACTIVE_TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    const status = await getProgressionStatus(gameId);
    return { ...result, status };
  } catch (err) {
    if (isIdempotencyConflict(err)) {
      const existing = await getBranchOpenResultByIdempotencyKey(idempotencyKey);
      if (existing) {
        const status = await getProgressionStatus(gameId);
        return { ...existing, status };
      }
    }
    throw err;
  }
}

