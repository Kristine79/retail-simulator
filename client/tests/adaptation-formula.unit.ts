import test from "node:test";
import assert from "node:assert/strict";
import { computeAdaptationAnalysis, ADAPTATION_WINDOW_DAYS } from "../../server/src/services/adaptationFormula.ts";

const products = [
  { productId: "p1", productName: "Water" },
  { productId: "p2", productName: "Bread" },
];

test("window constant is 3 completed days", () => {
  assert.equal(ADAPTATION_WINDOW_DAYS, 3);
});

test("insufficient completed days => not applied, coefficients unchanged", () => {
  const r = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 10 },
    previousCoefficients: { p1: 1.1, p2: 0.9 },
    completedDays: 2,
  });
  assert.equal(r.applied, false);
  assert.equal(r.window.completedDaysRequired, 3);
  assert.equal(r.window.completedDays, 2);
  assert.equal(r.window.fromDay, -1); // 2-3
  assert.equal(r.window.toDay, 1);    // 2-1
  assert.equal(r.items.find(i=>i.productId==="p1")?.demandCoefficient, 1.1);
  assert.equal(r.items.find(i=>i.productId==="p2")?.demandCoefficient, 0.9);
  assert.equal(r.items.every(i=>i.changed === false), true);
});

test("no sales in completed window => not applied, coefficients unchanged", () => {
  const r = computeAdaptationAnalysis({
    products,
    soldByProduct: {},
    previousCoefficients: { p1: 1.1, p2: 1.0 },
    completedDays: 3,
  });
  assert.equal(r.applied, false);
  assert.equal(r.window.fromDay, 0);
  assert.equal(r.window.toDay, 2);
  assert.equal(r.items[0].soldQtyLastWindow, 0);
  assert.equal(r.items[0].ratio, null);
});

test("sales only in one day (but within window total) are analyzed by total window", () => {
  // soldByProduct is already aggregated over window; this represents all sales happening on one day.
  const r = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 6, p2: 0 },
    previousCoefficients: { p1: 1.0, p2: 1.0 },
    completedDays: 3,
  });
  assert.equal(r.applied, true);
  const p1 = r.items.find(i=>i.productId==="p1")!;
  const p2 = r.items.find(i=>i.productId==="p2")!;
  assert.equal(p1.soldQtyLastWindow, 6);
  assert.equal(p2.soldQtyLastWindow, 0);
  assert.equal(p1.demandCoefficient, 1.1); // above average
  assert.equal(p2.demandCoefficient, 0.9); // below average
});

test("uniform sales => coefficients stay 1.0", () => {
  const r = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 5, p2: 5 },
    previousCoefficients: { p1: 1.0, p2: 1.0 },
    completedDays: 4,
  });
  assert.equal(r.applied, true);
  assert.equal(r.items.every(i => i.demandCoefficient === 1.0), true);
  assert.equal(r.items.every(i => i.changed === false), true);
});

test("sharp growth / sharp drop hit coefficients 1.1 / 0.9", () => {
  const r = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 100, p2: 1 },
    previousCoefficients: { p1: 1.0, p2: 1.0 },
    completedDays: 3,
  });
  assert.equal(r.items.find(i=>i.productId==="p1")!.demandCoefficient, 1.1);
  assert.equal(r.items.find(i=>i.productId==="p2")!.demandCoefficient, 0.9);
});

test("multiple products and boundary ratios", () => {
  const r = computeAdaptationAnalysis({
    products: [
      { productId: "a", productName: "A" },
      { productId: "b", productName: "B" },
      { productId: "c", productName: "C" },
    ],
    // total 12, avg 4; a=4.8 ratio 1.2 => up, b=3.2 ratio 0.8 => down, c=4 ratio 1.0 => same
    soldByProduct: { a: 4.8, b: 3.2, c: 4 },
    previousCoefficients: { a: 1.0, b: 1.0, c: 1.0 },
    completedDays: 3,
  });
  assert.equal(r.applied, true);
  assert.equal(r.items.find(i=>i.productId==="a")!.demandCoefficient, 1.1);
  assert.equal(r.items.find(i=>i.productId==="b")!.demandCoefficient, 0.9);
  assert.equal(r.items.find(i=>i.productId==="c")!.demandCoefficient, 1.0);
});

test("coefficients are clamped to 0.8..1.2 range", () => {
  // formula only produces 0.9/1.0/1.1 so clamping is defensive; still verify bounds
  const r = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 1000, p2: 0 },
    previousCoefficients: { p1: 1.0, p2: 1.0 },
    completedDays: 3,
  });
  for (const item of r.items) {
    assert.equal(item.demandCoefficient >= 0.8 && item.demandCoefficient <= 1.2, true);
  }
});

test("reset after adaptation is represented by previous coefficients returning to 1.0 baseline", () => {
  const first = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 10, p2: 0 },
    previousCoefficients: { p1: 1.0, p2: 1.0 },
    completedDays: 3,
  });
  assert.equal(first.items.find(i=>i.productId==="p1")!.demandCoefficient, 1.1);
  // after reset, previous coefficients are 1.0 and low/no demand pushes down
  const afterReset = computeAdaptationAnalysis({
    products,
    soldByProduct: { p1: 0, p2: 10 },
    previousCoefficients: { p1: 1.0, p2: 1.0 },
    completedDays: 6,
  });
  assert.equal(afterReset.items.find(i=>i.productId==="p1")!.demandCoefficient, 0.9);
  assert.equal(afterReset.items.find(i=>i.productId==="p2")!.demandCoefficient, 1.1);
});
