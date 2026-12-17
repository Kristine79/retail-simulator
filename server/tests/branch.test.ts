import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ExpenseCategory, OperationType, PrismaClient } from "@prisma/client";
import { openBranch, getProgressionStatus } from "../src/services/progression.service.js";
import { getFinanceSummary } from "../src/services/finance.service.js";
import { resetGameData } from "../prisma/seed.js";

const prisma = new PrismaClient();
const RUN = Date.now().toString(36);
let gameId = "";
let mainStoreId = "";

async function cleanup(gid: string) {
  const stores = await prisma.store.findMany({ where: { gameId: gid }, select: { id: true } });
  const storeIds = stores.map(s => s.id);
  await prisma.automationLog.deleteMany({ where: { rule: { store: { gameId: gid } } } });
  await prisma.automationRule.deleteMany({ where: { store: { gameId: gid } } });
  await prisma.adaptationLog.deleteMany({ where: { gameId: gid } });
  await prisma.adaptationParameter.deleteMany({ where: { gameId: gid } });
  await prisma.customerVisit.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.saleItem.deleteMany({ where: { sale: { storeId: { in: storeIds } } } });
  await prisma.purchaseItem.deleteMany({ where: { purchase: { storeId: { in: storeIds } } } });
  await prisma.ownerWithdrawal.deleteMany({ where: { gameId: gid } });
  await prisma.expense.deleteMany({ where: { operation: { gameId: gid } } });
  await prisma.sale.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.purchase.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.operation.deleteMany({ where: { gameId: gid } });
  await prisma.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
  await prisma.gameEvent.deleteMany({ where: { gameId: gid } });
  await prisma.customer.deleteMany({ where: { gameId: gid } });
  await prisma.store.deleteMany({ where: { gameId: gid } });
  await prisma.game.deleteMany({ where: { id: gid } });
}

beforeAll(async () => {
  const game = await prisma.game.create({ data: { name: `TEST_P12B_${RUN}`, currentStage: "CHAIN", currentDay: 10, balance: 12_000_000n, initialBalance: 12_000_000n } });
  gameId = game.id;
  const store = await prisma.store.create({ data: { gameId, name: "Магазин у метро", type: "SHOP", stage: "CHAIN", capacity: 250 } });
  mainStoreId = store.id;
  await prisma.operation.create({ data: { gameId, storeId: mainStoreId, type: OperationType.OPENING_BALANCE, amount: 12_000_000n, balanceBefore: 0n, balanceAfter: 12_000_000n, gameDay: 0, description: "opening" } });

  const products = [] as {id:string; name:string}[];
  for (const p of [
    { name: `P12B_WATER_${RUN}`, category: "Напитки", purchasePrice: 2000n, sellingPrice: 3500n },
    { name: `P12B_BREAD_${RUN}`, category: "Еда", purchasePrice: 2500n, sellingPrice: 4500n },
  ]) {
    const prod = await prisma.product.create({ data: { ...p, description: p.name, isActive: true } });
    products.push({ id: prod.id, name: prod.name });
  }
  for (const p of products) {
    await prisma.inventory.create({ data: { storeId: mainStoreId, productId: p.id, quantity: 10, averageCost: 2000n } });
  }
});

afterAll(async () => {
  const stores = await prisma.store.findMany({ where: { gameId }, select: { id: true } });
  const inv = await prisma.inventory.findMany({ where: { storeId: { in: stores.map(s=>s.id) } }, select: { productId: true } });
  const productIds = [...new Set(inv.map(i=>i.productId))];
  await cleanup(gameId).catch(() => {});
  if (productIds.length) await prisma.product.deleteMany({ where: { id: { in: productIds }, name: { startsWith: `P12B_` } } });
  await prisma.$disconnect();
});

describe("P1.2b open branch (backend)", () => {
  it("rejects opening before CHAIN", async () => {
    const g = await prisma.game.create({ data: { name: `TEST_P12B_PRE_${RUN}`, currentStage: "STORE", currentDay: 10, balance: 12_000_000n, initialBalance: 5_000_000n } });
    const s = await prisma.store.create({ data: { gameId: g.id, name: "S", type: "SHOP", stage: "STORE" } });
    await expect(openBranch({ gameId: g.id, idempotencyKey: `pre-${RUN}` })).rejects.toMatchObject({ code: "BRANCH_OPEN_NOT_ALLOWED" });
    await prisma.store.delete({ where: { id: s.id } });
    await prisma.game.delete({ where: { id: g.id } });
  });

  it("rejects when insufficient funds", async () => {
    const g = await prisma.game.create({ data: { name: `TEST_P12B_NOFUNDS_${RUN}`, currentStage: "CHAIN", currentDay: 10, balance: 100_000n, initialBalance: 5_000_000n } });
    const s = await prisma.store.create({ data: { gameId: g.id, name: "S", type: "SHOP", stage: "CHAIN" } });
    await expect(openBranch({ gameId: g.id, idempotencyKey: `nofunds-${RUN}` })).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    const after = await prisma.game.findUniqueOrThrow({ where: { id: g.id } });
    expect(after.balance).toBe(100_000n);
    expect(await prisma.store.count({ where: { gameId: g.id } })).toBe(1);
    await prisma.store.delete({ where: { id: s.id } });
    await prisma.game.delete({ where: { id: g.id } });
  });

  it("opens branch on CHAIN with 2 000 cost, zero inventory, expense/op records", async () => {
    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const res = await openBranch({ gameId, idempotencyKey: `open-1-${RUN}` });
    expect(res.idempotent).toBe(false);
    expect(res.store).toBeTruthy();
    expect(res.store!.type).toBe("BRANCH");
    expect(res.store!.stage).toBe("CHAIN");

    const after = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: { orderBy: { createdAt: "asc" } } } });
    expect(after.balance).toBe(before.balance - 200_000n);
    expect(after.stores.length).toBe(2);

    const op = await prisma.operation.findUnique({ where: { id: res.operation.id }, include: { expense: true } });
    expect(op?.type).toBe(OperationType.OPERATING_EXPENSE);
    expect(op?.amount).toBe(200_000n);
    expect(op?.balanceBefore).toBe(before.balance);
    expect(op?.balanceAfter).toBe(before.balance - 200_000n);
    expect(op?.expense?.category).toBe(ExpenseCategory.OTHER);
    expect(op?.expense?.amount).toBe(200_000n);
    expect(op?.idempotencyKey).toBe(`open-1-${RUN}`);

    const branchInv = await prisma.inventory.findMany({ where: { storeId: res.store!.id } });
    const mainInv = await prisma.inventory.findMany({ where: { storeId: mainStoreId } });
    expect(branchInv.length).toBe(mainInv.length);
    expect(branchInv.every(i => i.quantity === 0)).toBe(true);
    expect(branchInv.every(i => i.averageCost === 0n)).toBe(true);

    const event = await prisma.gameEvent.findFirst({ where: { gameId, type: "BRANCH_OPENED", storeId: res.store!.id } });
    expect(event).toBeTruthy();
  });

  it("repeated request with same key does not create new branch or double charge", async () => {
    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: true } });
    const res = await openBranch({ gameId, idempotencyKey: `open-1-${RUN}` });
    expect(res.idempotent).toBe(true);
    const after = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: true } });
    expect(after.balance).toBe(before.balance);
    expect(after.stores.length).toBe(before.stores.length);
    const ops = await prisma.operation.findMany({ where: { idempotencyKey: `open-1-${RUN}` } });
    expect(ops.length).toBe(1);
  });

  it("enforces max 3 stores total and rejects 4th", async () => {
    const res2 = await openBranch({ gameId, idempotencyKey: `open-2-${RUN}` });
    expect(res2.idempotent).toBe(false);
    const after2 = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: true } });
    expect(after2.stores.length).toBe(3);

    await expect(openBranch({ gameId, idempotencyKey: `open-3-${RUN}` })).rejects.toMatchObject({ code: "BRANCH_LIMIT_REACHED" });
    const after3 = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: true } });
    expect(after3.stores.length).toBe(3);
  });

  it("financial reconciliation stays consistent after branch openings", async () => {
    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const openingAgg = await prisma.operation.aggregate({ where: { gameId, type: OperationType.OPENING_BALANCE }, _sum: { amount: true } });
    const expenseAgg = await prisma.operation.aggregate({ where: { gameId, type: OperationType.OPERATING_EXPENSE }, _sum: { amount: true } });
    const salesAgg = await prisma.operation.aggregate({ where: { gameId, type: OperationType.SALE }, _sum: { amount: true } });
    const purchasesAgg = await prisma.operation.aggregate({ where: { gameId, type: { in: [OperationType.PURCHASE, OperationType.AUTOMATION_PURCHASE] } }, _sum: { amount: true } });
    const withdrawalsAgg = await prisma.operation.aggregate({ where: { gameId, type: OperationType.OWNER_WITHDRAWAL }, _sum: { amount: true } });

    const expected = (openingAgg._sum.amount ?? 0n) + (salesAgg._sum.amount ?? 0n) - (purchasesAgg._sum.amount ?? 0n) - (expenseAgg._sum.amount ?? 0n) - (withdrawalsAgg._sum.amount ?? 0n);
    expect(game.balance).toBe(expected);
  });

  it("finance reconciliation matches company ledger for primary store and branches", async () => {
    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: { orderBy: { createdAt: "asc" } } } });
    for (const store of game.stores) {
      const summary = await getFinanceSummary(gameId, store.id);
      expect(summary.metrics.currentBalance).toBe(game.balance.toString());
      expect(summary.reconciliation.actualBalance).toBe(game.balance.toString());
      expect(summary.reconciliation.expectedBalance).toBe(game.balance.toString());
      expect(summary.reconciliation.matches).toBe(true);
    }
  });

  it("progression status shows store count and open-branch availability", async () => {
    const status = await getProgressionStatus(gameId);
    expect(status.storesCount).toBe(3);
    expect(status.maxStores).toBe(3);
    expect(status.canOpenBranch).toBe(false);
    expect(status.branchOpenCost).toBe("200000");
  });

  it("reset after multiple stores returns single KIOSK store and clean state", async () => {
    await resetGameData(prisma, gameId, `TEST_P12B_RESET_${RUN}`);
    const game = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { stores: { orderBy: { createdAt: "asc" } } } });
    expect(game.currentStage).toBe("KIOSK");
    expect(game.stores.length).toBe(1);
    expect(game.stores[0].type).toBe("KIOSK");
    expect(game.stores[0].stage).toBe("KIOSK");
    const ops = await prisma.operation.count({ where: { gameId } });
    expect(ops).toBeGreaterThan(0); // opening balance + initial stock ops
    const branchEvents = await prisma.gameEvent.count({ where: { gameId, type: "BRANCH_OPENED" } });
    expect(branchEvents).toBe(0);
  });
});
