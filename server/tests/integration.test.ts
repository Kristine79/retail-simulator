import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, OperationType } from "@prisma/client";
import { createPurchase } from "../src/services/purchase.service.js";
import { createSale } from "../src/services/sale.service.js";
import { createExpense } from "../src/services/expense.service.js";
import { createWithdrawal } from "../src/services/withdrawal.service.js";
import { getFinanceSummary } from "../src/services/finance.service.js";
import { calcWac } from "../src/utils/money.js";

const prisma = new PrismaClient();

let gameId = "";
let storeId = "";
let productAId = ""; // cheap
let productBId = ""; // for partial/unmet

const OPENING = 100000n; // 1000.00 RUB

async function cleanupTestGame(id: string) {
  if (!id) return;
  await prisma.$transaction([
    prisma.automationLog.deleteMany({ where: { rule: { store: { gameId: id } } } }),
    prisma.automationRule.deleteMany({ where: { store: { gameId: id } } }),
    prisma.adaptationLog.deleteMany({ where: { gameId: id } }),
    prisma.adaptationParameter.deleteMany({ where: { gameId: id } }),
    prisma.customerVisit.deleteMany({ where: { store: { gameId: id } } }),
    prisma.saleItem.deleteMany({ where: { sale: { store: { gameId: id } } } }),
    prisma.purchaseItem.deleteMany({ where: { purchase: { store: { gameId: id } } } }),
    prisma.ownerWithdrawal.deleteMany({ where: { gameId: id } }),
    prisma.expense.deleteMany({ where: { operation: { gameId: id } } }),
    prisma.sale.deleteMany({ where: { store: { gameId: id } } }),
    prisma.purchase.deleteMany({ where: { store: { gameId: id } } }),
    prisma.operation.deleteMany({ where: { gameId: id } }),
    prisma.inventory.deleteMany({ where: { store: { gameId: id } } }),
    prisma.gameEvent.deleteMany({ where: { gameId: id } }),
    prisma.customer.deleteMany({ where: { gameId: id } }),
    prisma.store.deleteMany({ where: { gameId: id } }),
    prisma.game.deleteMany({ where: { id } }),
  ]);
}

beforeAll(async () => {
  const game = await prisma.game.create({
    data: { name: "TEST_INTEGRATION_P03", currentStage: "KIOSK", balance: OPENING, initialBalance: OPENING },
  });
  gameId = game.id;
  const store = await prisma.store.create({
    data: { gameId, name: "Test Store", type: "KIOSK", stage: "KIOSK" },
  });
  storeId = store.id;

  await prisma.operation.create({
    data: { gameId, storeId, type: OperationType.OPENING_BALANCE, amount: OPENING, balanceBefore: 0n, balanceAfter: OPENING, description: "test opening" },
  });

  const pA = await prisma.product.create({ data: { name: "TEST_WATER", category: "TEST", purchasePrice: 1000n, sellingPrice: 1500n } });
  const pB = await prisma.product.create({ data: { name: "TEST_SNACK", category: "TEST", purchasePrice: 500n, sellingPrice: 900n } });
  productAId = pA.id;
  productBId = pB.id;

  await prisma.inventory.create({ data: { storeId, productId: productAId, quantity: 10, averageCost: 1000n } });
  await prisma.inventory.create({ data: { storeId, productId: productBId, quantity: 3, averageCost: 500n } });
});

afterAll(async () => {
  await cleanupTestGame(gameId);
  // also clean products created for test
  await prisma.product.deleteMany({ where: { id: { in: [productAId, productBId].filter(Boolean) } } });
  await prisma.$disconnect();
});

describe("P0.2/P0.3 integration", () => {
  it("purchase recalculates WAC when purchase price changes", async () => {
    // initial: 10 pcs @ 1000. Buy 10 pcs @ 2000 => WAC = (10*1000 + 10*2000)/20 = 1500
    const before = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    expect(before.quantity).toBe(10);
    expect(before.averageCost).toBe(1000n);

    const res = await createPurchase({ gameId, storeId, items: [{ productId: productAId, quantity: 10, unitCost: "2000" }] });

    const after = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    expect(after.quantity).toBe(20);
    expect(after.averageCost).toBe(1500n); // WAC
    expect((res as any).balanceAfter).toBe("80000"); // 100000 - 10*2000

    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.balance).toBe(80000n);
  });

  it("sale calculates COGS using WAC at sale moment", async () => {
    // WAC is 1500 after previous test, sell 4 at price 1500 => revenue 6000, cogs 6000
    const beforeGame = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const res = await createSale({ gameId, storeId, productId: productAId, quantity: 4, allowPartial: false });

    expect(res.sale).toBeTruthy();
    expect(res.sale!.totalAmount).toBe(6000n); // 4*1500
    expect(res.sale!.totalCost).toBe(6000n);   // 4*1500 WAC
    expect((res as any).balanceAfter).toBe((beforeGame.balance + 6000n).toString());

    const inv = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    expect(inv.quantity).toBe(16); // 20-4
    expect(inv.averageCost).toBe(1500n); // WAC unchanged by sale
  });

  it("partial service sells available and records unmet demand", async () => {
    // productB stock is 3, request 5 => sell 3, unmet 2
    const beforeGame = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const res = await createSale({ gameId, storeId, productId: productBId, quantity: 5, allowPartial: true });

    expect(res.sale).toBeTruthy();
    expect(res.sale!.items[0].quantity).toBe(3);
    expect(res.sale!.totalAmount).toBe(2700n); // 3*900
    expect(res.sale!.totalCost).toBe(1500n);   // 3*500
    expect((res as any).unmetDemand).toBeTruthy();
    expect((res as any).unmetDemand!.unmetQty).toBe(2);
    expect((res as any).unmetDemand!.servedQty).toBe(3);

    const inv = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productBId } } });
    expect(inv.quantity).toBe(0);

    const unmetOps = await prisma.operation.findMany({ where: { gameId, type: OperationType.UNMET_DEMAND, metadata: { path: ["productId"], equals: productBId } } });
    expect(unmetOps.length).toBeGreaterThanOrEqual(1);
    const last = unmetOps[unmetOps.length - 1];
    expect((last.metadata as any).unmetQty).toBe(2);

    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.balance).toBe(beforeGame.balance + 2700n);
  });

  it("full unmet demand when stock is zero (no sale, no balance change)", async () => {
    // productB is now 0
    const beforeGame = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const opsBefore = await prisma.operation.count({ where: { gameId } });

    const res = await createSale({ gameId, storeId, productId: productBId, quantity: 2, allowPartial: true });
    expect(res.sale).toBeNull();
    expect(res.operation.type).toBe(OperationType.UNMET_DEMAND);
    expect((res as any).unmetDemand!.unmetQty).toBe(2);
    expect((res as any).unmetDemand!.servedQty).toBe(0);

    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.balance).toBe(beforeGame.balance);

    const inv = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productBId } } });
    expect(inv.quantity).toBe(0);

    const opsAfter = await prisma.operation.count({ where: { gameId } });
    expect(opsAfter).toBe(opsBefore + 1); // only unmet demand op
  });

  it("records operating expense and owner withdrawal separately", async () => {
    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });

    const exp = await createExpense({ gameId, storeId, category: "RENT", amount: "3000", description: "test rent" });
    expect(exp.operation.type).toBe(OperationType.OPERATING_EXPENSE);
    expect(exp.expense!.category).toBe("RENT");

    const wd = await createWithdrawal({ gameId, storeId, amount: "2000", description: "test withdrawal" });
    expect(wd.operation.type).toBe(OperationType.OWNER_WITHDRAWAL);

    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.balance).toBe(before.balance - 5000n);

    const summary = await getFinanceSummary(gameId);
    expect(BigInt(summary.metrics.operatingExpenses)).toBeGreaterThanOrEqual(3000n);
    expect(BigInt(summary.metrics.withdrawalsTotal)).toBeGreaterThanOrEqual(2000n);
  });

  it("rejects insufficient funds and insufficient stock without partial changes", async () => {
    const gameBefore = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const invBefore = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    const opsBefore = await prisma.operation.count({ where: { gameId } });

    await expect(createPurchase({ gameId, storeId, items: [{ productId: productAId, quantity: 999999 }] })).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });

    await expect(createSale({ gameId, storeId, productId: productAId, quantity: 999999, allowPartial: false })).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });

    const gameAfter = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const invAfter = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    const opsAfter = await prisma.operation.count({ where: { gameId } });

    expect(gameAfter.balance).toBe(gameBefore.balance);
    expect(invAfter.quantity).toBe(invBefore.quantity);
    expect(invAfter.averageCost).toBe(invBefore.averageCost);
    expect(opsAfter).toBe(opsBefore);
  });

  it("reconciles balance and inventory from ledger/operations", async () => {
    const summary = await getFinanceSummary(gameId);
    expect(summary.reconciliation.matches).toBe(true);
    expect(summary.reconciliation.actualBalance).toBe(summary.reconciliation.expectedBalance);

    // manual inventory/ledger sanity: inventory value exists and operations are consistent
    const ops = await prisma.operation.findMany({ where: { gameId } });
    let ledger = 0n;
    for (const op of ops) {
      if (op.type === "OPENING_BALANCE" || op.type === "SALE") ledger += op.amount;
      if (op.type === "PURCHASE" || op.type === "OPERATING_EXPENSE" || op.type === "OWNER_WITHDRAWAL" || op.type === "AUTOMATION_PURCHASE") ledger -= op.amount;
    }
    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.balance).toBe(ledger);
  });

  it("handles concurrent idempotent requests (same key) without double effect", async () => {
    const gameBefore = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const invBefore = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    const key = `test-concurrent-${Date.now()}`;

    const results = await Promise.allSettled([
      createPurchase({ gameId, storeId, items: [{ productId: productAId, quantity: 1, unitCost: "1500" }], idempotencyKey: key }),
      createPurchase({ gameId, storeId, items: [{ productId: productAId, quantity: 1, unitCost: "1500" }], idempotencyKey: key }),
    ]);

    const fulfilled = results.filter(r => r.status === "fulfilled") as PromiseFulfilledResult<any>[];
    const rejected = results.filter(r => r.status === "rejected");
    // At least one should succeed; the other should either succeed as idempotent or fail then be handled.
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    // No double application
    const gameAfter = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const invAfter = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: productAId } } });
    expect(gameAfter.balance).toBe(gameBefore.balance - 1500n);
    expect(invAfter.quantity).toBe(invBefore.quantity + 1);

    const ops = await prisma.operation.findMany({ where: { idempotencyKey: key } });
    expect(ops.length).toBe(1);
    // if one rejected, it should be a handled conflict (not a silent double-apply) - but our wrapper catches P2002
    expect(rejected.length).toBe(0);
  });
});
