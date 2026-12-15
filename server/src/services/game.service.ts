import { OperationType, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { resetGameData } from "../../prisma/seed.js";
import { AppError } from "../middleware/error-handler.js";
import { isIdempotencyConflict } from "../utils/prisma-errors.js";

export async function getCurrentGame() {
  const game = await prisma.game.findFirst({
    orderBy: { createdAt: "desc" },
    include: {
      stores: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена. Создайте новую игру.");
  return game;
}

export async function resetGame(gameId: string, name?: string) {
  if (!gameId || typeof gameId !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен для reset");
  }
  const existing = await prisma.game.findUnique({ where: { id: gameId }, select: { id: true } });
  if (!existing) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");
  await resetGameData(prisma, gameId, name);
  return getCurrentGameById(gameId);
}

export async function getCurrentGameById(id: string) {
  const game = await prisma.game.findUnique({
    where: { id },
    include: { stores: { orderBy: { createdAt: "asc" } } },
  });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена.");
  return game;
}

export async function advanceDay(gameId: string, idempotencyKey?: string) {
  if (!gameId || typeof gameId !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", "gameId обязателен");
  }
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== "string" || !idempotencyKey.trim())) {
    throw new AppError(400, "VALIDATION_ERROR", "Idempotency-Key не может быть пустым");
  }

  if (idempotencyKey) {
    const existing = await prisma.operation.findUnique({
      where: { idempotencyKey },
      include: { game: { include: { stores: { orderBy: { createdAt: "asc" } } } } },
    });
    if (existing) {
      if (existing.gameId !== gameId || existing.type !== OperationType.SYSTEM) {
        throw new AppError(409, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key уже использован для другой операции");
      }
      return { game: existing.game, day: existing.game.currentDay, idempotent: true };
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const before = await tx.game.findUnique({ where: { id: gameId } });
      if (!before) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");

      const updated = await tx.game.update({
        where: { id: gameId },
        data: { currentDay: { increment: 1 } },
        include: { stores: { orderBy: { createdAt: "asc" } } },
      });

      await tx.operation.create({
        data: {
          gameId,
          type: OperationType.SYSTEM,
          amount: 0n,
          balanceBefore: updated.balance,
          balanceAfter: updated.balance,
          gameDay: updated.currentDay,
          description: `Переход на день ${updated.currentDay}`,
          idempotencyKey,
          metadata: { kind: "DAY_ADVANCE", previousDay: before.currentDay, currentDay: updated.currentDay },
        },
      });

      return { game: updated, day: updated.currentDay, idempotent: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (err) {
    if (idempotencyKey && isIdempotencyConflict(err)) {
      const existing = await prisma.operation.findUnique({
        where: { idempotencyKey },
        include: { game: { include: { stores: { orderBy: { createdAt: "asc" } } } } },
      });
      if (existing && existing.gameId === gameId && existing.type === OperationType.SYSTEM) {
        return { game: existing.game, day: existing.game.currentDay, idempotent: true };
      }
    }
    throw err;
  }
}
