import { prisma } from "../db/prisma.js";

export async function getFinanceSummary(gameId: string, storeId?: string, from?: string, to?: string) {
  const whereBase: any = { gameId };
  if (storeId) whereBase.storeId = storeId;
  if (from || to) {
    whereBase.createdAt = {};
    if (from) whereBase.createdAt.gte = new Date(from);
    if (to) whereBase.createdAt.lte = new Date(to);
  }

  const [game, operations, salesAgg, purchaseAgg, expenseAgg, withdrawalAgg, openingAgg] = await Promise.all([
    prisma.game.findUniqueOrThrow({ where: { id: gameId } }),
    prisma.operation.findMany({ where: whereBase, orderBy: { createdAt: "asc" } }),
    prisma.sale.aggregate({
      where: { store: storeId ? { id: storeId, gameId } : { gameId }, ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) },
      _sum: { totalAmount: true, totalCost: true },
      _count: true,
    }),
    prisma.purchase.aggregate({
      where: { store: storeId ? { id: storeId, gameId } : { gameId }, ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) },
      _sum: { totalAmount: true },
      _count: true,
    }),
    prisma.expense.aggregate({
      where: { operation: { gameId, ...(storeId ? { storeId } : {}), ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.ownerWithdrawal.aggregate({
      where: { gameId, ...(storeId ? { storeId } : {}), ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}) },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.operation.aggregate({
      where: { ...whereBase, type: "OPENING_BALANCE" },
      _sum: { amount: true },
    }),
  ]);

  const revenue = salesAgg._sum.totalAmount ?? 0n;
  const cogs = salesAgg._sum.totalCost ?? 0n;
  const grossProfit = revenue - cogs;
  const operatingExpenses = expenseAgg._sum.amount ?? 0n;
  const netProfit = grossProfit - operatingExpenses;
  const purchasesTotal = purchaseAgg._sum.totalAmount ?? 0n;
  const withdrawalsTotal = withdrawalAgg._sum.amount ?? 0n;
  const openingBalance = openingAgg._sum.amount ?? 0n;

  // Reconciliation from operations (ledger)
  let ledgerBalance = 0n;
  let ledgerRevenue = 0n;
  let ledgerPurchases = 0n;
  let ledgerExpenses = 0n;
  let ledgerWithdrawals = 0n;
  let ledgerOpening = 0n;
  for (const op of operations) {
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
      openingBalance: openingBalance.toString(),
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
