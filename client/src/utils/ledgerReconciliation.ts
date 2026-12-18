import type { FinanceSummary, LedgerConsistencyReport, LedgerIssue, LedgerReconciliationCategory, Operation } from "../types/game";

type CategoryKey = LedgerReconciliationCategory["key"];

const CATEGORY_DEFS: Array<{ key: CategoryKey; label: string; sign: "+" | "-"; opTypes: string[] }> = [
  { key: "openingBalance", label: "Начальный капитал", sign: "+", opTypes: ["OPENING_BALANCE"] },
  { key: "salesRevenue", label: "Поступления от продаж", sign: "+", opTypes: ["SALE"] },
  { key: "purchases", label: "Закупки", sign: "-", opTypes: ["PURCHASE", "AUTOMATION_PURCHASE"] },
  { key: "operatingExpenses", label: "Операционные расходы", sign: "-", opTypes: ["OPERATING_EXPENSE"] },
  { key: "ownerWithdrawals", label: "Изъятия владельца", sign: "-", opTypes: ["OWNER_WITHDRAWAL"] },
];

const BALANCE_NEUTRAL = new Set(["INITIAL_STOCK", "UNMET_DEMAND", "SYSTEM"]);

function expectedDelta(type: string, amount: bigint): bigint {
  switch (type) {
    case "OPENING_BALANCE":
    case "SALE":
      return amount;
    case "PURCHASE":
    case "AUTOMATION_PURCHASE":
    case "OPERATING_EXPENSE":
    case "OWNER_WITHDRAWAL":
      return -amount;
    case "INITIAL_STOCK":
    case "UNMET_DEMAND":
    case "SYSTEM":
      return 0n;
    default:
      // Unknown type: treat as neutral but surface as issue by caller.
      return 0n;
  }
}

export function computeLedgerReconciliation(params: {
  gameId: string;
  storeId?: string | null;
  actualBalance: string;
  operations: Array<Pick<Operation, "id" | "type" | "amount" | "balanceBefore" | "balanceAfter" | "createdAt" | "gameDay">>;
  checkedAt?: string;
}): FinanceSummary["reconciliation"] & { formulaHint: string } {
  // Sort chronologically (oldest first) for chain validation.
  const ops = [...params.operations].sort((a, b) => {
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  const sums: Record<CategoryKey, bigint> = {
    openingBalance: 0n,
    salesRevenue: 0n,
    purchases: 0n,
    operatingExpenses: 0n,
    ownerWithdrawals: 0n,
  };
  const counts: Record<CategoryKey, number> = {
    openingBalance: 0,
    salesRevenue: 0,
    purchases: 0,
    operatingExpenses: 0,
    ownerWithdrawals: 0,
  };
  const issues: LedgerIssue[] = [];
  let chainConsistent = true;
  let operationDeltasConsistent = true;
  let balanceAffectingOperationsCount = 0;

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const amount = BigInt(op.amount ?? "0");
    const before = BigInt(op.balanceBefore ?? "0");
    const after = BigInt(op.balanceAfter ?? "0");

    if (op.type === "OPENING_BALANCE") { sums.openingBalance += amount; counts.openingBalance++; }
    else if (op.type === "SALE") { sums.salesRevenue += amount; counts.salesRevenue++; }
    else if (op.type === "PURCHASE" || op.type === "AUTOMATION_PURCHASE") { sums.purchases += amount; counts.purchases++; }
    else if (op.type === "OPERATING_EXPENSE") { sums.operatingExpenses += amount; counts.operatingExpenses++; }
    else if (op.type === "OWNER_WITHDRAWAL") { sums.ownerWithdrawals += amount; counts.ownerWithdrawals++; }
    else if (!BALANCE_NEUTRAL.has(op.type)) {
      issues.push({ code: "UNKNOWN_OPERATION_TYPE", severity: "warning", message: `Операция ${op.id}: неизвестный тип ${op.type}, влияние на баланс не учтено.`, operationId: op.id });
    }

    if (!BALANCE_NEUTRAL.has(op.type)) balanceAffectingOperationsCount++;

    const delta = expectedDelta(op.type, amount);
    if (after - before !== delta) {
      operationDeltasConsistent = false;
      issues.push({ code: "OPERATION_DELTA_MISMATCH", severity: "error", message: `Операция ${op.id}: несоответствие дельты баланса для типа ${op.type}.`, operationId: op.id });
    }
    if (amount < 0n) {
      issues.push({ code: "NEGATIVE_AMOUNT", severity: "warning", message: `Операция ${op.id}: отрицательная сумма.`, operationId: op.id });
    }
    if (i > 0) {
      const prevAfter = BigInt(ops[i - 1].balanceAfter ?? "0");
      if (before !== prevAfter) {
        chainConsistent = false;
        issues.push({ code: "BALANCE_CHAIN_BREAK", severity: "error", message: `Разрыв цепочки баланса перед операцией ${op.id}.`, operationId: op.id });
      }
    }
  }

  const expectedBalance = sums.openingBalance + sums.salesRevenue - sums.purchases - sums.operatingExpenses - sums.ownerWithdrawals;
  const actual = BigInt(params.actualBalance ?? "0");
  const difference = actual - expectedBalance;
  const last = ops.length > 0 ? ops[ops.length - 1] : null;
  const lastOperationMatchesGameBalance = last ? BigInt(last.balanceAfter ?? "0") === actual : null;
  if (last && !lastOperationMatchesGameBalance) {
    issues.push({ code: "GAME_BALANCE_MISMATCH_LAST_OPERATION", severity: "error", message: "Текущий баланс игры не совпадает с balanceAfter последней операции.", operationId: last.id });
  }

  const hasOpening = counts.openingBalance > 0;
  const canVerify = ops.length > 0 && hasOpening;
  let insufficientDataReason: string | null = null;
  if (ops.length === 0) insufficientDataReason = "В журнале нет операций. Недостаточно данных для достоверной сверки.";
  else if (!hasOpening) insufficientDataReason = "В журнале отсутствует операция начального капитала (OPENING_BALANCE). Сверка может быть неполной.";

  if (counts.openingBalance > 1) {
    issues.push({ code: "MULTIPLE_OPENING_BALANCES", severity: "warning", message: `Найдено несколько операций начального капитала (${counts.openingBalance}).` });
  }

  let status: "balanced" | "mismatch" | "insufficient_data";
  if (!canVerify) status = "insufficient_data";
  else if (difference === 0n && chainConsistent && operationDeltasConsistent && lastOperationMatchesGameBalance !== false) status = "balanced";
  else status = "mismatch";

  const categories: LedgerReconciliationCategory[] = CATEGORY_DEFS.map((c) => ({
    key: c.key,
    label: c.label,
    sign: c.sign,
    amount: sums[c.key].toString(),
    count: counts[c.key],
    operationTypes: c.opTypes,
  }));

  return {
    openingBalance: sums.openingBalance.toString(),
    ledgerRevenue: sums.salesRevenue.toString(),
    ledgerPurchases: sums.purchases.toString(),
    ledgerExpenses: sums.operatingExpenses.toString(),
    ledgerWithdrawals: sums.ownerWithdrawals.toString(),
    expectedBalance: expectedBalance.toString(),
    actualBalance: actual.toString(),
    matches: status === "balanced",
    formula: "Начальный капитал + поступления от продаж − закупки − операционные расходы − изъятия владельца = расчётный баланс",
    formulaHint: "Начальный капитал + поступления от продаж − закупки − операционные расходы − изъятия владельца = расчётный баланс",
    status,
    difference: difference.toString(),
    checkedAt: params.checkedAt ?? new Date().toISOString(),
    operationsCount: ops.length,
    balanceAffectingOperationsCount,
    categories,
    issues,
    checks: {
      balanceFormulaMatches: difference === 0n,
      chainConsistent,
      operationDeltasConsistent,
      lastOperationMatchesGameBalance,
    },
    canVerify,
    insufficientDataReason,
    period: {
      from: ops.length > 0 ? ops[0].createdAt : null,
      to: ops.length > 0 ? ops[ops.length - 1].createdAt : null,
      gameDayFrom: ops.length > 0 ? (ops[0].gameDay ?? null) : null,
      gameDayTo: ops.length > 0 ? (ops[ops.length - 1].gameDay ?? null) : null,
    },
  };
}

export function computeLedgerConsistencyReport(params: {
  gameId: string;
  storeId?: string | null;
  actualBalance: string;
  operations: Array<Pick<Operation, "id" | "type" | "amount" | "balanceBefore" | "balanceAfter" | "createdAt" | "gameDay">>;
  checkedAt?: string;
}): LedgerConsistencyReport {
  const reconciliation = computeLedgerReconciliation(params);
  const status = reconciliation.status ?? (reconciliation.matches ? "balanced" : "mismatch");
  return {
    gameId: params.gameId,
    storeId: params.storeId ?? null,
    checkedAt: reconciliation.checkedAt ?? new Date().toISOString(),
    formula: "openingBalance + salesRevenue - purchases - operatingExpenses - ownerWithdrawals = expectedBalance",
    formulaHint: reconciliation.formula,
    period: reconciliation.period ?? { from: null, to: null, gameDayFrom: null, gameDayTo: null },
    categories: reconciliation.categories ?? [],
    totals: {
      openingBalance: reconciliation.openingBalance,
      salesRevenue: reconciliation.ledgerRevenue,
      purchases: reconciliation.ledgerPurchases,
      operatingExpenses: reconciliation.ledgerExpenses,
      ownerWithdrawals: reconciliation.ledgerWithdrawals,
      expectedBalance: reconciliation.expectedBalance,
      actualBalance: reconciliation.actualBalance,
      difference: reconciliation.difference ?? "0",
    },
    status,
    matches: reconciliation.matches,
    operationsCount: reconciliation.operationsCount ?? 0,
    balanceAffectingOperationsCount: reconciliation.balanceAffectingOperationsCount ?? 0,
    issues: reconciliation.issues ?? [],
    checks: reconciliation.checks ?? {
      balanceFormulaMatches: reconciliation.matches,
      chainConsistent: true,
      operationDeltasConsistent: true,
      lastOperationMatchesGameBalance: null,
    },
    canVerify: reconciliation.canVerify ?? false,
    insufficientDataReason: reconciliation.insufficientDataReason ?? undefined,
    reportType: "consistency_check",
    summary: {
      ok: status === "balanced",
      status,
      message:
        status === "balanced"
          ? "Расхождений не обнаружено. Расчётный баланс совпадает с фактическим."
          : status === "insufficient_data"
            ? (reconciliation.insufficientDataReason ?? "Недостаточно данных для проверки.")
            : (reconciliation.difference ?? "0") === "0"
              ? "Итоговые суммы совпадают, но проверка журнала операций выявила ошибку (цепочка балансов / дельта операции / связь с текущим балансом)."
              : `Обнаружено расхождение: ${reconciliation.difference ?? "0"} коп. (фактический - расчётный).`,
    },
  };
}
