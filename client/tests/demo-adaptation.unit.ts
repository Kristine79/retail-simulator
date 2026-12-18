import test from "node:test";
import assert from "node:assert/strict";

// demoApi uses localStorage when available; in Node it's undefined so it falls back to initial state.
import { demoApi, getDemoState, resetDemoState } from "../src/demo/demoApi.ts";

function fresh() {
  resetDemoState();
  const s = getDemoState();
  const storeId = s.game.stores[0].id;
  const gameId = s.game.id;
  return { s, storeId, gameId };
}

test("status window matches server contract (completedDays=currentDay, window=currentDay-3..currentDay-1)", async () => {
  const { storeId, gameId } = fresh();
  const r: any = await demoApi.getDemandCoefficients(storeId, gameId);
  // initial demo state: currentDay=2
  assert.equal(r.status.completedDays, 2);
  assert.equal(r.status.completedDaysRequired, 3);
  assert.equal(r.status.window.fromDay, -1); // 2-3
  assert.equal(r.status.window.toDay, 1);    // 2-1
});

test("not enough completed days (<3): window sales are not counted (gated like server)", async () => {
  const { storeId, gameId } = fresh();
  const r: any = await demoApi.getDemandCoefficients(storeId, gameId);
  assert.equal(r.status.completedDays < 3, true);
  assert.equal(r.status.windowHasSales, false);
  assert.equal(r.status.totalSoldInWindow, 0);
  // but overall sales fact can still exist
  assert.equal(r.status.hasSales, true);
});

test("exactly 3 completed days: window is last 3 completed days (0..2)", async () => {
  const { storeId, gameId } = fresh();
  await demoApi.advanceDay(gameId); // day becomes 3
  const r: any = await demoApi.getDemandCoefficients(storeId, gameId);
  assert.equal(r.status.completedDays, 3);
  assert.equal(r.status.window.fromDay, 0);
  assert.equal(r.status.window.toDay, 2);
  // initial sales were on day 1, so window 0..2 includes them
  assert.equal(r.status.windowHasSales, true);
  assert.equal(r.status.totalSoldInWindow > 0, true);
});

test("no sales in window but sales exist overall => windowHasSales false, hasSales true", async () => {
  const { storeId, gameId, s } = fresh();
  // Move sales out of the 3-day completed window (0..2) by putting them on day 99
  for (const op of s.operations) {
    if (op.type === "SALE") op.gameDay = 99;
  }
  // Advance to day 3 so window is 0..2 (gated open)
  await demoApi.advanceDay(gameId);
  const r: any = await demoApi.getDemandCoefficients(storeId, gameId);
  assert.equal(r.status.completedDays, 3);
  assert.equal(r.status.window.fromDay, 0);
  assert.equal(r.status.window.toDay, 2);
  assert.equal(r.status.hasSales, true); // sales exist overall
  assert.equal(r.status.windowHasSales, false);
  assert.equal(r.status.totalSoldInWindow, 0);
});

test("resetDemand resets params but preserves sales history and appends RESET logs", async () => {
  const { storeId, gameId } = fresh();
  const s = getDemoState();
  s.demandCoeffs[0].demandCoefficient = 1.1;
  s.demandCoeffs[0].observationsCount = 2;
  const salesBefore = s.operations.filter((o: any) => o.type === "SALE").length;
  const logsBefore = s.demandLogs.length;

  const res: any = await demoApi.resetDemand({ gameId, storeId });
  const after = getDemoState();

  assert.equal(res.ok, true);
  assert.equal(res.resetCount >= 1, true);
  assert.equal(after.demandCoeffs[0].demandCoefficient, 1.0);
  assert.equal(after.demandCoeffs[0].baseCoefficient, 1.0);
  assert.equal(after.demandCoeffs[0].observationsCount, 0);
  // sales history preserved
  const salesAfter = after.operations.filter((o: any) => o.type === "SALE").length;
  assert.equal(salesAfter, salesBefore);
  // logs preserved/appended (not wiped) and RESET entry exists
  assert.equal(after.demandLogs.length >= logsBefore + 1, true);
  assert.equal(after.demandLogs[0].reason, "Сброс коэффициентов к 1.0");
  assert.equal(after.demandResult, null);
});
