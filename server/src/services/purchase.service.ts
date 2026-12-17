import { OperationType, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { calcWac, multiplyMoney, parseMoneyToKopecks } from "../utils/money.js";
import { isIdempotencyConflict } from "../utils/prisma-errors.js";
import { INTERACTIVE_TX_OPTIONS } from "../utils/db-tx.js";

export interface PurchaseItemInput {
  productId: string;
  quantity: number;
  unitCost?: string | number | bigint;
}

export interface CreatePurchaseInput {
  gameId: string;
  storeId: string;
  items: PurchaseItemInput[];
  supplier?: string;
  idempotencyKey?: string;
  operationType?: OperationType;
  source?: "MANUAL" | "AUTOMATION";
}

type PreparedPurchaseItem = { productId: string; quantity: number; unitCost: bigint; totalCost: bigint; name: string };

async function findExistingByIdempotencyKey(key: string) {
  return prisma.operation.findUnique({
    where: { idempotencyKey: key },
    include: { purchase: { include: { items: { include: { product: true } } } } },
  });
}

function normalizePurchasePayload(input: CreatePurchaseInput) {
  return {
    gameId: input.gameId,
    storeId: input.storeId,
    operationType: input.operationType ?? OperationType.PURCHASE,
    supplier: input.supplier ?? ((input.operationType ?? OperationType.PURCHASE) === OperationType.AUTOMATION_PURCHASE ? "Автозаказ" : "Основной поставщик"),
    items: input.items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      unitCost: i.unitCost !== undefined ? parseMoneyToKopecks(i.unitCost).toString() : null,
    })),
  };
}

function assertIdempotencyMatch(existing: NonNullable<Awaited<ReturnType<typeof findExistingByIdempotencyKey>>>, input: CreatePurchaseInput, prepared?: PreparedPurchaseItem[]) {
  if (existing.gameId !== input.gameId || existing.storeId !== input.storeId) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другой игры или магазина");
  }
  const expectedType = input.operationType ?? OperationType.PURCHASE;
  if (existing.type !== expectedType) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другого типа операции");
  }
  const meta = (existing.metadata ?? {}) as any;
  const existingItems = Array.isArray(meta.items) ? meta.items : (existing.purchase?.items ?? []).map((i: any) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost?.toString?.() ?? String(i.unitCost) }));
  const requestedItems = prepared
    ? prepared.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: i.unitCost.toString() }))
    : normalizePurchasePayload(input).items;
  const same = existingItems.length === requestedItems.length && requestedItems.every((item, idx) => {
    const ex = existingItems[idx];
    const exUnit = ex?.unitCost?.toString?.() ?? (ex?.unitCost === undefined ? null : String(ex.unitCost));
    const reqUnit = item.unitCost;
    return ex?.productId === item.productId && Number(ex?.quantity) === item.quantity && (reqUnit === null || exUnit === reqUnit);
  });
  if (!same) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован с другим содержимым запроса");
  }
}

export async function createPurchase(input: CreatePurchaseInput) {
  if (!input.gameId || typeof input.gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!input.storeId || typeof input.storeId !== "string") throw new AppError(400, "VALIDATION_ERROR", "storeId обязателен");
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Нужно указать хотя бы один товар для закупки");
  }
  if (input.idempotencyKey !== undefined && (typeof input.idempotencyKey !== "string" || !input.idempotencyKey.trim())) {
    throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key не может быть пустым");
  }

  // Validate payload shape early (including money parsing) before idempotency reuse checks.
  normalizePurchasePayload(input);

  if (input.idempotencyKey) {
    const existing = await findExistingByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      assertIdempotencyMatch(existing, input);
      return { operation: existing, purchase: existing.purchase, idempotent: true };
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const store = await tx.store.findUnique({ where: { id: input.storeId } });
      if (!store || store.gameId !== input.gameId) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");

      const game = await tx.game.findUnique({ where: { id: input.gameId } });
      if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

      const prepared: Array<{ productId: string; quantity: number; unitCost: bigint; totalCost: bigint; name: string }> = [];

      for (const item of input.items) {
        if (!item?.productId || typeof item.productId !== "string") throw new AppError(400, "VALIDATION_ERROR", "productId обязателен");
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
          throw new AppError(400, "VALIDATION_ERROR", "Количество должно быть целым числом больше 0");
        }
        const product = await tx.product.findUnique({ where: { id: item.productId } });
        if (!product || !product.isActive) throw new AppError(404, "PRODUCT_NOT_FOUND", `Товар не найден: ${item.productId}`);

        const unitCost = item.unitCost !== undefined ? parseMoneyToKopecks(item.unitCost) : product.purchasePrice;
        if (unitCost < 0n) throw new AppError(400, "VALIDATION_ERROR", "Закупочная цена не может быть отрицательной");
        const totalCost = multiplyMoney(unitCost, item.quantity);
        prepared.push({ productId: product.id, quantity: item.quantity, unitCost, totalCost, name: product.name });
      }

      const totalAmount = prepared.reduce((acc, i) => acc + i.totalCost, 0n);
      if (game.balance < totalAmount) {
        throw new AppError(400, "INSUFFICIENT_FUNDS", `Недостаточно денег. Нужно ${totalAmount.toString()} коп., доступно ${game.balance.toString()} коп., не хватает ${(totalAmount - game.balance).toString()} коп.`, {
          required: totalAmount.toString(),
          available: game.balance.toString(),
          missing: (totalAmount - game.balance).toString(),
        });
      }

      const balanceBefore = game.balance;
      const balanceAfter = game.balance - totalAmount;

      const operationType = input.operationType ?? OperationType.PURCHASE;
      const supplier = input.supplier ?? (operationType === OperationType.AUTOMATION_PURCHASE ? "Автозаказ" : "Основной поставщик");
      const operation = await tx.operation.create({
        data: {
          gameId: game.id,
          storeId: store.id,
          type: operationType,
          amount: totalAmount,
          balanceBefore,
          balanceAfter,
          gameDay: game.currentDay,
          description: `${operationType === OperationType.AUTOMATION_PURCHASE ? "Автозакупка" : "Закупка"}: ${prepared.map(i => `${i.name} x${i.quantity}`).join(", ")}`,
          idempotencyKey: input.idempotencyKey,
          metadata: {
            supplier,
            source: input.source ?? (operationType === OperationType.AUTOMATION_PURCHASE ? "AUTOMATION" : "MANUAL"),
            items: prepared.map(i => ({ ...i, unitCost: i.unitCost.toString(), totalCost: i.totalCost.toString() })),
          },
        },
      });

      const purchase = await tx.purchase.create({
        data: {
          storeId: store.id,
          operationId: operation.id,
          supplier,
          totalAmount,
          items: {
            create: prepared.map(i => ({
              productId: i.productId,
              quantity: i.quantity,
              unitCost: i.unitCost,
              totalCost: i.totalCost,
            })),
          },
        },
        include: { items: { include: { product: true } } },
      });

      for (const item of prepared) {
        const inv = await tx.inventory.findUnique({ where: { storeId_productId: { storeId: store.id, productId: item.productId } } });
        if (!inv) {
          await tx.inventory.create({ data: { storeId: store.id, productId: item.productId, quantity: item.quantity, averageCost: item.unitCost } });
        } else {
          const newAvg = calcWac(inv.quantity, inv.averageCost, item.quantity, item.unitCost);
          await tx.inventory.update({ where: { id: inv.id }, data: { quantity: inv.quantity + item.quantity, averageCost: newAvg } });
        }
      }

      await tx.game.update({ where: { id: game.id }, data: { balance: balanceAfter } });

      return { operation, purchase, balanceBefore: balanceBefore.toString(), balanceAfter: balanceAfter.toString(), idempotent: false };
    }, { ...INTERACTIVE_TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (err) {
    if (input.idempotencyKey && isIdempotencyConflict(err)) {
      const existing = await findExistingByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        assertIdempotencyMatch(existing, input);
        return { operation: existing, purchase: existing.purchase, idempotent: true };
      }
    }
    throw err;
  }
}
