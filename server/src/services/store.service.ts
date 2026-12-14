import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

export async function listStores(gameId: string) {
  return prisma.store.findMany({ where: { gameId }, orderBy: { createdAt: "asc" } });
}

export async function getStoreOrThrow(storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден");
  return store;
}
