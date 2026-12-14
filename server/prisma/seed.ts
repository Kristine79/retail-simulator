import { PrismaClient, GameStage, StoreType, OperationType } from "@prisma/client";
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

const products: SeedProduct[] = [
  { name: "Вода 0.5л", category: "Напитки", description: "Питьевая вода", purchasePrice: 2000n, sellingPrice: 3500n, initialQty: 20 },
  { name: "Хлеб", category: "Еда", description: "Свежий батон", purchasePrice: 2500n, sellingPrice: 4500n, initialQty: 15 },
  { name: "Молоко 1л", category: "Молочка", description: "Молоко 3.2%", purchasePrice: 5500n, sellingPrice: 8500n, initialQty: 12 },
  { name: "Шоколад", category: "Сладости", description: "Молочный шоколад", purchasePrice: 4000n, sellingPrice: 7000n, initialQty: 18 },
  { name: "Кофе баночный", category: "Напитки", description: "Холодный кофе", purchasePrice: 7000n, sellingPrice: 12000n, initialQty: 10 },
  { name: "Чипсы", category: "Снеки", description: "Картофельные чипсы", purchasePrice: 4500n, sellingPrice: 8000n, initialQty: 14 },
];

const customers = [
  { name: "Аня", archetype: "student", avatar: "🧑‍🎓", preferences: { categories: ["Напитки", "Снеки"] } },
  { name: "Борис", archetype: "worker", avatar: "👷", preferences: { categories: ["Еда", "Напитки"] } },
  { name: "Вика", archetype: "office", avatar: "👩‍💼", preferences: { categories: ["Молочка", "Сладости"] } },
  { name: "Дед Иван", archetype: "senior", avatar: "👴", preferences: { categories: ["Еда", "Молочка"] } },
  { name: "Маша", archetype: "family", avatar: "👩", preferences: { categories: ["Еда", "Молочка", "Сладости"] } },
];

export async function seedNewGame(
  db: PrismaClient,
  name = process.env.DEFAULT_GAME_NAME ?? "Моя торговая империя",
) {
  // Clean existing data (for reset/seed) in FK-safe order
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
    db.product.deleteMany(),
    db.store.deleteMany(),
    db.game.deleteMany(),
  ]);

  const game = await db.game.create({
    data: {
      name,
      currentStage: GameStage.KIOSK,
      balance: INITIAL_BALANCE,
      initialBalance: INITIAL_BALANCE,
    },
  });

  const store = await db.store.create({
    data: {
      gameId: game.id,
      name: "Ларёк у метро",
      type: StoreType.KIOSK,
      stage: GameStage.KIOSK,
      location: "У станции метро",
      capacity: 120,
    },
  });

  await db.operation.create({
    data: {
      gameId: game.id,
      storeId: store.id,
      type: OperationType.OPENING_BALANCE,
      amount: INITIAL_BALANCE,
      balanceBefore: 0n,
      balanceAfter: INITIAL_BALANCE,
      description: "Начальный капитал игры",
      metadata: { kind: "opening_balance" },
    },
  });

  for (const p of products) {
    const product = await db.product.create({
      data: {
        name: p.name,
        category: p.category,
        description: p.description,
        purchasePrice: p.purchasePrice,
        sellingPrice: p.sellingPrice,
      },
    });

    const avgCost = calcWac(0, 0n, p.initialQty, p.purchasePrice);
    await db.inventory.create({
      data: {
        storeId: store.id,
        productId: product.id,
        quantity: p.initialQty,
        averageCost: avgCost,
      },
    });

    await db.operation.create({
      data: {
        gameId: game.id,
        storeId: store.id,
        type: OperationType.INITIAL_STOCK,
        amount: p.purchasePrice * BigInt(p.initialQty),
        balanceBefore: INITIAL_BALANCE,
        balanceAfter: INITIAL_BALANCE,
        description: `Начальный остаток: ${p.name} (${p.initialQty} шт.)`,
        metadata: {
          kind: "initial_stock",
          productId: product.id,
          productName: p.name,
          quantity: p.initialQty,
          unitCost: p.purchasePrice.toString(),
          totalCost: (p.purchasePrice * BigInt(p.initialQty)).toString(),
          note: "Стартовый набор. Стоимость учтена в начальных условиях, баланс не списывается повторно.",
        },
      },
    });
  }

  for (const c of customers) {
    await db.customer.create({ data: { gameId: game.id, ...c } });
  }

  await db.gameEvent.create({
    data: {
      gameId: game.id,
      storeId: store.id,
      type: "GAME_STARTED",
      description: "Игра началась. Ларёк открыт, стартовые товары на полке, первые покупатели рядом.",
      metadata: { stage: "KIOSK" },
    },
  });

  return { gameId: game.id, storeId: store.id };
}

async function main() {
  const db = new PrismaClient();
  try {
    const result = await seedNewGame(db);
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
