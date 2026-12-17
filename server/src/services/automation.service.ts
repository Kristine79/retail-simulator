import { AutomationStatus, OperationType, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { createPurchase } from "./purchase.service.js";

export interface UpsertAutomationRuleInput {
  storeId: string;
  productId: string;
  isEnabled: boolean;
  minimumStock: number;
  orderQuantity: number;
}

export type AutomationSettings = { enabled: boolean; reserveBalanceKopecks: string };
const AUTOMATION_SETTINGS_TYPE = "AUTOMATION_SETTINGS";

function normalizeAutomationSettings(metadata: any): AutomationSettings {
  const reserveRaw = metadata?.reserveBalanceKopecks ?? metadata?.reserveBalance ?? "0";
  let reserve = "0";
  try {
    const n = BigInt(String(reserveRaw));
    reserve = (n < 0n ? 0n : n).toString();
  } catch {
    reserve = "0";
  }
  return {
    enabled: metadata?.enabled !== false,
    reserveBalanceKopecks: reserve,
  };
}

export async function getAutomationSettings(storeId: string, gameId: string): Promise<AutomationSettings> {
  if (!gameId || typeof gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!storeId || typeof storeId !== "string") throw new AppError(400, "VALIDATION_ERROR", "storeId обязателен");
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId }, select: { id: true } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  const event = await prisma.gameEvent.findFirst({
    where: { gameId, storeId, type: AUTOMATION_SETTINGS_TYPE },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return normalizeAutomationSettings((event?.metadata as any) ?? {});
}

export async function upsertAutomationSettings(input: {
  gameId: string;
  storeId: string;
  enabled?: boolean;
  reserveBalanceKopecks?: string;
}): Promise<AutomationSettings> {
  if (!input.gameId || typeof input.gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!input.storeId || typeof input.storeId !== "string") throw new AppError(400, "VALIDATION_ERROR", "storeId обязателен");
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") throw new AppError(400, "VALIDATION_ERROR", "enabled должен быть boolean");
  if (input.reserveBalanceKopecks !== undefined) {
    if (typeof input.reserveBalanceKopecks !== "string" || !/^-?\d+$/.test(input.reserveBalanceKopecks)) {
      throw new AppError(400, "VALIDATION_ERROR", "reserveBalanceKopecks должен быть строкой с целым числом копеек");
    }
    if (BigInt(input.reserveBalanceKopecks) < 0n) throw new AppError(400, "VALIDATION_ERROR", "Резерв не может быть отрицательным");
  }

  const store = await prisma.store.findFirst({ where: { id: input.storeId, gameId: input.gameId }, select: { id: true, name: true } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");

  const current = await getAutomationSettings(input.storeId, input.gameId);
  const next: AutomationSettings = {
    enabled: typeof input.enabled === "boolean" ? input.enabled : current.enabled,
    reserveBalanceKopecks: input.reserveBalanceKopecks !== undefined ? BigInt(input.reserveBalanceKopecks).toString() : current.reserveBalanceKopecks,
  };

  // Append-only settings event: latest event wins (handles multiple settings events safely).
  await prisma.gameEvent.create({
    data: {
      gameId: input.gameId,
      storeId: input.storeId,
      type: AUTOMATION_SETTINGS_TYPE,
      description: `Настройки автозаказа обновлены (${store.name})`,
      metadata: {
        enabled: next.enabled,
        reserveBalanceKopecks: next.reserveBalanceKopecks,
      } as Prisma.InputJsonValue,
    },
  });

  return next;
}

export async function listAutomationRules(storeId: string, gameId: string) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  return prisma.automationRule.findMany({
    where: { storeId },
    include: { product: true, logs: { orderBy: { createdAt: "desc" }, take: 5 } },
    orderBy: [{ product: { name: "asc" } }],
  });
}

function isP2034(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";
}

export async function upsertAutomationRule(input: UpsertAutomationRuleInput & { gameId: string }) {
  if (!input.gameId || typeof input.gameId !== "string") throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  if (!input.storeId || typeof input.storeId !== "string") throw new AppError(400, "VALIDATION_ERROR", "storeId обязателен");
  if (!input.productId || typeof input.productId !== "string") throw new AppError(400, "VALIDATION_ERROR", "productId обязателен");
  if (typeof input.isEnabled !== "boolean") throw new AppError(400, "VALIDATION_ERROR", "isEnabled обязателен");
  if (!Number.isInteger(input.minimumStock) || input.minimumStock < 0) throw new AppError(400, "VALIDATION_ERROR", "minimumStock должен быть целым числом >= 0");
  if (!Number.isInteger(input.orderQuantity) || input.orderQuantity <= 0) throw new AppError(400, "VALIDATION_ERROR", "orderQuantity должен быть целым числом > 0");

  const run = () => prisma.$transaction(async (tx) => {
    const store = await tx.store.findFirst({ where: { id: input.storeId, gameId: input.gameId }, select: { id: true } });
    if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
    const product = await tx.product.findUnique({ where: { id: input.productId }, select: { id: true, isActive: true } });
    if (!product || !product.isActive) throw new AppError(404, "PRODUCT_NOT_FOUND", "Товар не найден");

    const existing = await tx.automationRule.findFirst({ where: { storeId: input.storeId, productId: input.productId } });
    if (existing) {
      return tx.automationRule.update({
        where: { id: existing.id },
        data: { isEnabled: input.isEnabled, minimumStock: input.minimumStock, orderQuantity: input.orderQuantity },
        include: { product: true },
      });
    }

    // Best-effort race protection without schema unique: recheck under serializable tx.
    const dup = await tx.automationRule.findFirst({ where: { storeId: input.storeId, productId: input.productId } });
    if (dup) {
      return tx.automationRule.update({
        where: { id: dup.id },
        data: { isEnabled: input.isEnabled, minimumStock: input.minimumStock, orderQuantity: input.orderQuantity },
        include: { product: true },
      });
    }

    return tx.automationRule.create({
      data: {
        storeId: input.storeId,
        productId: input.productId,
        isEnabled: input.isEnabled,
        minimumStock: input.minimumStock,
        orderQuantity: input.orderQuantity,
      },
      include: { product: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  try {
    return await run();
  } catch (err) {
    if (isP2034(err)) {
      return await run();
    }
    throw err;
  }
}

export async function setAutomationRuleEnabled(ruleId: string, isEnabled: boolean, gameId: string, storeId: string) {
  const rule = await prisma.automationRule.findUnique({ where: { id: ruleId }, include: { store: true } });
  if (!rule || rule.storeId !== storeId || rule.store.gameId !== gameId) throw new AppError(404, "AUTOMATION_RULE_NOT_FOUND", "Правило автозаказа не найдено");
  return prisma.automationRule.update({ where: { id: ruleId }, data: { isEnabled }, include: { product: true } });
}

export async function listAutomationLogs(storeId: string, gameId: string, limit = 20) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  return prisma.automationLog.findMany({
    where: { rule: { storeId } },
    include: { rule: { include: { product: true } }, operation: true },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, limit)),
  });
}

async function findLogByEventKey(ruleId: string, eventKey: string) {
  const logs = await prisma.automationLog.findMany({
    where: { ruleId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return logs.find((l) => (l.metadata as any)?.eventKey === eventKey) ?? null;
}

async function createLogOnce(data: {
  ruleId: string;
  eventKey: string;
  operationId: string | null;
  status: AutomationStatus;
  message: string;
  metadata: Record<string, unknown>;
}) {
  const run = () => prisma.$transaction(async (tx) => {
    const existing = await tx.automationLog.findMany({ where: { ruleId: data.ruleId }, orderBy: { createdAt: "desc" }, take: 50 });
    const found = existing.find((l) => (l.metadata as any)?.eventKey === data.eventKey);
    if (found) return { log: found, created: false as const };
    const log = await tx.automationLog.create({
      data: {
        ruleId: data.ruleId,
        operationId: data.operationId,
        status: data.status,
        message: data.message,
        metadata: data.metadata as Prisma.InputJsonValue,
      },
    });
    return { log, created: true as const };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  try {
    return await run();
  } catch (err) {
    if (isP2034(err)) return await run();
    throw err;
  }
}

export async function runAutomationAfterSale(params: {
  gameId: string;
  storeId: string;
  productId: string;
  triggerOperationId: string;
}) {
  const { gameId, storeId, productId, triggerOperationId } = params;

  // Only for existing SALE trigger (caller enforces, but keep guard).
  const triggerOp = await prisma.operation.findUnique({ where: { id: triggerOperationId }, select: { id: true, type: true, gameId: true, storeId: true } });
  if (!triggerOp || triggerOp.type !== OperationType.SALE || triggerOp.gameId !== gameId || triggerOp.storeId !== storeId) {
    return { skipped: true, reason: "TRIGGER_NOT_SALE" as const };
  }

  const settings = await getAutomationSettings(storeId, gameId);
  if (!settings.enabled) return { skipped: true, reason: "AUTOMATION_DISABLED" as const };

  const rule = await prisma.automationRule.findFirst({ where: { storeId, productId } });
  if (!rule || !rule.isEnabled) return { skipped: true, reason: "NO_ENABLED_RULE" as const };

  const eventKey = `auto:${rule.id}:${triggerOperationId}`;
  const existingLog = await findLogByEventKey(rule.id, eventKey);
  if (existingLog) {
    // Do not create duplicate FAILED log / do not retry endlessly.
    return { skipped: false, idempotent: true, log: existingLog };
  }

  const [inventory, product] = await Promise.all([
    prisma.inventory.findUnique({ where: { storeId_productId: { storeId, productId } } }),
    prisma.product.findUnique({ where: { id: productId } }),
  ]);
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Товар не найден");
  const qty = inventory?.quantity ?? 0;
  if (qty > rule.minimumStock) {
    // No log noise for normal post-sale checks when threshold not reached.
    return { skipped: true, reason: "ABOVE_THRESHOLD" as const };
  }

  // If the purchase already exists (crash after purchase before log), recover log without recharging.
  const existingPurchaseOp = await prisma.operation.findUnique({
    where: { idempotencyKey: eventKey },
    include: { purchase: true },
  });
  if (existingPurchaseOp) {
    const { log } = await createLogOnce({
      ruleId: rule.id,
      eventKey,
      operationId: existingPurchaseOp.id,
      status: AutomationStatus.SUCCESS,
      message: `Автозаказ восстановлен: ${product.name} x${rule.orderQuantity}`,
      metadata: {
        eventKey,
        triggerOperationId,
        gameId,
        storeId,
        productId,
        productName: product.name,
        quantity: rule.orderQuantity,
        recovered: true,
      },
    });
    return { skipped: false, recovered: true, log, operation: existingPurchaseOp };
  }


  // Reserve balance guard (server-side). Do not trust client.
  const reserve = BigInt(settings.reserveBalanceKopecks || "0");
  const unitCost = (inventory?.averageCost && inventory.averageCost > 0n) ? inventory.averageCost : product.purchasePrice;
  const estimatedCost = unitCost * BigInt(rule.orderQuantity);
  const game = await prisma.game.findUnique({ where: { id: gameId }, select: { balance: true } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");
  if (game.balance - estimatedCost < reserve) {
    const { log } = await createLogOnce({
      ruleId: rule.id,
      eventKey,
      operationId: null,
      status: AutomationStatus.FAILED,
      message: `Автозаказ пропущен: резерв баланса для ${product.name} x${rule.orderQuantity}`,
      metadata: {
        eventKey,
        triggerOperationId,
        gameId,
        storeId,
        productId,
        productName: product.name,
        quantity: rule.orderQuantity,
        reason: "RESERVE_PROTECTED",
        reserveBalanceKopecks: reserve.toString(),
        required: estimatedCost.toString(),
        available: game.balance.toString(),
      },
    });
    return { skipped: false, failed: true, log };
  }
  try {
    const purchaseResult = await createPurchase({
      gameId,
      storeId,
      items: [{ productId, quantity: rule.orderQuantity }],
      supplier: "Автозаказ",
      idempotencyKey: eventKey,
      operationType: OperationType.AUTOMATION_PURCHASE,
      source: "AUTOMATION",
    });

    const afterInventory = await prisma.inventory.findUnique({ where: { storeId_productId: { storeId, productId } } });
    const { log } = await createLogOnce({
      ruleId: rule.id,
      eventKey,
      operationId: (purchaseResult.operation as any).id,
      status: AutomationStatus.SUCCESS,
      message: `Автозаказ выполнен: ${product.name} x${rule.orderQuantity}`,
      metadata: {
        eventKey,
        triggerOperationId,
        gameId,
        storeId,
        productId,
        productName: product.name,
        quantity: rule.orderQuantity,
        totalAmount: (purchaseResult.operation as any).amount?.toString?.() ?? undefined,
        balanceAfter: (purchaseResult as any).balanceAfter,
        stockAfter: afterInventory?.quantity,
        idempotentPurchase: (purchaseResult as any).idempotent ?? false,
      },
    });
    return { skipped: false, log, purchase: purchaseResult };
  } catch (err: any) {
    if (err?.code === "INSUFFICIENT_FUNDS") {
      // Do not retry endlessly: record FAILED once per eventKey.
      const { log } = await createLogOnce({
        ruleId: rule.id,
        eventKey,
        operationId: null,
        status: AutomationStatus.FAILED,
        message: `Автозаказ не выполнен: недостаточно денег для ${product.name} x${rule.orderQuantity}`,
        metadata: {
          eventKey,
          triggerOperationId,
          gameId,
          storeId,
          productId,
          productName: product.name,
          quantity: rule.orderQuantity,
          reason: "INSUFFICIENT_FUNDS",
          required: err?.details?.required,
          available: err?.details?.available,
          missing: err?.details?.missing,
        },
      });
      return { skipped: false, failed: true, log };
    }
    throw err;
  }
}
