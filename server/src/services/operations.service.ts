import { Prisma, OperationType } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

export interface OperationsQuery {
  storeId?: string;
  type?: OperationType;
  productId?: string;
  gameDay?: number;
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export async function listOperations(gameId: string, query: OperationsQuery) {
  if (query.storeId) {
    const store = await prisma.store.findFirst({ where: { id: query.storeId, gameId }, select: { id: true } });
    if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  }

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const where: Prisma.OperationWhereInput = { gameId };

  if (query.storeId) where.storeId = query.storeId;
  if (query.type) where.type = query.type;
  if (query.gameDay !== undefined && Number.isInteger(query.gameDay) && query.gameDay >= 0) where.gameDay = query.gameDay;
  if (query.from || query.to) {
    where.createdAt = {};
    if (query.from) where.createdAt.gte = new Date(query.from);
    if (query.to) where.createdAt.lte = new Date(query.to);
  }
  if (query.q) {
    where.description = { contains: query.q, mode: "insensitive" };
  }
  if (query.productId) {
    // search in metadata.productId or sale/purchase items
    where.OR = [
      { metadata: { path: ["productId"], equals: query.productId } },
      { sale: { items: { some: { productId: query.productId } } } },
      { purchase: { items: { some: { productId: query.productId } } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.operation.count({ where }),
    prisma.operation.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        store: { select: { id: true, name: true } },
        sale: { include: { items: { include: { product: true } } } },
        purchase: { include: { items: { include: { product: true } } } },
        expense: true,
        ownerWithdrawal: true,
      },
    }),
  ]);

  return { items, total, page, limit, pages: Math.ceil(total / limit) };
}

export async function getOperationById(gameId: string, id: string) {
  const op = await prisma.operation.findFirst({
    where: { id, gameId },
    include: {
      store: { select: { id: true, name: true } },
      sale: { include: { items: { include: { product: true } } } },
      purchase: { include: { items: { include: { product: true } } } },
      expense: true,
      ownerWithdrawal: true,
    },
  });
  if (!op) throw new AppError(404, "OPERATION_NOT_FOUND", "Операция не найдена");
  return op;
}
