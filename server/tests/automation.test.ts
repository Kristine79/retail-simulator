import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AutomationStatus, OperationType, PrismaClient, VisitStatus } from "@prisma/client";
import { createSale } from "../src/services/sale.service.js";
import { upsertAutomationRule, runAutomationAfterSale } from "../src/services/automation.service.js";
import { simulateDays } from "../src/services/simulation.service.js";
import { getFinanceSummary } from "../src/services/finance.service.js";
import { createPurchase } from "../src/services/purchase.service.js";

const prisma = new PrismaClient();
const RUN = Date.now().toString(36);

let gameId = ""; let storeId = ""; let p1 = ""; let p2 = ""; let customerId = "";

async function cleanup() {
  if (!gameId) return;
  const stores = await prisma.store.findMany({ where: { gameId }, select: { id: true } });
  const storeIds = stores.map(s => s.id);
  await prisma.automationLog.deleteMany({ where: { rule: { store: { gameId } } } });
  await prisma.automationRule.deleteMany({ where: { store: { gameId } } });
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
  await prisma.product.deleteMany({ where: { id: { in: [p1,p2].filter(Boolean) } } });
}

beforeAll(async () => {
  const game = await prisma.game.create({ data: { name: "TEST_AUTO", currentStage: "KIOSK", currentDay: 0, balance: 10000n, initialBalance: 10000n } });
  gameId = game.id;
  const store = await prisma.store.create({ data: { gameId, name: "Auto Store", type: "KIOSK", stage: "KIOSK" } });
  storeId = store.id;
  await prisma.operation.create({ data: { gameId, storeId, type: OperationType.OPENING_BALANCE, amount: 10000n, balanceBefore: 0n, balanceAfter: 10000n, gameDay: 0, description: "opening" } });
  const a = await prisma.product.create({ data: { name: `AUTO_A_${RUN}`, category: "TEST", purchasePrice: 1000n, sellingPrice: 2000n } });
  const b = await prisma.product.create({ data: { name: `AUTO_B_${RUN}`, category: "TEST", purchasePrice: 5000n, sellingPrice: 9000n } });
  p1 = a.id; p2 = b.id;
  await prisma.inventory.create({ data: { storeId, productId: p1, quantity: 2, averageCost: 1000n } });
  await prisma.inventory.create({ data: { storeId, productId: p2, quantity: 1, averageCost: 5000n } });
  const c = await prisma.customer.create({ data: { gameId, name: "Cust", archetype: "student", avatar: "A" } });
  customerId = c.id;
});

afterAll(async () => { await cleanup(); await prisma.$disconnect(); });

describe("P1.1c automation", () => {
  it("upserts single rule per store+product (no duplicate active rules)", async () => {
    const r1 = await upsertAutomationRule({ gameId, storeId, productId: p1, isEnabled: true, minimumStock: 1, orderQuantity: 3 });
    const r2 = await upsertAutomationRule({ gameId, storeId, productId: p1, isEnabled: true, minimumStock: 2, orderQuantity: 4 });
    expect(r2.id).toBe(r1.id);
    const rules = await prisma.automationRule.findMany({ where: { storeId, productId: p1 } });
    expect(rules).toHaveLength(1);
    expect(rules[0].minimumStock).toBe(2);
    expect(rules[0].orderQuantity).toBe(4);
  });

  it("triggers auto-purchase after sale when threshold reached and logs SUCCESS", { timeout: 60000 }, async () => {
    await prisma.inventory.update({ where: { storeId_productId: { storeId, productId: p1 } }, data: { quantity: 2 } });
    await prisma.game.update({ where: { id: gameId }, data: { balance: 10000n } });
    await upsertAutomationRule({ gameId, storeId, productId: p1, isEnabled: true, minimumStock: 1, orderQuantity: 2 });

    const res: any = await createSale({ gameId, storeId, productId: p1, quantity: 1, allowPartial: true, idempotencyKey: `auto-sale-1-${RUN}` });
    expect(res.sale).toBeTruthy();

    const inv = await prisma.inventory.findUniqueOrThrow({ where: { storeId_productId: { storeId, productId: p1 } } });
    // sold 1 (2->1) then auto purchased 2 => 3
    expect(inv.quantity).toBe(3);

    const autoOp = await prisma.operation.findFirst({ where: { gameId, type: OperationType.AUTOMATION_PURCHASE } });
    expect(autoOp).toBeTruthy();
    expect(autoOp?.amount).toBe(2000n); // 2 * 1000

    const logs = await prisma.automationLog.findMany({ where: { rule: { storeId, productId: p1 } }, orderBy: { createdAt: "desc" } });
    expect(logs.some(l => l.status === AutomationStatus.SUCCESS && (l.metadata as any)?.eventKey?.includes((res.operation as any).id))).toBe(true);

    const finance = await getFinanceSummary(gameId, storeId);
    expect(finance.reconciliation.matches).toBe(true);
  });

  it("does not duplicate automation on repeated idempotent sale request (same key)", { timeout: 60000 }, async () => {
    const beforeAuto = await prisma.operation.count({ where: { gameId, type: OperationType.AUTOMATION_PURCHASE } });
    const beforeLogs = await prisma.automationLog.count({ where: { rule: { storeId, productId: p1 } } });

    const res: any = await createSale({ gameId, storeId, productId: p1, quantity: 1, allowPartial: true, idempotencyKey: `auto-sale-1-${RUN}` });
    expect(res.idempotent).toBe(true);

    const afterAuto = await prisma.operation.count({ where: { gameId, type: OperationType.AUTOMATION_PURCHASE } });
    const afterLogs = await prisma.automationLog.count({ where: { rule: { storeId, productId: p1 } } });
    expect(afterAuto).toBe(beforeAuto);
    // no duplicate log for same eventKey
    const saleOpId = (res.operation as any).id;
    const rule = await prisma.automationRule.findFirstOrThrow({ where: { storeId, productId: p1 } });
    const logsForEvent = (await prisma.automationLog.findMany({ where: { ruleId: rule.id } }))
      .filter(l => (l.metadata as any)?.eventKey === `auto:${rule.id}:${saleOpId}`);
    expect(logsForEvent.length).toBe(1);

    const finance = await getFinanceSummary(gameId, storeId);
    expect(finance.reconciliation.matches).toBe(true);
  });

  it("records FAILED once when funds are insufficient and does not break sale / does not retry endlessly", { timeout: 60000 }, async () => {
    // isolated game: balance 1000, sale gives +9000 => 10000, but auto-purchase needs 3*5000=15000
    const g = await prisma.game.create({ data: { name: "TEST_AUTO_NOFUNDS", currentStage: "KIOSK", currentDay: 0, balance: 1000n, initialBalance: 1000n } });
    const s = await prisma.store.create({ data: { gameId: g.id, name: "S", type: "KIOSK", stage: "KIOSK" } });
    await prisma.operation.create({ data: { gameId: g.id, storeId: s.id, type: OperationType.OPENING_BALANCE, amount: 1000n, balanceBefore: 0n, balanceAfter: 1000n, gameDay: 0, description: "opening" } });
    const prod = await prisma.product.create({ data: { name: `AUTO_NOFUNDS_${RUN}`, category: "TEST", purchasePrice: 5000n, sellingPrice: 9000n } });
    await prisma.inventory.create({ data: { storeId: s.id, productId: prod.id, quantity: 1, averageCost: 5000n } });
    const rule = await prisma.automationRule.create({ data: { storeId: s.id, productId: prod.id, isEnabled: true, minimumStock: 1, orderQuantity: 3 } });

    const beforeBalance = (await prisma.game.findUniqueOrThrow({ where: { id: g.id } })).balance;
    const res: any = await createSale({ gameId: g.id, storeId: s.id, productId: prod.id, quantity: 1, allowPartial: true, idempotencyKey: `auto-sale-nofunds-${RUN}` });
    expect(res.sale).toBeTruthy(); // sale completed
    const afterSale = await prisma.game.findUniqueOrThrow({ where: { id: g.id } });
    // balance increased by sale revenue (9000) only, no purchase deduction
    expect(afterSale.balance).toBe(beforeBalance + 9000n);

    const logs1 = (await prisma.automationLog.findMany({ where: { ruleId: rule.id }, orderBy: { createdAt: "desc" } }))
      .filter(l => (l.metadata as any)?.triggerOperationId === (res.operation as any).id);
    expect(logs1).toHaveLength(1);
    expect(logs1[0].status).toBe(AutomationStatus.FAILED);
    expect((logs1[0].metadata as any)?.reason).toBe("INSUFFICIENT_FUNDS");

    // repeat same sale idempotent request - should not create another FAILED log / no retry loop
    const res2: any = await createSale({ gameId: g.id, storeId: s.id, productId: prod.id, quantity: 1, allowPartial: true, idempotencyKey: `auto-sale-nofunds-${RUN}` });
    expect(res2.idempotent).toBe(true);
    const logs2 = (await prisma.automationLog.findMany({ where: { ruleId: rule.id } }))
      .filter(l => (l.metadata as any)?.triggerOperationId === (res.operation as any).id);
    expect(logs2).toHaveLength(1);

    const finance = await getFinanceSummary(g.id, s.id);
    expect(finance.reconciliation.matches).toBe(true);

    // cleanup isolated
    await prisma.automationLog.deleteMany({ where: { ruleId: rule.id } });
    await prisma.automationRule.deleteMany({ where: { id: rule.id } });
    await prisma.customerVisit.deleteMany({ where: { storeId: s.id } });
    await prisma.saleItem.deleteMany({ where: { sale: { storeId: s.id } } });
    await prisma.purchaseItem.deleteMany({ where: { purchase: { storeId: s.id } } });
    await prisma.sale.deleteMany({ where: { storeId: s.id } });
    await prisma.purchase.deleteMany({ where: { storeId: s.id } });
    await prisma.operation.deleteMany({ where: { gameId: g.id } });
    await prisma.inventory.deleteMany({ where: { storeId: s.id } });
    await prisma.gameEvent.deleteMany({ where: { gameId: g.id } });
    await prisma.customer.deleteMany({ where: { gameId: g.id } });
    await prisma.store.deleteMany({ where: { id: s.id } });
    await prisma.game.deleteMany({ where: { id: g.id } });
    await prisma.product.deleteMany({ where: { id: prod.id } });
  });

  it("recovers missing AutomationLog when purchase already exists for eventKey (crash after purchase)", { timeout: 60000 }, async () => {
    // setup fresh product state
    await prisma.inventory.update({ where: { storeId_productId: { storeId, productId: p1 } }, data: { quantity: 5, averageCost: 1000n } });
    await prisma.game.update({ where: { id: gameId }, data: { balance: 50000n } });
    const rule = await upsertAutomationRule({ gameId, storeId, productId: p1, isEnabled: true, minimumStock: 10, orderQuantity: 2 });

    // create a real SALE operation as trigger
    const saleRes: any = await createSale({ gameId, storeId, productId: p1, quantity: 1, allowPartial: true, idempotencyKey: `auto-recover-sale-${RUN}` });
    const triggerOperationId = (saleRes.operation as any).id;
    const eventKey = `auto:${rule.id}:${triggerOperationId}`;

    // simulate crash: remove auto log for this event, but keep purchase/operation created by automation
    await prisma.automationLog.deleteMany({ where: { ruleId: rule.id, metadata: { path: ["eventKey"], equals: eventKey } } });
    const existingPurchaseOp = await prisma.operation.findUnique({ where: { idempotencyKey: eventKey } });
    expect(existingPurchaseOp).toBeTruthy();
    const balanceBefore = (await prisma.game.findUniqueOrThrow({ where: { id: gameId } })).balance;
    const opCountBefore = await prisma.operation.count({ where: { idempotencyKey: eventKey } });

    // run automation again (as idempotent sale retry/recovery would)
    const result: any = await runAutomationAfterSale({ gameId, storeId, productId: p1, triggerOperationId });
    expect(result.recovered).toBe(true);
    expect(result.log?.status).toBe(AutomationStatus.SUCCESS);
    expect(result.log?.operationId).toBe(existingPurchaseOp!.id);

    const balanceAfter = (await prisma.game.findUniqueOrThrow({ where: { id: gameId } })).balance;
    const opCountAfter = await prisma.operation.count({ where: { idempotencyKey: eventKey } });
    expect(balanceAfter).toBe(balanceBefore); // no double charge
    expect(opCountAfter).toBe(opCountBefore);

    const logs = (await prisma.automationLog.findMany({ where: { ruleId: rule.id } }))
      .filter(l => (l.metadata as any)?.eventKey === eventKey);
    expect(logs).toHaveLength(1);
  });

  it("works in simulation and keeps reconciliation", { timeout: 120000 }, async () => {
    // isolated sim game
    const g = await prisma.game.create({ data: { name: "TEST_AUTO_SIM", currentStage: "KIOSK", currentDay: 0, balance: 20000n, initialBalance: 20000n } });
    const s = await prisma.store.create({ data: { gameId: g.id, name: "S", type: "KIOSK", stage: "KIOSK" } });
    await prisma.operation.create({ data: { gameId: g.id, storeId: s.id, type: OperationType.OPENING_BALANCE, amount: 20000n, balanceBefore: 0n, balanceAfter: 20000n, gameDay: 0, description: "opening" } });
    const prod = await prisma.product.create({ data: { name: `AUTO_SIM_${RUN}`, category: "TEST", purchasePrice: 500n, sellingPrice: 1000n } });
    await prisma.inventory.create({ data: { storeId: s.id, productId: prod.id, quantity: 3, averageCost: 500n } });
    await prisma.customer.create({ data: { gameId: g.id, name: "C1", archetype: "student", avatar: "A" } });
    await prisma.automationRule.create({ data: { storeId: s.id, productId: prod.id, isEnabled: true, minimumStock: 2, orderQuantity: 2 } });

    const sim = await simulateDays({ gameId: g.id, storeId: s.id, days: 2, customersPerDay: 2, seed: "auto-sim", idempotencyKey: `auto-sim-${RUN}` });
    expect(sim.endDay).toBe(2);

    const finance = await getFinanceSummary(g.id, s.id);
    expect(finance.reconciliation.matches).toBe(true);

    // cleanup isolated
    await prisma.automationLog.deleteMany({ where: { rule: { store: { gameId: g.id } } } });
    await prisma.automationRule.deleteMany({ where: { store: { gameId: g.id } } });
    await prisma.customerVisit.deleteMany({ where: { storeId: s.id } });
    await prisma.saleItem.deleteMany({ where: { sale: { storeId: s.id } } });
    await prisma.purchaseItem.deleteMany({ where: { purchase: { storeId: s.id } } });
    await prisma.sale.deleteMany({ where: { storeId: s.id } });
    await prisma.purchase.deleteMany({ where: { storeId: s.id } });
    await prisma.operation.deleteMany({ where: { gameId: g.id } });
    await prisma.inventory.deleteMany({ where: { storeId: s.id } });
    await prisma.gameEvent.deleteMany({ where: { gameId: g.id } });
    await prisma.customer.deleteMany({ where: { gameId: g.id } });
    await prisma.store.deleteMany({ where: { id: s.id } });
    await prisma.game.deleteMany({ where: { id: g.id } });
    await prisma.product.deleteMany({ where: { id: prod.id } });
  });
});
