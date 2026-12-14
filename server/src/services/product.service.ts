import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { parseMoneyToKopecks } from "../utils/money.js";

export async function listProducts() {
  return prisma.product.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] });
}

export async function updateProductPrice(productId: string, sellingPriceInput: string | number | bigint) {
  const sellingPrice = parseMoneyToKopecks(sellingPriceInput);
  if (sellingPrice <= 0n) throw new AppError(400, "INVALID_PRICE", "Цена должна быть больше нуля");
  const existing = await prisma.product.findUnique({ where: { id: productId } });
  if (!existing) throw new AppError(404, "PRODUCT_NOT_FOUND", "Товар не найден");
  return prisma.product.update({ where: { id: productId }, data: { sellingPrice } });
}
