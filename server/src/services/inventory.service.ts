import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

export async function listInventory(storeId: string, gameId: string) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId }, select: { id: true } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  return prisma.inventory.findMany({
    where: { storeId },
    include: { product: true },
    orderBy: [{ product: { category: "asc" } }, { product: { name: "asc" } }],
  });
}
