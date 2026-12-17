import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient, OperationType, GameStage, StoreType } from "@prisma/client";
import { advanceDay, resetGame } from "../src/services/game.service.js";
import { createPurchase } from "../src/services/purchase.service.js";
import { createSale } from "../src/services/sale.service.js";
import { createExpense } from "../src/services/expense.service.js";
import { createWithdrawal } from "../src/services/withdrawal.service.js";
import { listOperations } from "../src/services/operations.service.js";

const prisma = new PrismaClient();
const RUN_PREFIX = `test-day-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;

let gameId = "";
let storeId = "";
let productId = "";

async function cleanup() {
  if (gameId) {
    const id = gameId;
    const stores = await prisma.store.findMany({ where: { gameId: id }, select: { id: true } });
    const storeIds = stores.map((s) => s.id);
    await prisma.automationLog.deleteMany({ where: { rule: { store: { gameId: id } } } });
    await prisma.automationRule.deleteMany({ where: { store: { gameId: id } } });
    await prisma.adaptationLog.deleteMany({ where: { gameId: id } });
    await prisma.adaptationParameter.deleteMany({ where: { gameId: id } });
    if (storeIds.length) await prisma.customerVisit.deleteMany({ where: { storeId: { in: storeIds } } });
    await prisma.saleItem.deleteMany({ where: { sale: { store: { gameId: id } } } });
    await prisma.purchaseItem.deleteMany({ where: { purchase: { store: { gameId: id } } } });
    await prisma.ownerWithdrawal.deleteMany({ where: { gameId: id } });
    await prisma.expense.deleteMany({ where: { operation: { gameId: id } } });
    await prisma.sale.deleteMany({ where: { store: { gameId: id } } });
    await prisma.purchase.deleteMany({ where: { store: { gameId: id } } });
    await prisma.operation.deleteMany({ where: { gameId: id } });
    if (storeIds.length) await prisma.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
    await prisma.gameEvent.deleteMany({ where: { gameId: id } });
    await prisma.customer.deleteMany({ where: { gameId: id } });
    await prisma.store.deleteMany({ where: { gameId: id } });
    await prisma.game.deleteMany({ where: { id } });
  }
  if (productId) {
    await prisma.product.deleteMany({ where: { id: productId } });
  }
  gameId = "";
  storeId = "";
  productId = "";
}

beforeEach(async () => {
  const game = await prisma.game.create({
    data: { name: `TEST_GAME_DAY_${RUN_PREFIX}`, currentStage: GameStage.KIOSK, currentDay: 0, balance: 100000n, initialBalance: 100000n },
  });
  gameId = game.id;
  try {
    const store = await prisma.store.create({
      data: { gameId, name: "Day Store", type: StoreType.KIOSK, stage: GameStage.KIOSK },
    });
    storeId = store.id;
    await prisma.operation.create({
      data: {
        gameId,
        storeId,
        type: OperationType.OPENING_BALANCE,
        amount: 100000n,
        balanceBefore: 0n,
        balanceAfter: 100000n,
        gameDay: 0,
        description: "test opening",
      },
    });
    const product = await prisma.product.create({
      data: { name: `TEST_DAY_PRODUCT_${RUN_PREFIX}`, category: "TEST", purchasePrice: 1000n, sellingPrice: 1500n },
    });
    productId = product.id;
    await prisma.inventory.create({ data: { storeId, productId, quantity: 10, averageCost: 1000n } });
  } catch (err) {
    await cleanup();
    throw err;
  }
});

afterEach(async () => {
  await cleanup();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("P1.1a game days", () => {
  it("advances day and is idempotent for same key", async () => {
    const key = `${RUN_PREFIX}-advance-1`;
    const r1 = await advanceDay(gameId, key);
    expect(r1.day).toBe(1);
    expect(r1.idempotent).toBe(false);

    const r2 = await advanceDay(gameId, key);
    expect(r2.day).toBe(1);
    expect(r2.idempotent).toBe(true);

    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.currentDay).toBe(1);
  });

  it("assigns current gameDay to new operations", async () => {
    await advanceDay(gameId, `${RUN_PREFIX}-advance-day1`);
    const purchase = await createPurchase({ gameId, storeId, items: [{ productId, quantity: 2, unitCost: "1000" }] });
    expect((purchase.operation as any).gameDay).toBe(1);

    const sale = await createSale({ gameId, storeId, productId, quantity: 1, allowPartial: false });
    expect((sale.operation as any).gameDay).toBe(1);

    const expense = await createExpense({ gameId, storeId, category: "RENT", amount: "100", description: "rent" });
    expect((expense.operation as any).gameDay).toBe(1);

    const withdrawal = await createWithdrawal({ gameId, storeId, amount: "100", description: "wd" });
    expect((withdrawal.operation as any).gameDay).toBe(1);
  });

  it("lists operations by gameDay filter and keeps null-gameDay readable", async () => {
    await advanceDay(gameId, `${RUN_PREFIX}-advance-list`);
    await prisma.operation.create({
      data: {
        gameId,
        storeId,
        type: OperationType.SYSTEM,
        amount: 0n,
        balanceBefore: 0n,
        balanceAfter: 0n,
        gameDay: null,
        description: "legacy op",
      },
    });

    const day1 = await listOperations(gameId, { gameDay: 1, limit: 100 });
    expect(day1.items.length).toBeGreaterThan(0);
    expect(day1.items.every((op) => op.gameDay === 1)).toBe(true);

    const all = await listOperations(gameId, { limit: 100 });
    expect(all.items.some((op) => op.gameDay === null)).toBe(true);
  });

  it("resets currentDay to 0 on reset", async () => {
    await advanceDay(gameId, `${RUN_PREFIX}-advance-reset-1`);
    await advanceDay(gameId, `${RUN_PREFIX}-advance-reset-2`);
    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(before.currentDay).toBe(2);

    const game = await resetGame(gameId, `TEST_GAME_DAY_${RUN_PREFIX}`);
    expect(game.currentDay).toBe(0);

    const ops = await prisma.operation.findMany({ where: { gameId } });
    expect(ops.length).toBeGreaterThan(0);
    expect(ops.every((op) => op.gameDay === 0)).toBe(true);
  });
});
