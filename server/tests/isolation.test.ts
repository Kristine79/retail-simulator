import "dotenv/config";
import "./helpers/db-guard.js";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ExpenseCategory, GameStage, OperationType, PrismaClient, StoreType, VisitStatus } from "@prisma/client";
import { app } from "../src/app.js";
import { advanceDay } from "../src/services/game.service.js";
import { createPurchase } from "../src/services/purchase.service.js";
import { createSale } from "../src/services/sale.service.js";
import { createExpense } from "../src/services/expense.service.js";
import { createWithdrawal } from "../src/services/withdrawal.service.js";
import { openBranch } from "../src/services/progression.service.js";
import { listInventory } from "../src/services/inventory.service.js";
import { listVisits, getNextCustomerVisit } from "../src/services/customer.service.js";
import { getDemandCoefficients } from "../src/services/adaptation.service.js";
import { listAutomationRules } from "../src/services/automation.service.js";
import { getFinanceSummary } from "../src/services/finance.service.js";
import { listOperations } from "../src/services/operations.service.js";
import { simulateDays } from "../src/services/simulation.service.js";

const prisma = new PrismaClient();
const RUN_ID = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
let gameA = ""; let gameB = ""; let storeA = ""; let storeB = ""; let productA = ""; let productB = ""; let customerA = ""; let visitA = "";

async function cleanupGame(gameId: string) {
  if (!gameId) return;
  await prisma.automationLog.deleteMany({ where: { rule: { store: { gameId } } } });
  await prisma.automationRule.deleteMany({ where: { store: { gameId } } });
  await prisma.adaptationLog.deleteMany({ where: { gameId } });
  await prisma.adaptationParameter.deleteMany({ where: { gameId } });
  await prisma.customerVisit.deleteMany({ where: { store: { gameId } } });
  await prisma.saleItem.deleteMany({ where: { sale: { store: { gameId } } } });
  await prisma.purchaseItem.deleteMany({ where: { purchase: { store: { gameId } } } });
  await prisma.ownerWithdrawal.deleteMany({ where: { gameId } });
  await prisma.expense.deleteMany({ where: { operation: { gameId } } });
  await prisma.sale.deleteMany({ where: { store: { gameId } } });
  await prisma.purchase.deleteMany({ where: { store: { gameId } } });
  await prisma.operation.deleteMany({ where: { gameId } });
  await prisma.inventory.deleteMany({ where: { store: { gameId } } });
  await prisma.gameEvent.deleteMany({ where: { gameId } });
  await prisma.customer.deleteMany({ where: { gameId } });
  await prisma.store.deleteMany({ where: { gameId } });
  await prisma.game.deleteMany({ where: { id: gameId } });
}

async function snapshotCatalog() {
  const products = await prisma.product.findMany({ orderBy: { id: "asc" } });
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    description: p.description,
    purchasePrice: p.purchasePrice.toString(),
    sellingPrice: p.sellingPrice.toString(),
    isActive: p.isActive,
    updatedAt: p.updatedAt.toISOString(),
  }));
}

async function snapshotAll(gameId: string) {
  const [game, stores, inventory, operations, visits, sales, purchases, expenses, withdrawals, events, customers, catalog] = await Promise.all([
    prisma.game.findUniqueOrThrow({ where: { id: gameId }, select: { name: true, currentStage: true, currentDay: true, balance: true, initialBalance: true } }),
    prisma.store.findMany({ where: { gameId }, orderBy: { id: "asc" }, select: { id: true, name: true, type: true, stage: true, capacity: true, location: true } }),
    prisma.inventory.findMany({ where: { store: { gameId } }, orderBy: { id: "asc" }, select: { storeId: true, productId: true, quantity: true, averageCost: true } }),
    prisma.operation.findMany({ where: { gameId }, orderBy: { id: "asc" }, select: { id: true, storeId: true, type: true, amount: true, balanceBefore: true, balanceAfter: true, gameDay: true, description: true, idempotencyKey: true, metadata: true } }),
    prisma.customerVisit.findMany({ where: { store: { gameId } }, orderBy: { id: "asc" }, select: { id: true, storeId: true, customerId: true, productId: true, status: true, servedQty: true, unmetQty: true, saleId: true, operationId: true, unmetOperationId: true } }),
    prisma.sale.findMany({ where: { store: { gameId } }, orderBy: { id: "asc" }, select: { id: true, storeId: true, operationId: true, customerVisitId: true, totalAmount: true, totalCost: true } }),
    prisma.purchase.findMany({ where: { store: { gameId } }, orderBy: { id: "asc" }, select: { id: true, storeId: true, operationId: true, totalAmount: true } }),
    prisma.expense.findMany({ where: { operation: { gameId } }, orderBy: { id: "asc" }, select: { id: true, storeId: true, operationId: true, category: true, amount: true, description: true } }),
    prisma.ownerWithdrawal.findMany({ where: { gameId }, orderBy: { id: "asc" }, select: { id: true, storeId: true, operationId: true, amount: true } }),
    prisma.gameEvent.count({ where: { gameId } }),
    prisma.customer.count({ where: { gameId } }),
    snapshotCatalog(),
  ]);
  return JSON.parse(JSON.stringify({ game, stores, inventory, operations, visits, sales, purchases, expenses, withdrawals, events, customers, catalog }, (_key, value) => (
    typeof value === "bigint" ? value.toString() : value
  )));
}

async function createFixture(label: string, opts?: { stage?: GameStage; balance?: bigint; withVisits?: number }) {
  const run = `${label}-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const stage = opts?.stage ?? GameStage.KIOSK;
  const balance = opts?.balance ?? 100000n;
  const game = await prisma.game.create({
    data: { name: run, currentStage: stage, currentDay: 1, balance, initialBalance: balance },
  });
  const store = await prisma.store.create({
    data: { gameId: game.id, name: `${run}-store`, type: stage === GameStage.CHAIN ? StoreType.SHOP : StoreType.KIOSK, stage },
  });
  const product = await prisma.product.create({
    data: { name: `${run}-product`, category: "TEST", description: run, purchasePrice: 1000n, sellingPrice: 2000n },
  });
  await prisma.inventory.create({ data: { storeId: store.id, productId: product.id, quantity: 10, averageCost: 1000n } });
  await prisma.operation.create({
    data: { gameId: game.id, storeId: store.id, type: OperationType.OPENING_BALANCE, amount: balance, balanceBefore: 0n, balanceAfter: balance, gameDay: 0, description: "opening" },
  });
  const visitIds: string[] = [];
  let customerId = "";
  if (opts?.withVisits) {
    const customer = await prisma.customer.create({ data: { gameId: game.id, name: `${run}-customer` } });
    customerId = customer.id;
    for (let i = 0; i < opts.withVisits; i++) {
      const visit = await prisma.customerVisit.create({
        data: { storeId: store.id, customerId: customer.id, productId: product.id, requestedQty: 1, status: VisitStatus.WAITING },
      });
      visitIds.push(visit.id);
    }
  }
  return {
    run,
    gameId: game.id,
    storeId: store.id,
    productId: product.id,
    customerId,
    visitIds,
    cleanup: async () => {
      await cleanupGame(game.id);
      await prisma.product.deleteMany({ where: { id: product.id } });
    },
  };
}

beforeAll(async () => {
  const ga = await prisma.game.create({ data: { name: `ISO_A_${RUN_ID}`, currentStage: GameStage.KIOSK, currentDay: 1, balance: 100000n, initialBalance: 100000n } });
  const gb = await prisma.game.create({ data: { name: `ISO_B_${RUN_ID}`, currentStage: GameStage.CHAIN, currentDay: 3, balance: 200000n, initialBalance: 200000n } });
  gameA = ga.id; gameB = gb.id;
  const sa = await prisma.store.create({ data: { gameId: gameA, name: `A_${RUN_ID}`, type: StoreType.KIOSK, stage: GameStage.KIOSK } });
  const sb = await prisma.store.create({ data: { gameId: gameB, name: `B_${RUN_ID}`, type: StoreType.SHOP, stage: GameStage.CHAIN } });
  storeA = sa.id; storeB = sb.id;
  const pa = await prisma.product.create({ data: { name: `ISO_P_A_${RUN_ID}`, category: "T", purchasePrice: 1000n, sellingPrice: 2000n } });
  const pb = await prisma.product.create({ data: { name: `ISO_P_B_${RUN_ID}`, category: "T", purchasePrice: 1000n, sellingPrice: 2000n } });
  productA = pa.id; productB = pb.id;
  await prisma.inventory.create({ data: { storeId: storeA, productId: productA, quantity: 10, averageCost: 1000n } });
  await prisma.inventory.create({ data: { storeId: storeB, productId: productB, quantity: 10, averageCost: 1000n } });
  const ca = await prisma.customer.create({ data: { gameId: gameA, name: `CustA_${RUN_ID}` } });
  customerA = ca.id;
  const va = await prisma.customerVisit.create({ data: { storeId: storeA, customerId: customerA, productId: productA, requestedQty: 1, status: VisitStatus.WAITING } });
  visitA = va.id;
  await prisma.operation.create({ data: { gameId: gameA, storeId: storeA, type: OperationType.OPENING_BALANCE, amount: 100000n, balanceBefore: 0n, balanceAfter: 100000n, gameDay: 0, description: "open" } });
  await prisma.operation.create({ data: { gameId: gameB, storeId: storeB, type: OperationType.OPENING_BALANCE, amount: 200000n, balanceBefore: 0n, balanceAfter: 200000n, gameDay: 0, description: "open" } });
});

afterAll(async () => {
  await cleanupGame(gameA);
  await cleanupGame(gameB);
  await prisma.product.deleteMany({ where: { id: { in: [productA, productB].filter(Boolean) } } });
  await prisma.$disconnect();
});

async function snapshot(gameId: string, storeId: string) {
  const productId = storeId === storeA ? productA : productB;
  const [game, inv, ops] = await Promise.all([
    prisma.game.findUniqueOrThrow({ where: { id: gameId } }),
    prisma.inventory.findUnique({ where: { storeId_productId: { storeId, productId } } }),
    prisma.operation.count({ where: { gameId } }),
  ]);
  return { balance: game.balance, qty: inv?.quantity ?? -1, ops };
}

describe("isolation and idempotency guards", () => {
  it("rejects purchase with foreign storeId and does not mutate balances/stock", async () => {
    const beforeA = await snapshot(gameA, storeA);
    const beforeB = await snapshot(gameB, storeB);
    await expect(createPurchase({ gameId: gameA, storeId: storeB, items: [{ productId: productB, quantity: 1, unitCost: "1000" }] })).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    expect(await snapshot(gameA, storeA)).toEqual(beforeA);
    expect(await snapshot(gameB, storeB)).toEqual(beforeB);
  });

  it("rejects sale with foreign storeId", async () => {
    const beforeA = await snapshot(gameA, storeA);
    const beforeB = await snapshot(gameB, storeB);
    await expect(createSale({ gameId: gameA, storeId: storeB, productId: productB, quantity: 1, allowPartial: false })).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    expect(await snapshot(gameA, storeA)).toEqual(beforeA);
    expect(await snapshot(gameB, storeB)).toEqual(beforeB);
  });

  it("rejects expense and withdrawal with foreign storeId", async () => {
    const beforeA = await snapshot(gameA, storeA);
    const beforeB = await snapshot(gameB, storeB);
    await expect(createExpense({ gameId: gameA, storeId: storeB, category: ExpenseCategory.RENT, amount: "100" })).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    await expect(createWithdrawal({ gameId: gameA, storeId: storeB, amount: "100" })).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    expect(await snapshot(gameA, storeA)).toEqual(beforeA);
    expect(await snapshot(gameB, storeB)).toEqual(beforeB);
  });

  it("rejects sale with foreign customerVisitId and does not mutate that visit", async () => {
    const beforeVisit = await prisma.customerVisit.findUniqueOrThrow({ where: { id: visitA } });
    await expect(createSale({ gameId: gameB, storeId: storeB, productId: productB, quantity: 1, allowPartial: true, customerVisitId: visitA })).rejects.toMatchObject({ code: "VISIT_NOT_FOUND" });
    const afterVisit = await prisma.customerVisit.findUniqueOrThrow({ where: { id: visitA } });
    expect(afterVisit.status).toBe(beforeVisit.status);
    expect(afterVisit.servedQty).toBe(beforeVisit.servedQty);
    expect(afterVisit.saleId).toBe(beforeVisit.saleId);
  });

  it("rejects reused idempotency key for different game/store/payload but allows same payload", async () => {
    const key = `iso-key-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const ok = await createPurchase({ gameId: gameA, storeId: storeA, items: [{ productId: productA, quantity: 1, unitCost: "1000" }], idempotencyKey: key });
    expect(ok.idempotent).toBe(false);
    await expect(createPurchase({ gameId: gameA, storeId: storeA, items: [{ productId: productA, quantity: 2, unitCost: "1000" }], idempotencyKey: key })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_CONFLICT" });
    await expect(createPurchase({ gameId: gameB, storeId: storeB, items: [{ productId: productB, quantity: 1, unitCost: "1000" }], idempotencyKey: key })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_CONFLICT" });
    const same = await createPurchase({ gameId: gameA, storeId: storeA, items: [{ productId: productA, quantity: 1, unitCost: "1000" }], idempotencyKey: key });
    expect(same.idempotent).toBe(true);
  });

  it("rejects reused openBranch idempotency key for another game", async () => {
    const key = `iso-branch-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const g = await prisma.game.create({ data: { name: `ISO_CHAIN_${RUN_ID}`, currentStage: GameStage.CHAIN, currentDay: 3, balance: 500000n, initialBalance: 500000n } });
    try {
      const s = await prisma.store.create({ data: { gameId: g.id, name: `C_${RUN_ID}`, type: StoreType.SHOP, stage: GameStage.CHAIN } });
      await prisma.inventory.create({ data: { storeId: s.id, productId: productA, quantity: 1, averageCost: 1000n } });
      const r = await openBranch({ gameId: g.id, idempotencyKey: key });
      expect(r.idempotent).toBe(false);
      await expect(openBranch({ gameId: gameB, idempotencyKey: key })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_CONFLICT" });
    } finally {
      await cleanupGame(g.id);
    }
  });

  it("rejects openBranch when idempotency key belongs to another operation type without mutation", async () => {
    const fx = await createFixture("OPEN_CONFLICT", { stage: GameStage.CHAIN, balance: 1_000_000n });
    try {
      const key = `${fx.run}-branch-key`;
      const purchase = await createPurchase({ gameId: fx.gameId, storeId: fx.storeId, items: [{ productId: fx.productId, quantity: 1, unitCost: "1000" }], idempotencyKey: key });
      expect(purchase.idempotent).toBe(false);

      const before = await snapshotAll(fx.gameId);
      await expect(openBranch({ gameId: fx.gameId, idempotencyKey: key })).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);
    } finally {
      await fx.cleanup();
    }
  });

  it("rejects advanceDay with idempotency key of another SYSTEM operation without mutation", async () => {
    const fx = await createFixture("ADVANCE_CONFLICT");
    try {
      const key = `${fx.run}-system-key`;
      await prisma.operation.create({
        data: {
          gameId: fx.gameId,
          storeId: fx.storeId,
          type: OperationType.SYSTEM,
          amount: 0n,
          balanceBefore: 100000n,
          balanceAfter: 100000n,
          gameDay: 1,
          description: "other system operation",
          idempotencyKey: key,
          metadata: { kind: "STAGE_UPGRADE" },
        },
      });

      const before = await snapshotAll(fx.gameId);
      await expect(advanceDay(fx.gameId, key)).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);
    } finally {
      await fx.cleanup();
    }
  });

  it("rejects simulation with completed key from another game or damaged metadata without mutation", async () => {
    const fx = await createFixture("SIM_CONFLICT");
    const other = await createFixture("SIM_OTHER");
    try {
      const foreignKey = `${fx.run}-sim-foreign`;
      await prisma.operation.create({
        data: {
          gameId: other.gameId,
          storeId: other.storeId,
          type: OperationType.SYSTEM,
          amount: 0n,
          balanceBefore: 100000n,
          balanceAfter: 100000n,
          gameDay: 0,
          description: "foreign completed simulation",
          idempotencyKey: `${foreignKey}:completed`,
          metadata: {
            kind: "SIMULATION_RUN_COMPLETED",
            gameId: other.gameId,
            storeId: other.storeId,
            params: { days: 1, customersPerDay: 1, seed: "s" },
          },
        },
      });
      const beforeForeign = await snapshotAll(fx.gameId);
      await expect(simulateDays({ gameId: fx.gameId, storeId: fx.storeId, days: 1, customersPerDay: 1, seed: "s", idempotencyKey: foreignKey }))
        .rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(beforeForeign);

      const damagedKey = `${fx.run}-sim-damaged`;
      await prisma.operation.create({
        data: {
          gameId: fx.gameId,
          storeId: fx.storeId,
          type: OperationType.SYSTEM,
          amount: 0n,
          balanceBefore: 100000n,
          balanceAfter: 100000n,
          gameDay: 0,
          description: "damaged completed simulation",
          idempotencyKey: `${damagedKey}:completed`,
          metadata: { kind: "SIMULATION_RUN_COMPLETED" },
        },
      });
      const beforeDamaged = await snapshotAll(fx.gameId);
      await expect(simulateDays({ gameId: fx.gameId, storeId: fx.storeId, days: 1, customersPerDay: 1, seed: "s", idempotencyKey: damagedKey }))
        .rejects.toMatchObject({ status: 409, code: "SIMULATION_PARAMS_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(beforeDamaged);
    } finally {
      await fx.cleanup();
      await other.cleanup();
    }
  });

  it("rejects sale idempotency conflicts on customerVisitId and allowPartial without mutation", async () => {
    const fx = await createFixture("SALE_CONFLICT", { withVisits: 2 });
    try {
      const key = `${fx.run}-sale-key`;
      const first = await createSale({
        gameId: fx.gameId, storeId: fx.storeId, productId: fx.productId, quantity: 1,
        allowPartial: false, customerVisitId: fx.visitIds[0], idempotencyKey: key,
      });
      expect(first.idempotent).toBe(false);

      const before = await snapshotAll(fx.gameId);
      await expect(createSale({
        gameId: fx.gameId, storeId: fx.storeId, productId: fx.productId, quantity: 1,
        allowPartial: false, customerVisitId: fx.visitIds[1], idempotencyKey: key,
      })).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);

      await expect(createSale({
        gameId: fx.gameId, storeId: fx.storeId, productId: fx.productId, quantity: 1,
        allowPartial: true, customerVisitId: fx.visitIds[0], idempotencyKey: key,
      })).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);

      const repeat = await createSale({
        gameId: fx.gameId, storeId: fx.storeId, productId: fx.productId, quantity: 1,
        allowPartial: false, customerVisitId: fx.visitIds[0], idempotencyKey: key,
      });
      expect(repeat.idempotent).toBe(true);
      expect(await snapshotAll(fx.gameId)).toEqual(before);
    } finally {
      await fx.cleanup();
    }
  });

  it("rejects expense idempotency conflicts on category and description without mutation", async () => {
    const fx = await createFixture("EXPENSE_CONFLICT");
    try {
      const key = `${fx.run}-expense-key`;
      const first = await createExpense({
        gameId: fx.gameId, storeId: fx.storeId, category: ExpenseCategory.RENT,
        amount: "100", description: "rent", idempotencyKey: key,
      });
      expect(first.idempotent).toBe(false);

      const before = await snapshotAll(fx.gameId);
      await expect(createExpense({
        gameId: fx.gameId, storeId: fx.storeId, category: ExpenseCategory.UTILITIES,
        amount: "100", description: "rent", idempotencyKey: key,
      })).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);

      await expect(createExpense({
        gameId: fx.gameId, storeId: fx.storeId, category: ExpenseCategory.RENT,
        amount: "100", description: "rent changed", idempotencyKey: key,
      })).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);

      const repeat = await createExpense({
        gameId: fx.gameId, storeId: fx.storeId, category: ExpenseCategory.RENT,
        amount: "100", description: "rent", idempotencyKey: key,
      });
      expect(repeat.idempotent).toBe(true);
      expect(await snapshotAll(fx.gameId)).toEqual(before);
    } finally {
      await fx.cleanup();
    }
  });

  it("rejects withdrawal idempotency conflict on description without mutation", async () => {
    const fx = await createFixture("WITHDRAWAL_CONFLICT");
    try {
      const key = `${fx.run}-withdrawal-key`;
      const first = await createWithdrawal({
        gameId: fx.gameId, storeId: fx.storeId, amount: "100", description: "wd", idempotencyKey: key,
      });
      expect(first.idempotent).toBe(false);

      const before = await snapshotAll(fx.gameId);
      await expect(createWithdrawal({
        gameId: fx.gameId, storeId: fx.storeId, amount: "100", description: "wd changed", idempotencyKey: key,
      })).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });
      expect(await snapshotAll(fx.gameId)).toEqual(before);

      const repeat = await createWithdrawal({
        gameId: fx.gameId, storeId: fx.storeId, amount: "100", description: "wd", idempotencyKey: key,
      });
      expect(repeat.idempotent).toBe(true);
      expect(await snapshotAll(fx.gameId)).toEqual(before);
    } finally {
      await fx.cleanup();
    }
  });

  it("rejects reading foreign store data", async () => {
    await expect(listInventory(storeB, gameA)).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    await expect(listVisits(storeB, gameA)).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    await expect(getNextCustomerVisit(storeB, gameA)).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    await expect(getDemandCoefficients(storeB, gameA)).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
    await expect(listAutomationRules(storeB, gameA)).rejects.toMatchObject({ code: "STORE_NOT_FOUND" });
  });

  it("returns 404 for unknown game in finance", async () => {
    await expect(getFinanceSummary("missing-game")).rejects.toMatchObject({ code: "GAME_NOT_FOUND" });
  });

  it("rejects foreign storeId in finance and operations with 404 and no data mutation", async () => {
    const beforeA = await snapshotAll(gameA);
    const beforeB = await snapshotAll(gameB);

    await expect(getFinanceSummary(gameA, storeB)).rejects.toMatchObject({ status: 404, code: "STORE_NOT_FOUND" });
    await expect(listOperations(gameA, { storeId: storeB })).rejects.toMatchObject({ status: 404, code: "STORE_NOT_FOUND" });

    const financeRes = await request(app).get("/api/finance").query({ gameId: gameA, storeId: storeB });
    expect(financeRes.status).toBe(404);
    expect(financeRes.body.error.code).toBe("STORE_NOT_FOUND");

    const operationsRes = await request(app).get("/api/operations").query({ gameId: gameA, storeId: storeB });
    expect(operationsRes.status).toBe(404);
    expect(operationsRes.body.error.code).toBe("STORE_NOT_FOUND");

    expect(await snapshotAll(gameA)).toEqual(beforeA);
    expect(await snapshotAll(gameB)).toEqual(beforeB);

    const validOperations = await listOperations(gameA, { storeId: storeA });
    expect(validOperations.items.every((op) => op.storeId === null || op.storeId === storeA)).toBe(true);
  });

  it("rejects invalid product price over HTTP with 400 and keeps global catalog unchanged", async () => {
    const before = await snapshotCatalog();
    const res = await request(app).patch(`/api/products/${productA}`).send({ sellingPrice: "0" });
    expect(res.status).toBe(400);
    expect(await snapshotCatalog()).toEqual(before);
  });
});
