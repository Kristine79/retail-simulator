import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { parseDateRange } from "../validators/schemas.js";

export async function getFinanceSummary(gameId: string, storeId?: string, from?: string, to?: string) {
  const dateRange = parseDateRange({ from, to });

  const game = await prisma.game.findUnique({ where: { id: gameId } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");
  if (storeId !== undefined) {
    const store = await prisma.store.findFirst({ where: { id: storeId, gameId }, select: { id: true } });
    if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  }

  const dateFilter = dateRange.from || dateRange.to ? {
    ...(dateRange.from ? { gte: dateRange.from } : {}),
    ...(dateRange.to ? { lte: dateRange.to } : {}),
  } : undefined;

  // Metrics are scoped to the selected store/period. The company balance is shared by all
  // stores, so ledger reconciliation always uses every operation of the game.
  const [ledgerOperations, salesAgg, purchaseAgg, expenseAgg, withdrawalAgg] = await Promise.all([
    prisma.operation.findMany({ where: { gameId }, orderBy: { createdAt: "asc" } }),
    prisma.sale.aggregate({
      where: { store: storeId ? { id: storeId, gameId } : { gameId }, ...(dateFilter ? { createdAt: dateFilter } : {}) },
      _sum: { totalAmount: true, totalCost: true },
      _count: true,
    }),
    prisma.purchase.aggregate({
      where: { store: storeId ? { id: storeId, gameId } : { gameId }, ...(dateFilter ? { createdAt: dateFilter } : {}) },
      _sum: { totalAmount: true },
      _count: true,
    }),
    prisma.expense.aggregate({
      where: { operation: { gameId, ...(storeId ? { storeId } : {}), ...(dateFilter ? { createdAt: dateFilter } : {}) } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.ownerWithdrawal.aggregate({
      where: { gameId, ...(storeId ? { storeId } : {}), ...(dateFilter ? { createdAt: dateFilter } : {}) },
      _sum: { amount: true },
      _count: true,
    }),
  ]);

  const revenue = salesAgg._sum.totalAmount ?? 0n;
  const cogs = salesAgg._sum.totalCost ?? 0n;
  const grossProfit = revenue - cogs;
  const operatingExpenses = expenseAgg._sum.amount ?? 0n;
  const netProfit = grossProfit - operatingExpenses;
  const purchasesTotal = purchaseAgg._sum.totalAmount ?? 0n;
  const withdrawalsTotal = withdrawalAgg._sum.amount ?? 0n;

  // Reconciliation from operations (company-wide ledger)
  let ledgerBalance = 0n;
  let ledgerRevenue = 0n;
  let ledgerPurchases = 0n;
  let ledgerExpenses = 0n;
  let ledgerWithdrawals = 0n;
  let ledgerOpening = 0n;
  for (const op of ledgerOperations) {
    switch (op.type) {
      case "OPENING_BALANCE":
        ledgerOpening += op.amount;
        ledgerBalance += op.amount;
        break;
      case "SALE":
        ledgerRevenue += op.amount;
        ledgerBalance += op.amount;
        break;
      case "PURCHASE":
      case "AUTOMATION_PURCHASE":
        ledgerPurchases += op.amount;
        ledgerBalance -= op.amount;
        break;
      case "OPERATING_EXPENSE":
        ledgerExpenses += op.amount;
        ledgerBalance -= op.amount;
        break;
      case "OWNER_WITHDRAWAL":
        ledgerWithdrawals += op.amount;
        ledgerBalance -= op.amount;
        break;
      case "INITIAL_STOCK":
      case "UNMET_DEMAND":
      case "SYSTEM":
        // no balance impact
        break;
    }
  }

  const expectedBalance = ledgerOpening + ledgerRevenue - ledgerPurchases - ledgerExpenses - ledgerWithdrawals;

  return {
    scope: { gameId, storeId: storeId ?? null, from: from ?? null, to: to ?? null },
    metrics: {
      revenue: revenue.toString(),
      cogs: cogs.toString(),
      grossProfit: grossProfit.toString(),
      operatingExpenses: operatingExpenses.toString(),
      netProfit: netProfit.toString(),
      purchasesTotal: purchasesTotal.toString(),
      withdrawalsTotal: withdrawalsTotal.toString(),
      currentBalance: game.balance.toString(),
      initialBalance: game.initialBalance.toString(),
      salesCount: salesAgg._count,
      purchasesCount: purchaseAgg._count,
    },
    reconciliation: {
      openingBalance: ledgerOpening.toString(),
      ledgerRevenue: ledgerRevenue.toString(),
      ledgerPurchases: ledgerPurchases.toString(),
      ledgerExpenses: ledgerExpenses.toString(),
      ledgerWithdrawals: ledgerWithdrawals.toString(),
      expectedBalance: expectedBalance.toString(),
      actualBalance: game.balance.toString(),
      matches: game.balance === expectedBalance,
      formula: "Баланс = Начальный баланс + Продажи - Закупки - Операционные расходы - Личные изъятия",
    },
  };
}
