import { prisma } from "../db/prisma.js";
import { resetGameData } from "../../prisma/seed.js";
import { AppError } from "../middleware/error-handler.js";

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
