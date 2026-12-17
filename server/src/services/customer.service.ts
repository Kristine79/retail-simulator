import { VisitStatus } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickRandomWeighted<T>(arr: readonly T[], getWeight: (item: T) => number): T {
  const weights = arr.map((item) => {
    const w = getWeight(item);
    return Number.isFinite(w) && w > 0 ? w : 0;
  });
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return pickRandom([...arr]);
  let r = Math.random() * total;
  for (let i = 0; i < arr.length; i++) {
    r -= weights[i];
    if (r < 0) return arr[i];
  }
  return arr[arr.length - 1];
}

export async function getNextCustomerVisit(storeId: string, gameId: string) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");

  // Reuse existing waiting visit if any
  const waiting = await prisma.customerVisit.findFirst({
    where: { storeId, status: VisitStatus.WAITING },
    include: { customer: true, product: true },
    orderBy: { createdAt: "desc" },
  });
  if (waiting) return waiting;

  const [customers, inventoryProducts, coeffs] = await Promise.all([
    prisma.customer.findMany({ where: { gameId: store.gameId } }),
    prisma.inventory.findMany({ where: { storeId, product: { isActive: true } }, include: { product: true } }),
    prisma.adaptationParameter.findMany({ where: { storeId }, select: { productId: true, demandCoefficient: true } }),
  ]);
  const coeffByProduct = new Map(coeffs.map((c) => [c.productId, c.demandCoefficient]));
  const isTestArtifact = (name: string, category?: string | null) => {
    const n = String(name ?? "");
    const c = String(category ?? "");
    if (c.toUpperCase() === "TEST") return true;
    return /^(P\d+[A-Z]?_[A-Z0-9_]+|ADAPT_[A-Z]_|AUTO_[A-Z0-9_]+)/.test(n);
  };
  const products = inventoryProducts
    .filter((i) => !isTestArtifact(i.product.name, i.product.category))
    .map((i) => ({ product: i.product, demandCoefficient: coeffByProduct.get(i.productId) ?? 1.0 }));
  if (customers.length === 0) throw new AppError(400, "NO_CUSTOMERS", "В игре нет покупателей");
  if (products.length === 0) throw new AppError(400, "NO_PRODUCTS", "Нет активных товаров для продажи");

  const customer = pickRandom(customers);
  const picked = pickRandomWeighted(products, (p) => p.demandCoefficient);
  const product = picked.product;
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

export async function listVisits(storeId: string, gameId: string, limit = 20) {
  const store = await prisma.store.findFirst({ where: { id: storeId, gameId }, select: { id: true } });
  if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  return prisma.customerVisit.findMany({
    where: { storeId },
    include: { customer: true, product: true },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, limit)),
  });
}
