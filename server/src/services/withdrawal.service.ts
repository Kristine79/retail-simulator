import { OperationType, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { parseMoneyToKopecks } from "../utils/money.js";
import { isIdempotencyConflict } from "../utils/prisma-errors.js";

export interface CreateWithdrawalInput {
  gameId?: string;
  storeId?: string;
  amount: string | number | bigint;
  description?: string;
  idempotencyKey?: string;
}

export async function createWithdrawal(input: CreateWithdrawalInput) {
  const amount = parseMoneyToKopecks(input.amount);
  if (amount <= 0n) throw new AppError(400, "VALIDATION_ERROR", "Сумма изъятия должна быть больше нуля");
  if (input.idempotencyKey !== undefined && (typeof input.idempotencyKey !== "string" || !input.idempotencyKey.trim())) {
    throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key не может быть пустым");
  }
  if (input.storeId !== undefined && (typeof input.storeId !== "string" || !input.storeId.trim())) {
    throw new AppError(400, "VALIDATION_ERROR", "storeId не может быть пустым");
  }
  if (input.gameId !== undefined && (typeof input.gameId !== "string" || !input.gameId.trim())) {
    throw new AppError(400, "VALIDATION_ERROR", "gameId не может быть пустым");
  }

  if (input.idempotencyKey) {
    const existing = await prisma.operation.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { ownerWithdrawal: true } });
    if (existing) return { operation: existing, withdrawal: existing.ownerWithdrawal, idempotent: true };
  }

  try {
    return await prisma.$transaction(async (tx) => {
      let store: { id: string; gameId: string } | null = null;
      if (input.storeId) {
        store = await tx.store.findUnique({ where: { id: input.storeId }, select: { id: true, gameId: true } });
        if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден");
      }

      const gameId = store?.gameId ?? input.gameId;
      if (!gameId) {
        throw new AppError(400, "VALIDATION_ERROR", "Нужно указать storeId или gameId");
      }
      if (store && input.gameId && input.gameId !== store.gameId) {
        throw new AppError(400, "VALIDATION_ERROR", "gameId не совпадает с магазином");
      }

      const game = await tx.game.findUnique({ where: { id: gameId } });
      if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

      if (game.balance < amount) {
        throw new AppError(400, "INSUFFICIENT_FUNDS", `Недостаточно денег для изъятия. Нужно ${amount.toString()} коп., доступно ${game.balance.toString()} коп.`, {
          required: amount.toString(), available: game.balance.toString(), missing: (amount - game.balance).toString(),
        });
      }

      const balanceBefore = game.balance;
      const balanceAfter = game.balance - amount;
      const description = input.description?.trim() || "Изъятие денег владельцем";

      const operation = await tx.operation.create({
        data: {
          gameId: game.id,
          storeId: store?.id,
          type: OperationType.OWNER_WITHDRAWAL,
          amount,
          balanceBefore,
          balanceAfter,
          gameDay: game.currentDay,
          description,
          idempotencyKey: input.idempotencyKey,
          metadata: { kind: "owner_withdrawal" },
        },
      });
      const withdrawal = await tx.ownerWithdrawal.create({ data: { gameId: game.id, storeId: store?.id, operationId: operation.id, amount } });
      await tx.game.update({ where: { id: game.id }, data: { balance: balanceAfter } });
      return { operation, withdrawal, balanceBefore: balanceBefore.toString(), balanceAfter: balanceAfter.toString(), idempotent: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (err) {
    if (input.idempotencyKey && isIdempotencyConflict(err)) {
      const existing = await prisma.operation.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { ownerWithdrawal: true } });
      if (existing) return { operation: existing, withdrawal: existing.ownerWithdrawal, idempotent: true };
    }
    throw err;
  }
}
