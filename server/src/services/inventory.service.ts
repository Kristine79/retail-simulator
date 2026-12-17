import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

function isTestArtifactProduct(product: { name: string; category?: string | null }) {
  const name = String(product.name ?? "");
  const category = String(product.category ?? "");
  if (category.toUpperCase() === "TEST") return true;
  // Defensive filter for polluted shared DB (test artifacts like P12B_WATER_xxx / AUTO_*).
  return /^(P\d+[A-Z]?_[A-Z0-9_]+|ADAPT_[A-Z]_|AUTO_[A-Z0-9_]+)/.test(name);
}

export async function listInventory(storeId: string, gameId: string) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId }, select: { id: true } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  const items = await prisma.inventory.findMany({
    where: { storeId },
    include: { product: true },
    orderBy: [{ product: { category: "asc" } }, { product: { name: "asc" } }],
  });
  return items.filter((item) => !isTestArtifactProduct(item.product));
}
