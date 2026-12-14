import { VisitStatus } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export async function getNextCustomerVisit(storeId: string) {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден");

  // Reuse existing waiting visit if any
  const waiting = await prisma.customerVisit.findFirst({
    where: { storeId, status: VisitStatus.WAITING },
    include: { customer: true, product: true },
    orderBy: { createdAt: "desc" },
  });
  if (waiting) return waiting;

  const [customers, inventoryProducts] = await Promise.all([
    prisma.customer.findMany({ where: { gameId: store.gameId } }),
    prisma.inventory.findMany({ where: { storeId, product: { isActive: true } }, include: { product: true } }),
  ]);
  const products = inventoryProducts.map((i) => i.product);
  if (customers.length === 0) throw new AppError(400, "NO_CUSTOMERS", "Нет покупателей в игре");
  if (products.length === 0) throw new AppError(400, "NO_PRODUCTS", "Нет активных товаров");

  const customer = pickRandom(customers);
  const product = pickRandom(products);
  const requestedQty = Math.max(1, Math.floor(Math.random() * 3) + 1); // 1-3 units for P0

  const visit = await prisma.customerVisit.create({
    data: {
      storeId,
      customerId: customer.id,
      productId: product.id,
      requestedQty,
      status: VisitStatus.WAITING,
      note: `${customer.name} хочет купить ${product.name} x${requestedQty}`,
    },
    include: { customer: true, product: true },
  });

  return visit;
}

export async function listVisits(storeId: string, limit = 20) {
  return prisma.customerVisit.findMany({
    where: { storeId },
    include: { customer: true, product: true },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, limit)),
  });
}
