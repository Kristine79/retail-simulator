import test from "node:test";
import assert from "node:assert/strict";
import { demoApi, resetDemoState } from "../src/demo/demoApi.ts";

test("fresh demo initial operations have deterministic increasing timestamps and balanced reconciliation", async () => {
  resetDemoState();
  const game = await demoApi.getGame();
  const storeId = game.game.stores[0].id;
  const gameId = game.game.id;

  const ops = await demoApi.getOperations({ gameId, storeId, page: 1, limit: 100 });
  const items = ops.items.slice().sort((a: any, b: any) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  }); // chronological order, same key as reconciliation

  assert.equal(items.length, 5);
  assert.deepEqual(items.map((o: any) => o.type), [
    "OPENING_BALANCE",
    "PURCHASE",
    "SALE",
    "SALE",
    "OPERATING_EXPENSE",
  ]);

  const timestamps = items.map((o: any) => Date.parse(o.createdAt));
  for (let i = 1; i < timestamps.length; i++) {
    assert.equal(timestamps[i] > timestamps[i - 1], true, `operation timestamps must increase: ${items[i - 1].id} -> ${items[i].id}`);
  }

  // Balance chain should be continuous in chronological order.
  for (let i = 1; i < items.length; i++) {
    assert.equal(items[i].balanceBefore, items[i - 1].balanceAfter, `balance chain must be continuous at ${items[i].id}`);
  }

  const finance = await demoApi.getFinance(gameId, storeId);
  assert.equal(finance.reconciliation.status, "balanced");
  assert.equal(finance.reconciliation.matches, true);
  assert.equal(finance.reconciliation.difference, "0");
  assert.equal(finance.reconciliation.checks.chainConsistent, true);
  assert.equal(finance.reconciliation.checks.lastOperationMatchesGameBalance, true);
});