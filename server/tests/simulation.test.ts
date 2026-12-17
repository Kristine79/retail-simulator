import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { OperationType, PrismaClient, VisitStatus } from "@prisma/client";
import { simulateDays } from "../src/services/simulation.service.js";
import { createSale } from "../src/services/sale.service.js";
import { getFinanceSummary } from "../src/services/finance.service.js";
import { createRng } from "../src/utils/random.js";

const prisma = new PrismaClient();
const RUN_ID = Date.now().toString(36);

let gameId = "";
let storeId = "";
let productAId = "";
let productBId = "";
let customerIds: string[] = [];

function stableVisitId(runKey: string, dayOffset: number, customerIndex: number) {
  const hash = createHash("sha256").update([runKey, dayOffset, customerIndex].join("|")).digest("hex").slice(0, 24);
  return `sv_${hash}`;
}

async function cleanup() {
  if (!gameId) return;
  const stores = await prisma.store.findMany({ where: { gameId }, select: { id: true } });
  const storeIds = stores.map((s) => s.id);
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
  await prisma.product.deleteMany({ where: { id: { in: [productAId, productBId].filter(Boolean) } } });
}

beforeAll(async () => {
  const game = await prisma.game.create({
    data: { name: "TEST_SIM", currentStage: "KIOSK", currentDay: 0, balance: 100000n, initialBalance: 100000n },
  });
  gameId = game.id;
  const store = await prisma.store.create({ data: { gameId, name: "Sim Store", type: "KIOSK", stage: "KIOSK" } });
  storeId = store.id;
  await prisma.operation.create({
    data: { gameId, storeId, type: OperationType.OPENING_BALANCE, amount: 100000n, balanceBefore: 0n, balanceAfter: 100000n, gameDay: 0, description: "opening" },
  });
  const pA = await prisma.product.create({ data: { name: "SIM_A", category: "TEST", purchasePrice: 1000n, sellingPrice: 2000n } });
  const pB = await prisma.product.create({ data: { name: "SIM_B", category: "TEST", purchasePrice: 500n, sellingPrice: 900n } });
  productAId = pA.id; productBId = pB.id;
  await prisma.inventory.create({ data: { storeId, productId: productAId, quantity: 20, averageCost: 1000n } });
  await prisma.inventory.create({ data: { storeId, productId: productBId, quantity: 10, averageCost: 500n } });
  const c1 = await prisma.customer.create({ data: { gameId, name: "C1", archetype: "student", avatar: "A" } });
  const c2 = await prisma.customer.create({ data: { gameId, name: "C2", archetype: "worker", avatar: "B" } });
  customerIds = [c1.id, c2.id];
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe("P1.1b simulation", () => {
  it("runs simulation, creates operations with correct gameDay and keeps reconciliation", { timeout: 60000 }, async () => {
    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const result = await simulateDays({ gameId, storeId, days: 2, customersPerDay: 3, seed: "demo-seed", idempotencyKey: `sim-run-1-${RUN_ID}` });

    expect(result.idempotent).toBe(false);
    expect(result.startDay).toBe(0);
    expect(result.endDay).toBe(2);
    expect(result.daysSimulated).toBe(2);
    expect(result.totalVisits).toBe(6);
    expect(result.finalBalance).toBe((await prisma.game.findUniqueOrThrow({ where: { id: gameId } })).balance.toString());

    const ops = await prisma.operation.findMany({ where: { gameId } });
    expect(ops.some(o => o.gameDay === 0 && (o.type === OperationType.SALE || o.type === OperationType.UNMET_DEMAND))).toBe(true);
    expect(ops.some(o => o.gameDay === 1 && (o.type === OperationType.SALE || o.type === OperationType.UNMET_DEMAND))).toBe(true);

    const finance = await getFinanceSummary(gameId, storeId);
    expect(finance.reconciliation.matches).toBe(true);

    const after = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(after.currentDay).toBe(2);
    expect(after.balance >= before.balance).toBe(true); // sales only, no purchases
  });

  it("does not rerun completed simulation with same key (no duplicate days/sales)", async () => {
    const before = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    const opsBefore = await prisma.operation.count({ where: { gameId } });
    const visitsBefore = await prisma.customerVisit.count({ where: { storeId } });

    const result = await simulateDays({ gameId, storeId, days: 2, customersPerDay: 3, seed: "demo-seed", idempotencyKey: `sim-run-1-${RUN_ID}` });

    expect(result.idempotent).toBe(true);
    const after = await prisma.game.findUniqueOrThrow({ where: { id: gameId } });
    expect(after.currentDay).toBe(before.currentDay);
    expect(after.balance).toBe(before.balance);
    expect(await prisma.operation.count({ where: { gameId } })).toBe(opsBefore);
    expect(await prisma.customerVisit.count({ where: { storeId } })).toBe(visitsBefore);
  });

  it("rejects same key with different params", async () => {
    await expect(simulateDays({ gameId, storeId, days: 1, customersPerDay: 1, seed: "demo-seed", idempotencyKey: `sim-run-1-${RUN_ID}` }))
      .rejects.toMatchObject({ code: "SIMULATION_PARAMS_CONFLICT" });
  });

  it("is reproducible with same seed on same starting state", { timeout: 90000 }, async () => {
    // Isolated games with deterministic customer IDs (same ordering)
    const makeGame = async (name: string, idPrefix: string) => {
      const g = await prisma.game.create({ data: { name, currentStage: "KIOSK", currentDay: 0, balance: 100000n, initialBalance: 100000n } });
      const s = await prisma.store.create({ data: { gameId: g.id, name, type: "KIOSK", stage: "KIOSK" } });
      await prisma.operation.create({ data: { gameId: g.id, storeId: s.id, type: OperationType.OPENING_BALANCE, amount: 100000n, balanceBefore: 0n, balanceAfter: 100000n, gameDay: 0, description: "opening" } });
      await prisma.inventory.create({ data: { storeId: s.id, productId: productAId, quantity: 20, averageCost: 1000n } });
      await prisma.inventory.create({ data: { storeId: s.id, productId: productBId, quantity: 10, averageCost: 500n } });
      await prisma.customer.create({ data: { id: idPrefix + "_c1_" + RUN_ID, gameId: g.id, name: "C1", archetype: "student", avatar: "A" } });
      await prisma.customer.create({ data: { id: idPrefix + "_c2_" + RUN_ID, gameId: g.id, name: "C2", archetype: "worker", avatar: "B" } });
      return { g, s };
    };
    const { g: g2, s: s2 } = await makeGame("TEST_SIM_2", "sim2");
    const { g: g3, s: s3 } = await makeGame("TEST_SIM_3", "sim3");

    const r1 = await simulateDays({ gameId: g2.id, storeId: s2.id, days: 2, customersPerDay: 3, seed: "same-seed", idempotencyKey: `sim-run-seed-a-${RUN_ID}` });
    const r2 = await simulateDays({ gameId: g3.id, storeId: s3.id, days: 2, customersPerDay: 3, seed: "same-seed", idempotencyKey: `sim-run-seed-b-${RUN_ID}` });

    expect(r2.totalVisits).toBe(r1.totalVisits);
    expect(r2.servedVisits).toBe(r1.servedVisits);
    expect(r2.partiallyServedVisits).toBe(r1.partiallyServedVisits);
    expect(r2.unmetVisits).toBe(r1.unmetVisits);
    expect(r2.totalRevenue).toBe(r1.totalRevenue);
    expect(r2.finalBalance).toBe(r1.finalBalance);
    expect(r2.totalUnmetDemandQty).toBe(r1.totalUnmetDemandQty);

    for (const gid of [g2.id, g3.id]) {
      const stores = await prisma.store.findMany({ where: { gameId: gid }, select: { id: true } });
      const storeIds = stores.map(s => s.id);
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
  });

  it("records UNMET_DEMAND when stock is zero (no negative stock/balance)", async () => {
    const g = await prisma.game.create({ data: { name: "TEST_SIM_EMPTY", currentStage: "KIOSK", currentDay: 0, balance: 50000n, initialBalance: 50000n } });
    const s = await prisma.store.create({ data: { gameId: g.id, name: "Empty Sim", type: "KIOSK", stage: "KIOSK" } });
    await prisma.operation.create({ data: { gameId: g.id, storeId: s.id, type: OperationType.OPENING_BALANCE, amount: 50000n, balanceBefore: 0n, balanceAfter: 50000n, gameDay: 0, description: "opening" } });
    await prisma.inventory.create({ data: { storeId: s.id, productId: productAId, quantity: 0, averageCost: 1000n } });
    await prisma.customer.create({ data: { gameId: g.id, name: "C1", archetype: "student", avatar: "A" } });

    const r = await simulateDays({ gameId: g.id, storeId: s.id, days: 1, customersPerDay: 2, seed: "empty", idempotencyKey: `sim-empty-1-${RUN_ID}` });
    expect(r.totalVisits).toBe(2);
    expect(r.salesOperations).toBe(0);
    expect(r.unmetVisits).toBe(2);
    expect(r.totalUnmetDemandQty).toBeGreaterThan(0);
    const gameAfter = await prisma.game.findUniqueOrThrow({ where: { id: g.id } });
    expect(gameAfter.balance).toBe(50000n);
    const inv = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId: s.id, productId: productAId } } });
    expect(inv.quantity).toBe(0);
    const finance = await getFinanceSummary(g.id, s.id);
    expect(finance.reconciliation.matches).toBe(true);

    // cleanup
    await prisma.customerVisit.deleteMany({ where: { storeId: s.id } });
    await prisma.saleItem.deleteMany({ where: { sale: { storeId: s.id } } });
    await prisma.ownerWithdrawal.deleteMany({ where: { gameId: g.id } });
    await prisma.expense.deleteMany({ where: { operation: { gameId: g.id } } });
    await prisma.sale.deleteMany({ where: { storeId: s.id } });
    await prisma.operation.deleteMany({ where: { gameId: g.id } });
    await prisma.inventory.deleteMany({ where: { storeId: s.id } });
    await prisma.gameEvent.deleteMany({ where: { gameId: g.id } });
    await prisma.customer.deleteMany({ where: { gameId: g.id } });
    await prisma.store.deleteMany({ where: { id: s.id } });
    await prisma.game.deleteMany({ where: { id: g.id } });
  });

  it("resumes after partial failure without duplicating sales or day increments", { timeout: 90000 }, async () => {
    // Fresh isolated game
    const g = await prisma.game.create({ data: { name: "TEST_SIM_RESUME", currentStage: "KIOSK", currentDay: 0, balance: 100000n, initialBalance: 100000n } });
    const s = await prisma.store.create({ data: { gameId: g.id, name: "Resume Sim", type: "KIOSK", stage: "KIOSK" } });
    await prisma.operation.create({ data: { gameId: g.id, storeId: s.id, type: OperationType.OPENING_BALANCE, amount: 100000n, balanceBefore: 0n, balanceAfter: 100000n, gameDay: 0, description: "opening" } });
    await prisma.inventory.create({ data: { storeId: s.id, productId: productAId, quantity: 20, averageCost: 1000n } });
    await prisma.inventory.create({ data: { storeId: s.id, productId: productBId, quantity: 10, averageCost: 500n } });
    const c1 = await prisma.customer.create({ data: { gameId: g.id, name: "C1", archetype: "student", avatar: "A" } });
    const c2 = await prisma.customer.create({ data: { gameId: g.id, name: "C2", archetype: "worker", avatar: "B" } });

    const runKey = `sim-resume-1-${RUN_ID}`;
    const seed = "resume-seed";
    const days = 2;
    const customersPerDay = 2;

    // Determine deterministic first step (same logic as service)
    const customers = await prisma.customer.findMany({ where: { gameId: g.id }, orderBy: { id: "asc" } });
    const inventory = await prisma.inventory.findMany({ where: { storeId: s.id, product: { isActive: true } }, include: { product: true }, orderBy: { productId: "asc" } });
    const products = inventory.map(i => i.product);
    const rng = createRng(seed);
    const firstCustomer = rng.pick(customers);
    const firstProduct = rng.pick(products);
    const firstQty = rng.int(1, 3);

    // Manually create STARTED record (simulating partial run start)
    await prisma.operation.create({
      data: {
        gameId: g.id,
        storeId: s.id,
        type: OperationType.SYSTEM,
        amount: 0n,
        balanceBefore: 100000n,
        balanceAfter: 100000n,
        gameDay: 0,
        description: "partial started",
        idempotencyKey: runKey,
        metadata: { kind: "SIMULATION_RUN_STARTED", status: "STARTED", gameId: g.id, storeId: s.id, startDay: 0, params: { days, customersPerDay, seed } },
      },
    });

    // Manually execute only first step to simulate partial completion
    const stepKey = `${runKey}:d:0:c:0`;
    const visitId = stableVisitId(runKey, 0, 0);
    await prisma.customerVisit.create({
      data: { id: visitId, storeId: s.id, customerId: firstCustomer.id, productId: firstProduct.id, requestedQty: firstQty, status: VisitStatus.WAITING, note: "partial" },
    });
    await createSale({ gameId: g.id, storeId: s.id, productId: firstProduct.id, quantity: firstQty, customerVisitId: visitId, allowPartial: true, idempotencyKey: stepKey });


    // Resume same run
    const result = await simulateDays({ gameId: g.id, storeId: s.id, days, customersPerDay, seed, idempotencyKey: runKey });

    expect(result.idempotent).toBe(false); // completed now, but first step was pre-done; final marker didn't exist
    expect(result.endDay).toBe(2);
    expect(result.totalVisits).toBe(4);

    // First step should not be duplicated
    const saleOpsForStep = await prisma.operation.findMany({ where: { idempotencyKey: stepKey } });
    expect(saleOpsForStep.length).toBe(1);
    const visitRows = await prisma.customerVisit.findMany({ where: { id: visitId } });
    expect(visitRows.length).toBe(1);

    const finance = await getFinanceSummary(g.id, s.id);
    expect(finance.reconciliation.matches).toBe(true);
    const finalGame = await prisma.game.findUniqueOrThrow({ where: { id: g.id } });
    expect(finalGame.currentDay).toBe(2);

    // cleanup
    const storeIds = [s.id];
    await prisma.customerVisit.deleteMany({ where: { storeId: { in: storeIds } } });
    await prisma.saleItem.deleteMany({ where: { sale: { storeId: { in: storeIds } } } });
    await prisma.ownerWithdrawal.deleteMany({ where: { gameId: g.id } });
    await prisma.expense.deleteMany({ where: { operation: { gameId: g.id } } });
    await prisma.sale.deleteMany({ where: { storeId: { in: storeIds } } });
    await prisma.operation.deleteMany({ where: { gameId: g.id } });
    await prisma.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
    await prisma.gameEvent.deleteMany({ where: { gameId: g.id } });
    await prisma.customer.deleteMany({ where: { gameId: g.id } });
    await prisma.store.deleteMany({ where: { id: s.id } });
    await prisma.game.deleteMany({ where: { id: g.id } });
  });
});
