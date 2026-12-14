import "dotenv/config";
import { PrismaClient, GameStage, StoreType, OperationType, VisitStatus } from "@prisma/client";
import { calcWac } from "../src/utils/money.js";

const prisma = new PrismaClient();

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

export async function seedNewGame(name = process.env.DEFAULT_GAME_NAME ?? "Моя торговая империя") {
  // Clean existing data (for reset/seed) in FK-safe order
  await prisma.$transaction([
    prisma.automationLog.deleteMany(),
    prisma.automationRule.deleteMany(),
    prisma.adaptationLog.deleteMany(),
    prisma.adaptationParameter.deleteMany(),
    prisma.customerVisit.deleteMany(),
    prisma.saleItem.deleteMany(),
    prisma.purchaseItem.deleteMany(),
    prisma.ownerWithdrawal.deleteMany(),
    prisma.expense.deleteMany(),
    prisma.sale.deleteMany(),
    prisma.purchase.deleteMany(),
    prisma.operation.deleteMany(),
    prisma.inventory.deleteMany(),
    prisma.gameEvent.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.product.deleteMany(),
    prisma.store.deleteMany(),
    prisma.game.deleteMany(),
  ]);

  const game = await prisma.game.create({
    data: {
      name,
      currentStage: GameStage.KIOSK,
      balance: INITIAL_BALANCE,
      initialBalance: INITIAL_BALANCE,
    },
  });

  const store = await prisma.store.create({
    data: {
      gameId: game.id,
      name: "Ларёк у метро",
      type: StoreType.KIOSK,
      stage: GameStage.KIOSK,
      location: "У станции метро",
      capacity: 120,
    },
  });

  // Opening balance operation (ledger anchor)
  await prisma.operation.create({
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

  // Products + initial stock
  for (const p of products) {
    const product = await prisma.product.create({
      data: {
        name: p.name,
        category: p.category,
        description: p.description,
        purchasePrice: p.purchasePrice,
        sellingPrice: p.sellingPrice,
      },
    });

    const avgCost = calcWac(0, 0n, p.initialQty, p.purchasePrice);
    await prisma.inventory.create({
      data: {
        storeId: store.id,
        productId: product.id,
        quantity: p.initialQty,
        averageCost: avgCost,
      },
    });

    await prisma.operation.create({
      data: {
        gameId: game.id,
        storeId: store.id,
        type: OperationType.INITIAL_STOCK,
        amount: p.purchasePrice * BigInt(p.initialQty),
        balanceBefore: INITIAL_BALANCE,
        balanceAfter: INITIAL_BALANCE, // initial stock does not deduct balance (starter kit)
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
    await prisma.customer.create({
      data: { gameId: game.id, ...c },
    });
  }

  await prisma.gameEvent.create({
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
  const result = await seedNewGame();
  console.log("Seed completed:", result);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
