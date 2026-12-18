import { OperationType } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { AppError } from "../middleware/error-handler.js";

type LedgerCategoryKey =
  | "openingBalance"
  | "salesRevenue"
  | "purchases"
  | "operatingExpenses"
  | "ownerWithdrawals";

type CategoryDef = {
  key: LedgerCategoryKey;
  label: string;
  sign: "+" | "-";
  opTypes: OperationType[];
};

const CATEGORIES: CategoryDef[] = [
  { key: "openingBalance", label: "Начальный капитал", sign: "+", opTypes: [OperationType.OPENING_BALANCE] },
  { key: "salesRevenue", label: "Поступления от продаж", sign: "+", opTypes: [OperationType.SALE] },
  { key: "purchases", label: "Закупки", sign: "-", opTypes: [OperationType.PURCHASE, OperationType.AUTOMATION_PURCHASE] },
  { key: "operatingExpenses", label: "Операционные расходы", sign: "-", opTypes: [OperationType.OPERATING_EXPENSE] },
  { key: "ownerWithdrawals", label: "Изъятия владельца", sign: "-", opTypes: [OperationType.OWNER_WITHDRAWAL] },
];

const BALANCE_NEUTRAL_TYPES = new Set<OperationType>([
  OperationType.INITIAL_STOCK,
  OperationType.UNMET_DEMAND,
  OperationType.SYSTEM,
]);

function expectedDelta(type: OperationType, amount: bigint): bigint {
  switch (type) {
    case OperationType.OPENING_BALANCE:
    case OperationType.SALE:
      return amount;
    case OperationType.PURCHASE:
    case OperationType.AUTOMATION_PURCHASE:
    case OperationType.OPERATING_EXPENSE:
    case OperationType.OWNER_WITHDRAWAL:
      return -amount;
    case OperationType.INITIAL_STOCK:
    case OperationType.UNMET_DEMAND:
    case OperationType.SYSTEM:
      return 0n;
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

function opAffectsBalance(type: OperationType): boolean {
  return !BALANCE_NEUTRAL_TYPES.has(type);
}

export interface LedgerIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  operationId?: string;
}


export interface LedgerOperationInput {
  id: string;
  type: OperationType;
  amount: bigint;
  balanceBefore: bigint;
  balanceAfter: bigint;
  createdAt: Date;
  gameDay: number | null;
  storeId?: string | null;
}

export function computeLedgerReconciliationFromData(params: {
  gameId: string;
  storeId?: string | null;
  actualBalance: bigint;
  operations: LedgerOperationInput[];
  checkedAt?: Date;
}): LedgerReconciliationReport {
  const operations = [...params.operations].sort((a, b) => {
    const ta = a.createdAt.getTime();
    const tb = b.createdAt.getTime();
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  const checkedAt = (params.checkedAt ?? new Date()).toISOString();
  const issues: LedgerIssue[] = [];

  const sums: Record<LedgerCategoryKey, bigint> = {
    openingBalance: 0n,
    salesRevenue: 0n,
    purchases: 0n,
    operatingExpenses: 0n,
    ownerWithdrawals: 0n,
  };
  const counts: Record<LedgerCategoryKey, number> = {
    openingBalance: 0,
    salesRevenue: 0,
    purchases: 0,
    operatingExpenses: 0,
    ownerWithdrawals: 0,
  };

  let chainConsistent = true;
  let operationDeltasConsistent = true;
  let balanceAffectingOperationsCount = 0;

  for (let i = 0; i < operations.length; i++) {
    const op = operations[i];

    if (op.type === OperationType.OPENING_BALANCE) { sums.openingBalance += op.amount; counts.openingBalance += 1; }
    else if (op.type === OperationType.SALE) { sums.salesRevenue += op.amount; counts.salesRevenue += 1; }
    else if (op.type === OperationType.PURCHASE || op.type === OperationType.AUTOMATION_PURCHASE) { sums.purchases += op.amount; counts.purchases += 1; }
    else if (op.type === OperationType.OPERATING_EXPENSE) { sums.operatingExpenses += op.amount; counts.operatingExpenses += 1; }
    else if (op.type === OperationType.OWNER_WITHDRAWAL) { sums.ownerWithdrawals += op.amount; counts.ownerWithdrawals += 1; }

    if (opAffectsBalance(op.type)) balanceAffectingOperationsCount += 1;

    const delta = expectedDelta(op.type, op.amount);
    const actualDelta = op.balanceAfter - op.balanceBefore;
    if (actualDelta !== delta) {
      operationDeltasConsistent = false;
      issues.push({
        code: "OPERATION_DELTA_MISMATCH",
        severity: "error",
        message: `Операция ${op.id}: balanceAfter - balanceBefore не совпадает с ожидаемым изменением для типа ${op.type}.`,
        operationId: op.id,
      });
    }

    if (op.amount < 0n) {
      issues.push({
        code: "NEGATIVE_AMOUNT",
        severity: "warning",
        message: `Операция ${op.id}: отрицательная сумма amount.`,
        operationId: op.id,
      });
    }

    if (i > 0) {
      const prev = operations[i - 1];
      if (op.balanceBefore !== prev.balanceAfter) {
        chainConsistent = false;
        issues.push({
          code: "BALANCE_CHAIN_BREAK",
          severity: "error",
          message: `Разрыв цепочки баланса между операциями ${prev.id} и ${op.id}: ожидалось ${prev.balanceAfter.toString()}, фактически ${op.balanceBefore.toString()}.`,
          operationId: op.id,
        });
      }
    }
  }

  const expectedBalance = sums.openingBalance + sums.salesRevenue - sums.purchases - sums.operatingExpenses - sums.ownerWithdrawals;
  const actualBalance = params.actualBalance;
  const difference = actualBalance - expectedBalance;
  const balanceFormulaMatches = difference === 0n;

  const lastOperation = operations.length > 0 ? operations[operations.length - 1] : null;
  const lastOperationMatchesGameBalance = lastOperation ? lastOperation.balanceAfter === actualBalance : null;
  if (lastOperation && lastOperation.balanceAfter !== actualBalance) {
    issues.push({
      code: "GAME_BALANCE_MISMATCH_LAST_OPERATION",
      severity: "error",
      message: `Текущий баланс игры (${actualBalance.toString()} коп.) не совпадает с balanceAfter последней операции (${lastOperation.balanceAfter.toString()} коп.).`,
      operationId: lastOperation.id,
    });
  }

  const hasOpening = counts.openingBalance > 0;
  const canVerify = operations.length > 0 && hasOpening;
  let insufficientDataReason: string | undefined;
  if (operations.length === 0) {
    insufficientDataReason = "В журнале нет операций. Недостаточно данных для достоверной сверки.";
  } else if (!hasOpening) {
    insufficientDataReason = "В журнале отсутствует операция начального капитала (OPENING_BALANCE). Сверка может быть неполной.";
  }

  if (counts.openingBalance > 1) {
    issues.push({
      code: "MULTIPLE_OPENING_BALANCES",
      severity: "warning",
      message: `Найдено несколько операций начального капитала (${counts.openingBalance}). Проверьте корректность истории.`,
    });
  }

  let status: LedgerReconciliationReport["status"];
  if (!canVerify) {
    status = "insufficient_data";
  } else if (balanceFormulaMatches && chainConsistent && operationDeltasConsistent && lastOperationMatchesGameBalance !== false) {
    status = "balanced";
  } else {
    status = "mismatch";
  }

  const period = {
    from: operations.length > 0 ? operations[0].createdAt.toISOString() : null,
    to: operations.length > 0 ? operations[operations.length - 1].createdAt.toISOString() : null,
    gameDayFrom: operations.length > 0 ? (operations[0].gameDay ?? null) : null,
    gameDayTo: operations.length > 0 ? (operations[operations.length - 1].gameDay ?? null) : null,
  };

  return {
    gameId: params.gameId,
    storeId: params.storeId ?? null,
    checkedAt,
    formula: "openingBalance + salesRevenue - purchases - operatingExpenses - ownerWithdrawals = expectedBalance",
    formulaHint: "Начальный капитал + поступления от продаж − закупки − операционные расходы − изъятия владельца = расчётный баланс",
    period,
    categories: CATEGORIES.map((c) => ({
      key: c.key,
      label: c.label,
      sign: c.sign,
      amount: sums[c.key].toString(),
      count: counts[c.key],
      operationTypes: c.opTypes,
    })),
    totals: {
      openingBalance: sums.openingBalance.toString(),
      salesRevenue: sums.salesRevenue.toString(),
      purchases: sums.purchases.toString(),
      operatingExpenses: sums.operatingExpenses.toString(),
      ownerWithdrawals: sums.ownerWithdrawals.toString(),
      expectedBalance: expectedBalance.toString(),
      actualBalance: actualBalance.toString(),
      difference: difference.toString(),
    },
    status,
    matches: status === "balanced",
    operationsCount: operations.length,
    balanceAffectingOperationsCount,
    issues,
    checks: {
      balanceFormulaMatches,
      chainConsistent,
      operationDeltasConsistent,
      lastOperationMatchesGameBalance,
    },
    canVerify,
    ...(insufficientDataReason ? { insufficientDataReason } : {}),
  };
}

export interface LedgerReconciliationReport {
  gameId: string;
  storeId: string | null;
  checkedAt: string;
  formula: string;
  formulaHint: string;
  period: { from: string | null; to: string | null; gameDayFrom: number | null; gameDayTo: number | null };
  categories: Array<{
    key: LedgerCategoryKey;
    label: string;
    sign: "+" | "-";
    amount: string;
    count: number;
    operationTypes: OperationType[];
  }>;
  totals: {
    openingBalance: string;
    salesRevenue: string;
    purchases: string;
    operatingExpenses: string;
    ownerWithdrawals: string;
    expectedBalance: string;
    actualBalance: string;
    difference: string; // actual - expected
  };
  status: "balanced" | "mismatch" | "insufficient_data";
  matches: boolean;
  operationsCount: number;
  balanceAffectingOperationsCount: number;
  issues: LedgerIssue[];
  checks: {
    balanceFormulaMatches: boolean;
    chainConsistent: boolean;
    operationDeltasConsistent: boolean;
    lastOperationMatchesGameBalance: boolean | null;
  };
  canVerify: boolean;
  insufficientDataReason?: string;
}

async function loadGameAndStore(gameId: string, storeId?: string) {
  const game = await prisma.game.findUnique({ where: { id: gameId } });
  if (!game) throw new AppError(404, "GAME_NOT_FOUND", "Игра не найдена");
  if (storeId) {
    const store = await prisma.store.findFirst({ where: { id: storeId, gameId }, select: { id: true } });
    if (!store) throw new AppError(404, "STORE_NOT_FOUND", "Магазин не найден в этой игре");
  }
  return game;
}

export async function buildLedgerReconciliation(gameId: string, storeId?: string): Promise<LedgerReconciliationReport> {
  const game = await loadGameAndStore(gameId, storeId);

  // Balance is shared across the whole game. Reconciliation is always based on the full game ledger.
  const operations = await prisma.operation.findMany({
    where: { gameId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      type: true,
      amount: true,
      balanceBefore: true,
      balanceAfter: true,
      createdAt: true,
      gameDay: true,
      storeId: true,
    },
  });

  return computeLedgerReconciliationFromData({
    gameId,
    storeId: storeId ?? null,
    actualBalance: game.balance,
    operations,
  });
}

export async function getLedgerConsistencyReport(gameId: string, storeId?: string) {
  // Read-only consistency check. Same computation, explicit report framing.
  const reconciliation = await buildLedgerReconciliation(gameId, storeId);
  return {
    ...reconciliation,
    reportType: "consistency_check" as const,
    summary: {
      ok: reconciliation.status === "balanced",
      status: reconciliation.status,
      message:
        reconciliation.status === "balanced"
          ? "Расхождений не обнаружено. Расчётный баланс совпадает с фактическим."
          : reconciliation.status === "insufficient_data"
            ? (reconciliation.insufficientDataReason ?? "Недостаточно данных для проверки.")
            : reconciliation.totals.difference === "0"
              ? "Итоговые суммы совпадают, но проверка журнала операций выявила ошибку (цепочка балансов / дельта операции / связь с текущим балансом)."
              : `Обнаружено расхождение: ${reconciliation.totals.difference} коп. (фактический - расчётный).`,
    },
  };
}
