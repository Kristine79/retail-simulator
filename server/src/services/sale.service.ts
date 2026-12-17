import { OperationType, Prisma, VisitStatus } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { multiplyMoney, parseMoneyToKopecks } from "../utils/money.js";
import { isIdempotencyConflict } from "../utils/prisma-errors.js";
import { INTERACTIVE_TX_OPTIONS } from "../utils/db-tx.js";
import { runAutomationAfterSale } from "./automation.service.js";

export interface CreateSaleInput {
  gameId: string;
  storeId: string;
  productId: string;
  quantity: number; // requested quantity
  customerVisitId?: string;
  idempotencyKey?: string;
  allowPartial?: boolean; // for customer service flow
}

async function findExistingSale(key: string) {
  return prisma.operation.findUnique({
    where: { idempotencyKey: key },
    include: { sale: { include: { items: { include: { product: true } } } } },
  });
}

function assertSaleIdempotencyMatch(existing: NonNullable<Awaited<ReturnType<typeof findExistingSale>>>, input: CreateSaleInput) {
  if (existing.gameId !== input.gameId || existing.storeId !== input.storeId) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другой игры или магазина");
  }
  if (existing.type !== OperationType.SALE && existing.type !== OperationType.UNMET_DEMAND) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другого типа операции");
  }
  const meta = (existing.metadata ?? {}) as any;
  const existingProductId = meta.productId ?? existing.sale?.items?.[0]?.productId;
  if (existingProductId !== input.productId) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован с другим содержимым запроса");
  }
  if (meta.requestedQty === undefined || Number(meta.requestedQty) !== input.quantity) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован с другим содержимым запроса");
  }
  const existingVisitId = existing.sale?.customerVisitId ?? meta.customerVisitId ?? null;
  if (existingVisitId !== (input.customerVisitId ?? null)) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован с другим содержимым запроса");
  }
  const existingAllowPartial = meta.allowPartial !== undefined ? Boolean(meta.allowPartial) : existing.type === OperationType.UNMET_DEMAND;
  if (existingAllowPartial !== (input.allowPartial === true)) {
    throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован с другим содержимым запроса");
  }
}

async function tryRunAutomationAfterSaleSafe(params: {
  gameId: string;
  storeId: string | null;
  productId: string;
  triggerOperationId: string;
  triggerType: OperationType;
}) {
  if (params.triggerType !== OperationType.SALE) return null;
  if (!params.storeId) return null;
  try {
    return await runAutomationAfterSale({
      gameId: params.gameId,
      storeId: params.storeId,
      productId: params.productId,
      triggerOperationId: params.triggerOperationId,
    });
  } catch (err) {
    // Automation must not cancel an already completed sale. Recovery can happen on next idempotent sale retry/check.
    console.error("[automation] post-sale check failed", {
      triggerOperationId: params.triggerOperationId,
      productId: params.productId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { skipped: true, reason: "AUTOMATION_ERROR" as const };
  }
}

export async function createSale(input: CreateSaleInput) {
  if (!input.gameId || typeof input.gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!input.storeId || typeof input.storeId !== "string") throw new AppError(400, "VALIDATION_ERROR", "storeId обязателен");
  if (!input.productId || typeof input.productId !== "string") throw new AppError(400, "VALIDATION_ERROR", "productId обязателен");
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Количество должно быть целым числом больше 0");
  }
  if (input.idempotencyKey !== undefined && (typeof input.idempotencyKey !== "string" || !input.idempotencyKey.trim())) {
    throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key не может быть пустым");
  }

  if (input.idempotencyKey) {
    const existing = await findExistingSale(input.idempotencyKey);
    if (existing) {
      assertSaleIdempotencyMatch(existing, input);
      const meta = (existing.metadata ?? {}) as any;
      const automation = await tryRunAutomationAfterSaleSafe({
        gameId: existing.gameId,
        storeId: existing.storeId,
        productId: meta.productId ?? input.productId,
        triggerOperationId: existing.id,
        triggerType: existing.type,
      });
      return { operation: existing, sale: existing.sale, idempotent: true, automation };
    }
  }

  try {
  const result = await prisma.$transaction(async (tx) => {
    const store = await tx.store.findUnique({ where: { id: input.storeId } });
    if (!store || store.gameId !== input.gameId) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
    const game = await tx.game.findUnique({ where: { id: input.gameId } });
    if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

    if (input.customerVisitId) {
      const visit = await tx.customerVisit.findUnique({ where: { id: input.customerVisitId }, select: { id: true, storeId: true } });
      if (!visit || visit.storeId !== store.id) {
        throw new AppError(404, "VISIT_NOT_FOUND", "Визит покупателя не найден в этом магазине");
      }
    }

    const product = await tx.product.findUnique({ where: { id: input.productId } });
    if (!product || !product.isActive) throw new AppError(404, "PRODUCT_NOT_FOUND", "Товар не найден");

    const inv = await tx.inventory.findUnique({
      where: { storeId_productId: { storeId: store.id, productId: product.id } },
    });
    const available = inv?.quantity ?? 0;

    const allowPartial = input.allowPartial === true;
    const soldQty = allowPartial ? Math.min(available, input.quantity) : input.quantity;
    const unmetQty = allowPartial ? Math.max(0, input.quantity - available) : 0;

    if (!allowPartial && available < input.quantity) {
      throw new AppError(400, "INSUFFICIENT_STOCK", `Недостаточно товара "${product.name}". Запрошено ${input.quantity}, доступно ${available}.`, {
        requested: input.quantity,
        available,
        missing: input.quantity - available,
      });
    }

    if (allowPartial && available <= 0) {
      // no sale, only unmet demand
      const unmetOp = await tx.operation.create({
        data: {
          gameId: game.id,
          storeId: store.id,
          type: OperationType.UNMET_DEMAND,
          amount: multiplyMoney(product.sellingPrice, input.quantity),
          balanceBefore: game.balance,
          balanceAfter: game.balance,
          gameDay: game.currentDay,
          description: `Упущенный спрос: ${product.name} x${input.quantity} (нет в наличии)`,
          idempotencyKey: input.idempotencyKey,
          metadata: { productId: product.id, productName: product.name, requestedQty: input.quantity, servedQty: 0, unmetQty: input.quantity, allowPartial: true, reason: "out_of_stock", customerVisitId: input.customerVisitId ?? null },
        },
      });

      if (input.customerVisitId) {
        await tx.customerVisit.update({
          where: { id: input.customerVisitId },
          data: { status: VisitStatus.LEFT_UNMET, servedQty: 0, unmetQty: input.quantity, unmetOperationId: unmetOp.id, note: "Товара нет в наличии" },
        });
      }

      await tx.gameEvent.create({
        data: {
          gameId: game.id,
          storeId: store.id,
          type: "UNMET_DEMAND",
          description: `Покупатель ушёл: ${product.name} x${input.quantity} не было в наличии`,
          metadata: { productId: product.id, requestedQty: input.quantity, unmetQty: input.quantity },
        },
      });

      return { operation: unmetOp, sale: null, unmetDemand: { productId: product.id, requestedQty: input.quantity, unmetQty: input.quantity, servedQty: 0 }, idempotent: false };
    }

    // Perform sale for soldQty
    const unitPrice = product.sellingPrice;
    const unitCost = inv?.averageCost ?? product.purchasePrice; // fallback
    const totalAmount = multiplyMoney(unitPrice, soldQty);
    const totalCost = multiplyMoney(unitCost, soldQty);

    const balanceBefore = game.balance;
    const balanceAfter = game.balance + totalAmount;

    const operation = await tx.operation.create({
      data: {
        gameId: game.id,
        storeId: store.id,
        type: OperationType.SALE,
        amount: totalAmount,
        balanceBefore,
        balanceAfter,
        gameDay: game.currentDay,
        description: `Продажа: ${product.name} x${soldQty}` + (unmetQty > 0 ? ` (не удовлетворено: ${unmetQty})` : ""),
        idempotencyKey: input.idempotencyKey,
        metadata: {
          productId: product.id,
          productName: product.name,
          requestedQty: input.quantity,
          soldQty,
          unmetQty,
          allowPartial,
          customerVisitId: input.customerVisitId ?? null,
          unitPrice: unitPrice.toString(),
          unitCost: unitCost.toString(),
          revenue: totalAmount.toString(),
          cogs: totalCost.toString(),
        },
      },
    });

    const sale = await tx.sale.create({
      data: {
        storeId: store.id,
        operationId: operation.id,
        customerVisitId: input.customerVisitId,
        totalAmount,
        totalCost,
        items: {
          create: [{
            productId: product.id,
            quantity: soldQty,
            unitPrice,
            unitCost,
            totalAmount,
            totalCost,
          }],
        },
      },
      include: { items: { include: { product: true } } },
    });

    // decrease inventory
    await tx.inventory.update({
      where: { id: inv!.id },
      data: { quantity: inv!.quantity - soldQty },
    });

    // update balance
    await tx.game.update({ where: { id: game.id }, data: { balance: balanceAfter } });

    let unmetOperationId: string | undefined;
    if (unmetQty > 0) {
      const unmetOp = await tx.operation.create({
        data: {
          gameId: game.id,
          storeId: store.id,
          type: OperationType.UNMET_DEMAND,
          amount: multiplyMoney(product.sellingPrice, unmetQty),
          balanceBefore: balanceAfter,
          balanceAfter: balanceAfter,
          gameDay: game.currentDay,
          description: `Упущенный спрос: ${product.name} x${unmetQty} (не хватило остатка)`,
          metadata: { productId: product.id, productName: product.name, requestedQty: input.quantity, servedQty: soldQty, unmetQty, allowPartial: true, customerVisitId: input.customerVisitId ?? null, reason: "partial_stock", saleOperationId: operation.id },
        },
      });
      unmetOperationId = unmetOp.id;
      await tx.gameEvent.create({
        data: {
          gameId: game.id,
          storeId: store.id,
          type: "UNMET_DEMAND",
          description: `Частично обслужен: ${product.name} продано ${soldQty}, не хватило ${unmetQty}`,
          metadata: { productId: product.id, requestedQty: input.quantity, soldQty, unmetQty },
        },
      });
    }

    if (input.customerVisitId) {
      await tx.customerVisit.update({
        where: { id: input.customerVisitId },
        data: {
          status: unmetQty > 0 ? VisitStatus.PARTIALLY_SERVED : VisitStatus.SERVED,
          servedQty: soldQty,
          unmetQty,
          saleId: sale.id,
          operationId: operation.id,
          unmetOperationId,
          note: unmetQty > 0 ? `Продано ${soldQty}, не хватило ${unmetQty}` : `Продано ${soldQty}`,
        },
      });
    }

    return {
      operation,
      sale,
      unmetDemand: unmetQty > 0 ? { productId: product.id, requestedQty: input.quantity, unmetQty, servedQty: soldQty } : null,
      balanceBefore: balanceBefore.toString(),
      balanceAfter: balanceAfter.toString(),
      idempotent: false,
    };
  }, { ...INTERACTIVE_TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  // Post-sale automation runs after committed sale. It must not cancel the sale.
  if (!result.idempotent && result.sale && result.operation?.type === OperationType.SALE) {
    const automation = await tryRunAutomationAfterSaleSafe({
      gameId: (result.operation as any).gameId,
      storeId: (result.operation as any).storeId,
      productId: input.productId,
      triggerOperationId: (result.operation as any).id,
      triggerType: OperationType.SALE,
    });
    return { ...result, automation };
  }
  return result;
  } catch (err) {
    if (input.idempotencyKey && isIdempotencyConflict(err)) {
      const existing = await findExistingSale(input.idempotencyKey);
      if (existing) {
        assertSaleIdempotencyMatch(existing, input);
        const meta = (existing.metadata ?? {}) as any;
        const automation = await tryRunAutomationAfterSaleSafe({
          gameId: existing.gameId,
          storeId: existing.storeId,
          productId: meta.productId ?? input.productId,
          triggerOperationId: existing.id,
          triggerType: existing.type,
        });
        return { operation: existing, sale: existing.sale, idempotent: true, automation };
      }
    }
    throw err;
  }
}
