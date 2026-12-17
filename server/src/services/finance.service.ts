import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";
import { parseDateRange } from "../validators/schemas.js";
import { buildLedgerReconciliation } from "./ledger-reconciliation.service.js";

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
  const [salesAgg, purchaseAgg, expenseAgg, withdrawalAgg, reconciliationReport] = await Promise.all([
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
    buildLedgerReconciliation(gameId, storeId),
  ]);

  const revenue = salesAgg._sum.totalAmount ?? 0n;
  const cogs = salesAgg._sum.totalCost ?? 0n;
  const grossProfit = revenue - cogs;
  const operatingExpenses = expenseAgg._sum.amount ?? 0n;
  const netProfit = grossProfit - operatingExpenses;
  const purchasesTotal = purchaseAgg._sum.totalAmount ?? 0n;
  const withdrawalsTotal = withdrawalAgg._sum.amount ?? 0n;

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
      openingBalance: reconciliationReport.totals.openingBalance,
      ledgerRevenue: reconciliationReport.totals.salesRevenue,
      ledgerPurchases: reconciliationReport.totals.purchases,
      ledgerExpenses: reconciliationReport.totals.operatingExpenses,
      ledgerWithdrawals: reconciliationReport.totals.ownerWithdrawals,
      expectedBalance: reconciliationReport.totals.expectedBalance,
      actualBalance: reconciliationReport.totals.actualBalance,
      matches: reconciliationReport.matches,
      formula: reconciliationReport.formulaHint,
      status: reconciliationReport.status,
      difference: reconciliationReport.totals.difference,
      checkedAt: reconciliationReport.checkedAt,
      operationsCount: reconciliationReport.operationsCount,
      balanceAffectingOperationsCount: reconciliationReport.balanceAffectingOperationsCount,
      categories: reconciliationReport.categories,
      issues: reconciliationReport.issues,
      checks: reconciliationReport.checks,
      canVerify: reconciliationReport.canVerify,
      insufficientDataReason: reconciliationReport.insufficientDataReason ?? null,
      period: reconciliationReport.period,
    },
  };
}
