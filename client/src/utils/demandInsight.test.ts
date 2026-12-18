import test from "node:test";
import assert from "node:assert/strict";
import { computeDemandInsight } from "./demandInsight.ts";

const base = {
  demandResult: null,
  demandCoeffs: [],
  demandStatus: null,
  salesCount: 0,
  currentDay: 0,
};

test("State A: no sales at all -> wait for first sales", () => {
  const r = computeDemandInsight({
    ...base,
    salesCount: 0,
    demandStatus: { hasSales: false, totalSalesCount: 0, completedDays: 0, completedDaysRequired: 3, window: { fromDay: -3, toDay: -1 }, windowHasSales: false, totalSoldInWindow: 0 },
  });
  assert.equal(r.hasRealSales, false);
  assert.equal(r.popularName, null);
  assert.equal(r.hasCoeffChange, false);
});

test("State B: sales exist but < 3 completed game days -> sales exist, adaptation not ready", () => {
  const r = computeDemandInsight({
    ...base,
    salesCount: 2, // number of sales (receipts), not units
    currentDay: 1,
    demandStatus: { hasSales: true, totalSalesCount: 2, completedDays: 1, completedDaysRequired: 3, window: { fromDay: -2, toDay: 0 }, windowHasSales: false, totalSoldInWindow: 0 },
  });
  assert.equal(r.hasRealSales, true);
  assert.equal(r.hasEnoughDaysForAdaptation, false);
  assert.equal(r.hasCoeffChange, false);
});

test("State C: >= 3 completed days and analysis result has real coeff change", () => {
  const r = computeDemandInsight({
    ...base,
    salesCount: 10,
    currentDay: 5,
    demandStatus: { hasSales: true, totalSalesCount: 10, completedDays: 5, completedDaysRequired: 3, window: { fromDay: 2, toDay: 4 }, windowHasSales: true, totalSoldInWindow: 12 },
    demandResult: {
      applied: true,
      reason: "ok",
      window: { fromDay: 2, toDay: 4, completedDaysRequired: 3, completedDays: 5 },
      items: [
        { productId: "p1", productName: "Milk", demandCoefficient: 1.1, previousCoefficient: 1.0, soldQtyLastWindow: 8, avgSoldQty: 4, ratio: 2, reason: "up", changed: true },
        { productId: "p2", productName: "Bread", demandCoefficient: 1.0, previousCoefficient: 1.0, soldQtyLastWindow: 2, avgSoldQty: 4, ratio: 0.5, reason: "same", changed: false },
      ],
    },
  });
  assert.equal(r.hasRealSales, true);
  assert.equal(r.hasEnoughDaysForAdaptation, true);
  assert.equal(r.popularName, "Milk");
  assert.equal(r.hasCoeffChange, true);
  assert.ok(Math.abs((r.changePct ?? 0) - 10) < 0.001);
});

test("sales exist in another store must not count when status is for current store (no sales here)", () => {
  const r = computeDemandInsight({
    ...base,
    salesCount: 0, // finance for selected store shows no sales
    currentDay: 4,
    demandStatus: { hasSales: false, totalSalesCount: 0, completedDays: 4, completedDaysRequired: 3, window: { fromDay: 1, toDay: 3 }, windowHasSales: false, totalSoldInWindow: 0 },
  });
  assert.equal(r.hasRealSales, false);
  assert.equal(r.popularName, null);
});

test("switching stores: status with sales shows sales exist", () => {
  const r = computeDemandInsight({
    ...base,
    salesCount: 3,
    currentDay: 4,
    demandStatus: { hasSales: true, totalSalesCount: 3, completedDays: 4, completedDaysRequired: 3, window: { fromDay: 1, toDay: 3 }, windowHasSales: true, totalSoldInWindow: 5 },
  });
  assert.equal(r.hasRealSales, true);
  assert.equal(r.hasEnoughDaysForAdaptation, true);
});

test("sales exist but no analysis result yet (>=3 days) -> no fake coeff change", () => {
  const r = computeDemandInsight({
    ...base,
    salesCount: 5,
    currentDay: 3,
    demandStatus: { hasSales: true, totalSalesCount: 5, completedDays: 3, completedDaysRequired: 3, window: { fromDay: 0, toDay: 2 }, windowHasSales: true, totalSoldInWindow: 5 },
    demandResult: null,
    demandCoeffs: [{ productId: "p1", productName: "Water", demandCoefficient: 1.0 }],
  });
  assert.equal(r.hasRealSales, true);
  assert.equal(r.hasEnoughDaysForAdaptation, true);
  assert.equal(r.hasCoeffChange, false);
  assert.equal(r.popularName, null); // no analysis window items, coeff is 1.0
});

test("demo-like: sales exist (finance) but status missing falls back to salesCount", () => {
  const r = computeDemandInsight({ ...base, salesCount: 4, currentDay: 2, demandStatus: null });
  assert.equal(r.hasRealSales, true);
  assert.equal(r.hasEnoughDaysForAdaptation, false);
});

test("new sale updates board state (before/after)", () => {
  const before = computeDemandInsight({ ...base, salesCount: 0, currentDay: 1, demandStatus: { hasSales: false, totalSalesCount: 0, completedDays: 1, completedDaysRequired: 3, window: { fromDay: -2, toDay: 0 }, windowHasSales: false, totalSoldInWindow: 0 } });
  const after = computeDemandInsight({ ...base, salesCount: 1, currentDay: 1, demandStatus: { hasSales: true, totalSalesCount: 1, completedDays: 1, completedDaysRequired: 3, window: { fromDay: -2, toDay: 0 }, windowHasSales: false, totalSoldInWindow: 0 } });
  assert.equal(before.hasRealSales, false);
  assert.equal(after.hasRealSales, true);
  assert.equal(after.hasEnoughDaysForAdaptation, false);
});
