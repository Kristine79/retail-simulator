import { describe, expect, it } from "vitest";
import { OperationType } from "@prisma/client";
import { computeLedgerReconciliationFromData } from "../src/services/ledger-reconciliation.service.js";

const t0 = new Date("2026-01-01T00:00:00.000Z");
const t = (n: number) => new Date(t0.getTime() + n * 60_000);

function op(partial: {
  id: string;
  type: OperationType;
  amount: bigint;
  balanceBefore: bigint;
  balanceAfter: bigint;
  createdAt?: Date;
  gameDay?: number | null;
  storeId?: string | null;
}) {
  return {
    gameDay: 1,
    createdAt: t(0),
    storeId: "s1",
    ...partial,
  };
}

describe("ledger reconciliation (pure)", () => {
  it("1) opening balance only", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_000_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, gameDay: 0 }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.expectedBalance).toBe("5000000");
    expect(report.totals.actualBalance).toBe("5000000");
    expect(report.totals.difference).toBe("0");
  });

  it("2) only sales", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_026_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_026_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.salesRevenue).toBe("26000");
  });

  it("3) only purchases", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_612_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.PURCHASE, amount: 388_000n, balanceBefore: 5_000_000n, balanceAfter: 4_612_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.purchases).toBe("388000");
  });

  it("4) sales and purchases", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_638_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.PURCHASE, amount: 388_000n, balanceBefore: 5_000_000n, balanceAfter: 4_612_000n, createdAt: t(1) }),
        op({ id: "o3", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_612_000n, balanceAfter: 4_638_000n, createdAt: t(2) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.expectedBalance).toBe("4638000");
  });

  it("5) operating expenses", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_900_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.OPERATING_EXPENSE, amount: 100_000n, balanceBefore: 5_000_000n, balanceAfter: 4_900_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.operatingExpenses).toBe("100000");
  });

  it("6) owner withdrawals", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_800_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.OWNER_WITHDRAWAL, amount: 200_000n, balanceBefore: 5_000_000n, balanceAfter: 4_800_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.ownerWithdrawals).toBe("200000");
  });

  it("7) combination of all financial operations", () => {
    // 5_000_000 + 26_000 (sale) - 150_000 (purchase) - 50_000 (expense) - 10_000 (withdrawal) = 4_816_000
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_816_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.PURCHASE, amount: 150_000n, balanceBefore: 5_000_000n, balanceAfter: 4_850_000n, createdAt: t(1) }),
        op({ id: "o3", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_850_000n, balanceAfter: 4_876_000n, createdAt: t(2) }),
        op({ id: "o4", type: OperationType.OPERATING_EXPENSE, amount: 50_000n, balanceBefore: 4_876_000n, balanceAfter: 4_826_000n, createdAt: t(3) }),
        op({ id: "o5", type: OperationType.OWNER_WITHDRAWAL, amount: 10_000n, balanceBefore: 4_826_000n, balanceAfter: 4_816_000n, createdAt: t(4) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.expectedBalance).toBe("4816000");
  });

  it("8) automatic purchases are counted as purchases", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_900_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.AUTOMATION_PURCHASE, amount: 100_000n, balanceBefore: 5_000_000n, balanceAfter: 4_900_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.purchases).toBe("100000");
    expect(report.categories.find(c => c.key === "purchases")?.count).toBe(1);
  });

  it("9) multiple stores with shared game balance (ledger is game-wide)", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_726_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0, storeId: "s1" }),
        op({ id: "o2", type: OperationType.PURCHASE, amount: 200_000n, balanceBefore: 5_000_000n, balanceAfter: 4_800_000n, createdAt: t(1), storeId: "s1" }),
        op({ id: "o3", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_800_000n, balanceAfter: 4_826_000n, createdAt: t(2), storeId: "s2" }),
        op({ id: "o4", type: OperationType.OPERATING_EXPENSE, amount: 100_000n, balanceBefore: 4_826_000n, balanceAfter: 4_726_000n, createdAt: t(3), storeId: "s2" }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.expectedBalance).toBe("4726000");
  });

  it("10) multiple days simulation-like sequence stays consistent", () => {
    const ops = [
      op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
      op({ id: "o2", type: OperationType.PURCHASE, amount: 388_000n, balanceBefore: 5_000_000n, balanceAfter: 4_612_000n, createdAt: t(1), gameDay: 1 }),
      op({ id: "o3", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_612_000n, balanceAfter: 4_638_000n, createdAt: t(2), gameDay: 1 }),
      op({ id: "o4", type: OperationType.SALE, amount: 15_000n, balanceBefore: 4_638_000n, balanceAfter: 4_653_000n, createdAt: t(3), gameDay: 2 }),
      op({ id: "o5", type: OperationType.OPERATING_EXPENSE, amount: 100_000n, balanceBefore: 4_653_000n, balanceAfter: 4_553_000n, createdAt: t(4), gameDay: 2 }),
      op({ id: "o6", type: OperationType.AUTOMATION_PURCHASE, amount: 70_000n, balanceBefore: 4_553_000n, balanceAfter: 4_483_000n, createdAt: t(5), gameDay: 3 }),
      op({ id: "o7", type: OperationType.SALE, amount: 13_000n, balanceBefore: 4_483_000n, balanceAfter: 4_496_000n, createdAt: t(6), gameDay: 3 }),
    ];
    const report = computeLedgerReconciliationFromData({ gameId: "g1", actualBalance: 4_496_000n, operations: ops });
    expect(report.status).toBe("balanced");
    expect(report.operationsCount).toBe(7);
  });

  it("11) no double counting of COGS (COGS is not a balance operation)", () => {
    // Sale gives +26000 to balance. COGS (14000) is informational in sale metadata/record only.
    // If someone wrongly subtracted COGS, expected would be 4_998_000; correct is 5_012_000.
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_012_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        // Purchase already reduced balance (cash paid for stock)
        op({ id: "o2", type: OperationType.PURCHASE, amount: 14_000n, balanceBefore: 5_000_000n, balanceAfter: 4_986_000n, createdAt: t(1) }),
        // Sale increases balance by revenue only; COGS must not be subtracted again
        op({ id: "o3", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_986_000n, balanceAfter: 5_012_000n, createdAt: t(2) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.expectedBalance).toBe("5012000");
    expect(report.totals.purchases).toBe("14000");
    expect(report.totals.salesRevenue).toBe("26000");
  });

  it("12) detects artificially created mismatch (game balance differs)", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_100_000n, // wrong
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_026_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("mismatch");
    expect(report.matches).toBe(false);
    expect(report.totals.expectedBalance).toBe("5026000");
    expect(report.totals.actualBalance).toBe("5100000");
    expect(report.totals.difference).toBe("74000");
    expect(report.issues.some(i => i.code === "GAME_BALANCE_MISMATCH_LAST_OPERATION")).toBe(true);
  });

  it("13) empty history => insufficient data (no fake success)", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 0n,
      operations: [],
    });
    expect(report.status).toBe("insufficient_data");
    expect(report.canVerify).toBe(false);
    expect(report.matches).toBe(false);
    expect(report.insufficientDataReason).toBeTruthy();
  });

  it("14) missing opening balance => insufficient data", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 26_000n,
      operations: [
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 0n, balanceAfter: 26_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("insufficient_data");
    expect(report.canVerify).toBe(false);
  });

  it("15) detects balance chain break", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_016_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        // gap: should start at 5_000_000 but starts at 4_990_000
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_990_000n, balanceAfter: 5_016_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("mismatch");
    expect(report.checks.chainConsistent).toBe(false);
    expect(report.issues.some(i => i.code === "BALANCE_CHAIN_BREAK")).toBe(true);
  });

  it("16) balanced when totals match and all checks pass (explicit status contract)", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_553_000n, // 5_000_000 + 26_000 + 15_000 - 388_000 - 100_000
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.PURCHASE, amount: 388_000n, balanceBefore: 5_000_000n, balanceAfter: 4_612_000n, createdAt: t(1) }),
        op({ id: "o3", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_612_000n, balanceAfter: 4_638_000n, createdAt: t(2) }),
        op({ id: "o4", type: OperationType.SALE, amount: 15_000n, balanceBefore: 4_638_000n, balanceAfter: 4_653_000n, createdAt: t(3) }),
        op({ id: "o5", type: OperationType.OPERATING_EXPENSE, amount: 100_000n, balanceBefore: 4_653_000n, balanceAfter: 4_553_000n, createdAt: t(4) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.matches).toBe(true);
    expect(report.totals.difference).toBe("0");
    expect(report.checks.balanceFormulaMatches).toBe(true);
    expect(report.checks.chainConsistent).toBe(true);
    expect(report.checks.operationDeltasConsistent).toBe(true);
    expect(report.checks.lastOperationMatchesGameBalance).toBe(true);
  });

  it("17) mismatch when actual balance is less than expected", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_000_000n, // should be 5_026_000
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_026_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("mismatch");
    expect(report.totals.difference).toBe("-26000");
  });

  it("18) mismatch when actual balance is greater than expected", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_050_000n, // should be 5_026_000
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_026_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("mismatch");
    expect(report.totals.difference).toBe("24000");
  });

  it("19) mismatch when totals are equal but chain is broken (zero diff)", () => {
    // expected = 5_000_000 + 26_000 = 5_026_000, actual = 5_026_000 (same)
    // but sale starts from wrong balanceBefore (chain break)
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_026_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 4_990_000n, balanceAfter: 5_016_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("mismatch");
    expect(report.totals.difference).toBe("0");
    expect(report.checks.balanceFormulaMatches).toBe(true);
    expect(report.checks.chainConsistent).toBe(false);
    expect(report.issues.some(i => i.code === "BALANCE_CHAIN_BREAK")).toBe(true);
  });

  it("20) mismatch when totals are equal but operation delta does not match type (zero diff)", () => {
    // expected = 5_000_000 + 26_000 = 5_026_000, actual = 5_026_000
    // sale delta is wrong (0 instead of +26_000) and last balanceAfter mismatches game balance too,
    // but we construct so chain remains locally plausible while delta/type is wrong.
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_026_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        // Wrong delta for SALE: amount says +26_000 but balances show +0.
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_000_000n, createdAt: t(1) }),
        // Balancing SYSTEM-like correction is not present; instead next op makes chain continuous but keeps totals equal.
        op({ id: "o3", type: OperationType.SYSTEM, amount: 0n, balanceBefore: 5_000_000n, balanceAfter: 5_026_000n, createdAt: t(2) }),
      ],
    });
    expect(report.status).toBe("mismatch");
    expect(report.totals.difference).toBe("0");
    expect(report.checks.operationDeltasConsistent).toBe(false);
    expect(report.issues.some(i => i.code === "OPERATION_DELTA_MISMATCH" && i.operationId === "o2")).toBe(true);
  });

  it("21) mismatch when last operation balanceAfter does not match Game.balance (zero diff)", () => {
    // expected = 5_000_000 + 26_000 = 5_026_000, actual = 5_026_000
    // but last operation balanceAfter is wrong while its own delta is also wrong; chain/delta catches it.
    // Better explicit case: formula equals actual, but last op balanceAfter differs from game balance.
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_026_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        // delta/type correct (+26k), but balanceAfter is off by -10k; game balance is 5_026_000 so totals are equal but last op mismatches game balance
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_016_000n, createdAt: t(1) }),
        // correction op makes chain end at actual balance but is itself wrong type/delta? No.
      ],
    });
    // This case has difference 0? expected=5026000 actual=5026000 yes. lastOp balanceAfter=5016000 != actual 5026000.
    expect(report.totals.difference).toBe("0");
    expect(report.status).toBe("mismatch");
    expect(report.checks.lastOperationMatchesGameBalance).toBe(false);
    expect(report.issues.some(i => i.code === "GAME_BALANCE_MISMATCH_LAST_OPERATION")).toBe(true);
  });

  it("22) insufficient_data when there is no opening balance", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 5_026_000n,
      operations: [
        op({ id: "o2", type: OperationType.SALE, amount: 26_000n, balanceBefore: 5_000_000n, balanceAfter: 5_026_000n, createdAt: t(1) }),
      ],
    });
    expect(report.status).toBe("insufficient_data");
    expect(report.canVerify).toBe(false);
  });

  it("23) insufficient_data when there are no operations", () => {
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 0n,
      operations: [],
    });
    expect(report.status).toBe("insufficient_data");
    expect(report.canVerify).toBe(false);
  });

  it("24) balanced for mixed sales/purchases/auto-purchases/expenses/withdrawals", () => {
    // 5_000_000 + 100_000 (sale) - 150_000 (purchase) - 30_000 (auto) - 20_000 (expense) - 10_000 (withdrawal) = 4_890_000
    const report = computeLedgerReconciliationFromData({
      gameId: "g1",
      actualBalance: 4_890_000n,
      operations: [
        op({ id: "o1", type: OperationType.OPENING_BALANCE, amount: 5_000_000n, balanceBefore: 0n, balanceAfter: 5_000_000n, createdAt: t(0), gameDay: 0 }),
        op({ id: "o2", type: OperationType.PURCHASE, amount: 150_000n, balanceBefore: 5_000_000n, balanceAfter: 4_850_000n, createdAt: t(1) }),
        op({ id: "o3", type: OperationType.SALE, amount: 100_000n, balanceBefore: 4_850_000n, balanceAfter: 4_950_000n, createdAt: t(2) }),
        op({ id: "o4", type: OperationType.AUTOMATION_PURCHASE, amount: 30_000n, balanceBefore: 4_950_000n, balanceAfter: 4_920_000n, createdAt: t(3) }),
        op({ id: "o5", type: OperationType.OPERATING_EXPENSE, amount: 20_000n, balanceBefore: 4_920_000n, balanceAfter: 4_900_000n, createdAt: t(4) }),
        op({ id: "o6", type: OperationType.OWNER_WITHDRAWAL, amount: 10_000n, balanceBefore: 4_900_000n, balanceAfter: 4_890_000n, createdAt: t(5) }),
      ],
    });
    expect(report.status).toBe("balanced");
    expect(report.totals.expectedBalance).toBe("4890000");
    expect(report.totals.difference).toBe("0");
  });
});
