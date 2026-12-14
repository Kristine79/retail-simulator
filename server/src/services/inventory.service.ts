import { prisma } from "../db/prisma.js";

export async function listInventory(storeId: string) {
  return prisma.inventory.findMany({
    where: { storeId },
    include: { product: true },
    orderBy: [{ product: { category: "asc" } }, { product: { name: "asc" } }],
  });
}
