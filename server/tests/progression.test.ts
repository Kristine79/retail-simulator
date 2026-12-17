import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OperationType, PrismaClient } from "@prisma/client";
import { getProgressionStatus, upgradeStage } from "../src/services/progression.service.js";
import { resetGameData } from "../prisma/seed.js";

const prisma = new PrismaClient();
const RUN = Date.now().toString(36);
let gameId = ""; let storeId = "";

async function cleanup() {
  if (!gameId) return;
  const stores = await prisma.store.findMany({ where: { gameId }, select: { id: true } });
  const storeIds = stores.map(s => s.id);
  await prisma.automationLog.deleteMany({ where: { rule: { store: { gameId } } } });
  await prisma.automationRule.deleteMany({ where: { store: { gameId } } });
  await prisma.adaptationLog.deleteMany({ where: { gameId } });
  await prisma.adaptationParameter.deleteMany({ where: { gameId } });
  await prisma.customerVisit.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.saleItem.deleteMany({ where: { sale: { storeId: { in: storeIds } } } });
  await prisma.purchaseItem.deleteMany({ where: { purchase: { storeId: { in: storeIds } } } });
  await prisma.ownerWithdrawal.deleteMany({ where: { gameId } });
  await prisma.expense.deleteMany({ where: { operation: { gameId } } });
  await prisma.sale.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.purchase.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.operation.deleteMany({ where: { gameId } });
  await prisma.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.gameEvent.deleteMany({ where: { gameId } });
  await prisma.customer.deleteMany({ where: { gameId } });
  await prisma.store.deleteMany({ where: { gameId } });
  await prisma.game.deleteMany({ where: { id: gameId } });
}

beforeAll(async () => {
  const game = await prisma.game.create({ data: { name: `TEST_P12A_${RUN}`, currentStage: "KIOSK", currentDay: 0, balance: 5_000_000n, initialBalance: 5_000_000n } });
  gameId = game.id;
  const store = await prisma.store.create({ data: { gameId, name: "Ларёк у метро", type: "KIOSK", stage: "KIOSK" } });
  storeId = store.id;
  await prisma.operation.create({ data: { gameId, storeId, type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, gameDay: 0, description: "opening" } });
  const product = await prisma.product.create({ data: { name: `P12A_P_${RUN}`, category: "TEST", purchasePrice: 1000n, sellingPrice: 2000n } });
  await prisma.inventory.create({ data: { storeId, productId: product.id, quantity: 100, averageCost: 1000n } });
});

afterAll(async () => { await cleanup(); await prisma.$disconnect(); });

describe("P1.2a progression", () => {
  it("returns KIOSK status with unmet conditions", async () => {
    const status = await getProgressionStatus(gameId);
    expect(status.currentStage).toBe("KIOSK");
    expect(status.nextStage).toBe("STORE");
    expect(status.canUpgrade).toBe(false);
    expect(status.conditions.length).toBeGreaterThan(0);
    // balance condition removed in variant A
    expect(status.conditions.find((c: any) => c.key === "balance")).toBeUndefined();
  });

  it("rejects upgrade when conditions are not met", async () => {
    await expect(upgradeStage(gameId)).rejects.toMatchObject({ code: "UPGRADE_CONDITIONS_NOT_MET" });
  });

  it("upgrades KIOSK -> STORE when conditions met, records event, expands assortment with zero stock, keeps balance", { timeout: 60000 }, async () => {
    // satisfy conditions: day>=1, revenue>=50000 kopecks OR >=2 sales (no balance condition)
    await prisma.game.update({ where: { id: gameId }, data: { currentDay: 1 } });
    for (let i = 0; i < 2; i++) {
      const op = await prisma.operation.create({ data: { gameId, storeId, type: OperationType.SALE, amount: 30000n, balanceBefore: 5_000_000n, balanceAfter: 5_000_000n, gameDay: 1, description: `sale ${i}` } });
      await prisma.sale.create({ data: { storeId, operationId: op.id, totalAmount: 30000n, totalCost: 15000n } });
    }

    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const invBefore = await prisma.inventory.count({ where: { storeId } });
    const catalogBefore = await prisma.product.findMany({ orderBy: { id: "asc" } });
    const res = await upgradeStage(gameId);
    expect(res.from).toBe("KIOSK");
    expect(res.to).toBe("STORE");
    const catalogAfter = await prisma.product.findMany({ orderBy: { id: "asc" } });
    const catalogAfterById = new Map(catalogAfter.map((p) => [p.id, p]));
    for (const product of catalogBefore) {
      expect(catalogAfterById.get(product.id)).toEqual(product);
    }

    const after = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: true } });
    expect(after.currentStage).toBe("STORE");
    expect(after.balance).toBe(before.balance); // no money change
    expect(after.stores[0].stage).toBe("STORE");
    expect(after.stores[0].capacity).toBe(250);

    const invAfter = await prisma.inventory.findMany({ where: { storeId }, include: { product: true } });
    expect(invAfter.length).toBeGreaterThan(invBefore);
    const newItems = invAfter.filter(i => !i.product.name.startsWith("P12A_P_"));
    expect(newItems.length).toBeGreaterThan(0);
    for (const item of newItems) {
      expect(item.quantity).toBe(0); // no free stock
    }

    const upgradeOp = await prisma.operation.findFirst({ where: { gameId, type: OperationType.SYSTEM, description: { contains: "Переход уровня" } } });
    expect(upgradeOp).toBeTruthy();
    expect(upgradeOp?.amount).toBe(0n);
    const event = await prisma.gameEvent.findFirst({ where: { gameId, type: "STAGE_UPGRADED" } });
    expect(event).toBeTruthy();
  });

  it("upgrades STORE -> CHAIN when conditions met", { timeout: 60000 }, async () => {
    // satisfy STORE->CHAIN: day>=2, revenue>=200000 (no balance condition)
    await prisma.game.update({ where: { id: gameId }, data: { currentDay: 2 } });
    for (let i = 0; i < 5; i++) {
      const op = await prisma.operation.create({ data: { gameId, storeId, type: OperationType.SALE, amount: 50000n, balanceBefore: 5_000_000n, balanceAfter: 5_000_000n, gameDay: 2, description: `sale2 ${i}` } });
      await prisma.sale.create({ data: { storeId, operationId: op.id, totalAmount: 50000n, totalCost: 20000n } });
    }
    const res = await upgradeStage(gameId);
    expect(res.from).toBe("STORE");
    expect(res.to).toBe("CHAIN");
    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(game.currentStage).toBe("CHAIN");
  });
});
