import { prisma } from "../db/prisma.js";
import { seedNewGame } from "../../prisma/seed.js";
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

export async function resetGame(name?: string) {
  const result = await seedNewGame(prisma, name);
  return getCurrentGameById(result.gameId);
}

export async function getCurrentGameById(id: string) {
  const game = await prisma.game.findUnique({
    where: { id },
    include: { stores: { orderBy: { createdAt: "asc" } } },
  });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена.");
  return game;
}
