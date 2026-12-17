import { Prisma, PrismaClient, GameStage, StoreType, OperationType } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
import { pathToFileURL } from "node:url";
import { calcWac } from "../src/utils/money.js";

const INITIAL_BALANCE = 50000n * 100n; // 50 000.00 RUB in kopecks

type SeedProduct = {
  name: string;
  category: string;
  description: string;
  purchasePrice: bigint;
  sellingPrice: bigint;
  initialQty: number;
};

const defaultProducts: SeedProduct[] = [
  { name: "Вода 0.5л", category: "Напитки", description: "Питьевая вода", purchasePrice: 2000n, sellingPrice: 13000n, initialQty: 20 },
  { name: "Хлеб", category: "Еда", description: "Свежий батон", purchasePrice: 2500n, sellingPrice: 15000n, initialQty: 15 },
  { name: "Молоко 1л", category: "Молочка", description: "Молоко 3.2%", purchasePrice: 5500n, sellingPrice: 18000n, initialQty: 12 },
  { name: "Шоколад", category: "Сладости", description: "Молочный шоколад", purchasePrice: 4000n, sellingPrice: 20000n, initialQty: 18 },
  { name: "Кофе баночный", category: "Напитки", description: "Холодный кофе", purchasePrice: 7000n, sellingPrice: 25000n, initialQty: 10 },
  { name: "Чипсы", category: "Снеки", description: "Картофельные чипсы", purchasePrice: 4500n, sellingPrice: 16000n, initialQty: 14 },
];

const defaultCustomers = [
  { name: "Аня", archetype: "student", avatar: "🧑‍🎓", preferences: { categories: ["Напитки", "Снеки"] } },
  { name: "Борис", archetype: "worker", avatar: "👷", preferences: { categories: ["Еда", "Напитки"] } },
  { name: "Вика", archetype: "office", avatar: "👩‍💼", preferences: { categories: ["Молочка", "Сладости"] } },
  { name: "Дед Иван", archetype: "senior", avatar: "👴", preferences: { categories: ["Еда", "Молочка"] } },
  { name: "Маша", archetype: "family", avatar: "👩", preferences: { categories: ["Еда", "Молочка", "Сладости"] } },
];

async function ensureProducts(db: Db, syncExisting: boolean) {
  const result: { id: string; name: string; purchasePrice: bigint; sellingPrice: bigint; initialQty: number }[] = [];
  for (const p of defaultProducts) {
    const existing = await db.product.findFirst({ where: { name: p.name } });
    const product = existing
      ? (syncExisting
        ? await db.product.update({ where: { id: existing.id }, data: { category: p.category, description: p.description, purchasePrice: p.purchasePrice, sellingPrice: p.sellingPrice, isActive: true } })
        : existing)
      : await db.product.create({ data: { name: p.name, category: p.category, description: p.description, purchasePrice: p.purchasePrice, sellingPrice: p.sellingPrice } });
    result.push({ id: product.id, name: product.name, purchasePrice: product.purchasePrice, sellingPrice: product.sellingPrice, initialQty: p.initialQty });
  }
  return result;
}

async function createInitialStateForGame(db: Db, gameId: string, name: string, syncExistingProducts = false) {
  await db.game.update({
    where: { id: gameId },
    data: { name, currentStage: GameStage.KIOSK, currentDay: 0, balance: INITIAL_BALANCE, initialBalance: INITIAL_BALANCE },
  });

  const store = await db.store.create({
    data: { gameId, name: "Ларёк у метро", type: StoreType.KIOSK, stage: GameStage.KIOSK, location: "У станции метро", capacity: 120 },
  });

  await db.operation.create({
    data: {
      gameId,
      storeId: store.id,
      type: OperationType.OPENING_BALANCE,
      amount: INITIAL_BALANCE,
      balanceBefore: 0n,
      balanceAfter: INITIAL_BALANCE,
      gameDay: 0,
      description: "Начальный капитал игры",
      metadata: { kind: "opening_balance" },
    },
  });

  const products = await ensureProducts(db, syncExistingProducts);
  for (const p of products) {
    const avgCost = calcWac(0, 0n, p.initialQty, p.purchasePrice);
    await db.inventory.create({ data: { storeId: store.id, productId: p.id, quantity: p.initialQty, averageCost: avgCost } });
    await db.operation.create({
      data: {
        gameId,
        storeId: store.id,
        type: OperationType.INITIAL_STOCK,
        amount: p.purchasePrice * BigInt(p.initialQty),
        balanceBefore: INITIAL_BALANCE,
        balanceAfter: INITIAL_BALANCE,
        gameDay: 0,
        description: `Начальный остаток: ${p.name} (${p.initialQty} шт.)`,
        metadata: { kind: "initial_stock", productId: p.id, productName: p.name, quantity: p.initialQty, unitCost: p.purchasePrice.toString(), totalCost: (p.purchasePrice * BigInt(p.initialQty)).toString(), note: "Стартовый набор. Стоимость учтена в начальных условиях, баланс не списывается повторно." },
      },
    });
  }

  for (const c of defaultCustomers) {
    await db.customer.create({ data: { gameId, ...c } });
  }

  await db.gameEvent.create({ data: { gameId, storeId: store.id, type: "GAME_STARTED", description: "Игра началась. Ларёк открыт, стартовые товары на полке, первые покупатели рядом.", metadata: { stage: "KIOSK" } } });

  return { gameId, storeId: store.id };
}

async function deleteGameData(db: Db, gameId: string) {
  // Scoped deletion: only this game's records
  const stores = await db.store.findMany({ where: { gameId }, select: { id: true } });
  const storeIds = stores.map((s) => s.id);

  await db.automationLog.deleteMany({ where: { rule: { store: { gameId } } } });
  await db.automationRule.deleteMany({ where: { store: { gameId } } });
  await db.adaptationLog.deleteMany({ where: { gameId } });
  await db.adaptationParameter.deleteMany({ where: { gameId } });
  await db.customerVisit.deleteMany({ where: { storeId: { in: storeIds } } });
  await db.saleItem.deleteMany({ where: { sale: { storeId: { in: storeIds } } } });
  await db.purchaseItem.deleteMany({ where: { purchase: { storeId: { in: storeIds } } } });
  await db.ownerWithdrawal.deleteMany({ where: { gameId } });
  await db.expense.deleteMany({ where: { operation: { gameId } } });
  await db.sale.deleteMany({ where: { storeId: { in: storeIds } } });
  await db.purchase.deleteMany({ where: { storeId: { in: storeIds } } });
  await db.operation.deleteMany({ where: { gameId } });
  await db.inventory.deleteMany({ where: { storeId: { in: storeIds } } });
  await db.gameEvent.deleteMany({ where: { gameId } });
  await db.customer.deleteMany({ where: { gameId } });
  await db.store.deleteMany({ where: { gameId } });
  // products are global; do not delete
}

export async function resetGameData(db: PrismaClient, gameId: string, name?: string) {
  const game = await db.game.findUnique({ where: { id: gameId } });
  if (!game) throw new Error("GAME_NOT_FOUND");
  const finalName = name ?? game.name;
  await db.$transaction(async (tx) => {
    await deleteGameData(tx, gameId);
    await createInitialStateForGame(tx, gameId, finalName);
  }, { timeout: 30000 });
  return { gameId };
}

/** Explicit full DB bootstrap for initial setup / CLI only. NOT used by runtime reset endpoint. */
export async function seedInitialDatabase(db: PrismaClient, name = process.env.DEFAULT_GAME_NAME ?? "Моя торговая империя") {
  // Full wipe is allowed ONLY for explicit CLI bootstrap.
  await db.$transaction([
    db.automationLog.deleteMany(),
    db.automationRule.deleteMany(),
    db.adaptationLog.deleteMany(),
    db.adaptationParameter.deleteMany(),
    db.customerVisit.deleteMany(),
    db.saleItem.deleteMany(),
    db.purchaseItem.deleteMany(),
    db.ownerWithdrawal.deleteMany(),
    db.expense.deleteMany(),
    db.sale.deleteMany(),
    db.purchase.deleteMany(),
    db.operation.deleteMany(),
    db.inventory.deleteMany(),
    db.gameEvent.deleteMany(),
    db.customer.deleteMany(),
    db.store.deleteMany(),
    db.game.deleteMany(),
    // keep products to avoid accidental catalog loss; ensureProducts will upsert
  ]);

  const game = await db.game.create({
    data: { name, currentStage: GameStage.KIOSK, balance: INITIAL_BALANCE, initialBalance: INITIAL_BALANCE },
  });
  return createInitialStateForGame(db, game.id, name, true);
}

async function main() {
  const db = new PrismaClient();
  try {
    const result = await seedInitialDatabase(db);
    console.log("Seed completed:", result);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
