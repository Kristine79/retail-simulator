import "dotenv/config";
import "./helpers/db-guard.js";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient, OperationType, GameStage, StoreType } from "@prisma/client";
import { resetGameData } from "../prisma/seed.js";

const prisma = new PrismaClient();

async function createIsolatedGame(name: string) {
  const game = await prisma.game.create({ data: { name, currentStage: GameStage.KIOSK, balance: 12345n, initialBalance: 12345n } });
  const store = await prisma.store.create({ data: { gameId: game.id, name: `${name} store`, type: StoreType.KIOSK, stage: GameStage.KIOSK } });
  await prisma.operation.create({ data: { gameId: game.id, storeId: store.id, type: OperationType.OPENING_BALANCE, amount: 12345n, balanceBefore: 0n, balanceAfter: 12345n, description: "opening" } });
  const product = await prisma.product.create({ data: { name: `${name} product`, category: "TEST", purchasePrice: 100n, sellingPrice: 200n } });
  await prisma.inventory.create({ data: { storeId: store.id, productId: product.id, quantity: 7, averageCost: 100n } });
  await prisma.customer.create({ data: { gameId: game.id, name: `${name} customer`, archetype: "test", avatar: "🙂" } });
  return { gameId: game.id, storeId: store.id, productId: product.id };
}

async function cleanupGame(gameId: string) {
  const stores = await prisma.store.findMany({ where: { gameId }, select: { id: true } });
  const storeIds = stores.map(s => s.id);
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

describe("scoped reset", () => {
  const createdGames: string[] = [];
  const createdProducts: string[] = [];

  afterAll(async () => {
    for (const id of createdGames) await cleanupGame(id);
    if (createdProducts.length) await prisma.product.deleteMany({ where: { id: { in: createdProducts } } });
    await prisma.$disconnect();
  });

  it("resets only target game and does not affect other game", async () => {
    const g1 = await createIsolatedGame("RESET_A");
    const g2 = await createIsolatedGame("RESET_B");
    createdGames.push(g1.gameId, g2.gameId);
    createdProducts.push(g1.productId, g2.productId);

    // mutate game2 so we can detect unintended changes
    await prisma.game.update({ where: { id: g2.gameId }, data: { balance: 777n, currentDay: 5 } });
    await prisma.operation.create({ data: { gameId: g2.gameId, storeId: g2.storeId, type: OperationType.OPERATING_EXPENSE, amount: 10n, balanceBefore: 12345n, balanceAfter: 12335n, description: "marker op" } });
    await prisma.game.update({ where: { id: g1.gameId }, data: { currentDay: 3 } });

    const g2Before = await prisma.game.findUniqueOrThrow({ where: { id: g2.gameId } });
    const g2OpsBefore = await prisma.operation.count({ where: { gameId: g2.gameId } });
    const g2InvBefore = await prisma.inventory.findMany({ where: { store: { gameId: g2.gameId } } });
    const g2CustBefore = await prisma.customer.count({ where: { gameId: g2.gameId } });
    const catalogBefore = await prisma.product.findMany({ orderBy: { id: "asc" } });

    await resetGameData(prisma, g1.gameId, "RESET_A");
    const catalogAfter = await prisma.product.findMany({ orderBy: { id: "asc" } });
    const catalogAfterById = new Map(catalogAfter.map((p) => [p.id, p]));
    for (const product of catalogBefore) {
      expect(catalogAfterById.get(product.id)).toEqual(product);
    }

    // game1 reset to initial state
    const g1After = await prisma.game.findUniqueOrThrow({ where: { id: g1.gameId } });
    expect(g1After.balance).toBe(5000000n);
    expect(g1After.initialBalance).toBe(5000000n);
    expect(g1After.currentDay).toBe(0);
    const g1Ops = await prisma.operation.findMany({ where: { gameId: g1.gameId } });
    expect(g1Ops.some(o => o.type === OperationType.OPENING_BALANCE)).toBe(true);
    expect(g1Ops.some(o => o.type === OperationType.INITIAL_STOCK)).toBe(true);
    expect(g1Ops.every(o => o.gameDay === 0)).toBe(true);

    // game2 unchanged
    const g2After = await prisma.game.findUniqueOrThrow({ where: { id: g2.gameId } });
    const g2OpsAfter = await prisma.operation.count({ where: { gameId: g2.gameId } });
    const g2InvAfter = await prisma.inventory.findMany({ where: { store: { gameId: g2.gameId } } });
    const g2CustAfter = await prisma.customer.count({ where: { gameId: g2.gameId } });

    expect(g2After.balance).toBe(g2Before.balance);
    expect(g2After.currentDay).toBe(g2Before.currentDay);
    expect(g2After.name).toBe(g2Before.name);
    expect(g2OpsAfter).toBe(g2OpsBefore);
    expect(g2CustAfter).toBe(g2CustBefore);
    expect(g2InvAfter.map(i => ({ productId: i.productId, qty: i.quantity, avg: i.averageCost.toString() })))
      .toEqual(g2InvBefore.map(i => ({ productId: i.productId, qty: i.quantity, avg: i.averageCost.toString() })));
  });
});
