import assert from "node:assert/strict";
import { demoApi, resetDemoState } from "./demoApi";

async function main() {
  // Demo Mode must not call backend API. Any accidental fetch is a failure.
  const originalFetch = (globalThis as any).fetch;
  (globalThis as any).fetch = async (...args: any[]) => {
    throw new Error(`Demo smoke: unexpected fetch call: ${String(args[0])}`);
  };

  try {
  resetDemoState();
  const g1 = await demoApi.getGame();
  assert.equal(g1.game.name, "Демо-игра: Ларёк у метро");
  assert.equal(g1.game.currentStage, "KIOSK");
  assert.equal(g1.game.currentDay, 2);
  assert.equal(g1.game.balance, "4553000");
  assert.equal(g1.game.initialBalance, "5000000");
  assert.equal(g1.game.stores.length, 1);
  assert.equal(g1.game.stores[0].name, "Ларёк у метро");

  const inv0 = await demoApi.getInventory(g1.game.stores[0].id, g1.game.id);
  const names = inv0.inventory.map(i => i.product.name);
  const coreNames = ["Вода 0.5 л","Хлеб","Молоко 1 л","Шоколад","Чипсы","Кофе баночный"];
  const extraKioskNames = ["Чай холодный","Йогурт","Булочка","Сок яблочный","Кефир 1 л","Печенье овсяное","Орехи","Жвачка","Вода 1 л","Круассан","Хлеб ржаной","Лимонад","Шоколад тёмный","Крекер","Молочный коктейль","Батончик"];
  assert.deepEqual(names, [...coreNames, ...extraKioskNames]);
  const prices = Object.fromEntries(inv0.inventory.map(i => [i.product.name, [i.product.purchasePrice, i.product.sellingPrice, i.quantity]]));
  assert.deepEqual(prices["Вода 0.5 л"], ["7000","13000",8]);
  assert.deepEqual(prices["Хлеб"], ["9000","15000",7]);
  assert.deepEqual(prices["Молоко 1 л"], ["11000","18000",6]);
  assert.deepEqual(prices["Шоколад"], ["12000","20000",5]);
  assert.deepEqual(prices["Чипсы"], ["10000","16000",6]);
  assert.deepEqual(prices["Кофе баночный"], ["15000","25000",4]);
  for (const name of extraKioskNames) {
    assert.equal(prices[name][2], 0, `extra kiosk product should start with qty 0: ${name}`);
  }

  const fin0 = await demoApi.getFinance(g1.game.id, g1.game.stores[0].id);
  assert.equal(fin0.reconciliation.matches, true);
  assert.equal(fin0.metrics.currentBalance, "4553000");

  const visit = await demoApi.nextCustomer(g1.game.stores[0].id, g1.game.id);
  assert.equal(visit.visit.status, "WAITING");
  const sale = await demoApi.sell({ gameId: g1.game.id, storeId: g1.game.stores[0].id, productId: visit.visit.productId, quantity: 1, allowPartial: true, customerVisitId: visit.visit.id });
  assert.ok(sale.operation);
  const invAfter = await demoApi.getInventory(g1.game.stores[0].id, g1.game.id);
  assert.ok(invAfter.inventory.every(i => i.quantity >= 0));
  const soldProductId = visit.visit.productId;
  const beforeQty = inv0.inventory.find(i => i.productId === soldProductId)?.quantity ?? 0;
  const afterQty = invAfter.inventory.find(i => i.productId === soldProductId)?.quantity ?? 0;
  const soldQty = (sale as any).sale?.items?.[0]?.quantity ?? 0;
  if (soldQty > 0) assert.equal(afterQty, beforeQty - soldQty, "sale should decrease inventory");

  const balBeforePurchase = (await demoApi.getGame()).game.balance;
  const purchaseRes = await demoApi.purchase({ gameId: g1.game.id, storeId: g1.game.stores[0].id, items: [{ productId: "p-water", quantity: 2 }] });
  const balAfterPurchase = (await demoApi.getGame()).game.balance;
  assert.equal(BigInt(balAfterPurchase) < BigInt(balBeforePurchase), true, "purchase should decrease balance");
  assert.ok(purchaseRes.operation?.id, "purchase should return operation");
  const invAfterPurchase = await demoApi.getInventory(g1.game.stores[0].id, g1.game.id);
  const waterAfterPurchase = invAfterPurchase.inventory.find(i => i.productId === "p-water")?.quantity ?? 0;
  const waterAfterSale = invAfter.inventory.find(i => i.productId === "p-water")?.quantity ?? 0;
  assert.equal(waterAfterPurchase, waterAfterSale + 2, "purchase should increase stock");

  const day = await demoApi.advanceDay(g1.game.id, "day-key-1");
  assert.equal(day.idempotent, false);
  const day2 = await demoApi.advanceDay(g1.game.id, "day-key-1");
  assert.equal(day2.idempotent, true);

  // upgrade to STORE
  // satisfy conditions
  for (let i=0;i<8;i++) { const v = await demoApi.nextCustomer(g1.game.stores[0].id, g1.game.id); try { await demoApi.sell({gameId:g1.game.id,storeId:g1.game.stores[0].id,productId:v.visit.productId,quantity:1,allowPartial:true,customerVisitId:v.visit.id}); } catch {} }
  let st = (await demoApi.getProgression(g1.game.id)).status;
  if (st.canUpgrade) await demoApi.upgradeStage(g1.game.id);
  const g2 = await demoApi.getGame();
  assert.equal(g2.game.currentStage, "STORE");
  const invStore = await demoApi.getInventory(g2.game.stores[0].id, g2.game.id);
  const namesStore = invStore.inventory.map(i=>i.product.name);
  for (const n of ["Вода 0.5 л","Хлеб","Молоко 1 л","Шоколад","Чипсы","Кофе баночный","Сметана","Печенье","Сок 1 л"]) assert.ok(namesStore.includes(n), n);
  // new items must be qty 0
  assert.equal(invStore.inventory.find(i=>i.product.name==="Сметана")?.quantity, 0);
  assert.equal(invStore.inventory.find(i=>i.product.name==="Печенье")?.quantity, 0);
  assert.equal(invStore.inventory.find(i=>i.product.name==="Сок 1 л")?.quantity, 0);

  // buy new item and simulate
  await demoApi.purchase({ gameId:g2.game.id, storeId:g2.game.stores[0].id, items:[{productId:"p-cream", quantity:5}] });
  const sim = await demoApi.simulate({ gameId: g2.game.id, storeId: g2.game.stores[0].id, days: 2, customersPerDay: 3 }, "sim-1");
  assert.equal(sim.result.daysSimulated, 2);

  // reach CHAIN
  let guard=0;
  while ((await demoApi.getProgression(g2.game.id)).status.nextStage && guard<20) {
    guard++; const stp = (await demoApi.getProgression(g2.game.id)).status;
    if (stp.canUpgrade) { const up = await demoApi.upgradeStage(g2.game.id); if (up.to === "CHAIN") break; }
    else { await demoApi.advanceDay(g2.game.id, `k-${guard}-${Math.random()}`); const v = await demoApi.nextCustomer(g2.game.stores[0].id, g2.game.id); try { await demoApi.sell({gameId:g2.game.id,storeId:g2.game.stores[0].id,productId:v.visit.productId,quantity:1,allowPartial:true,customerVisitId:v.visit.id}); } catch {} }
  }
  const g3 = await demoApi.getGame();
  assert.equal(g3.game.currentStage, "CHAIN");
  const b1 = await demoApi.openBranch(g2.game.id, "branch-1");
  const b2 = await demoApi.openBranch(g2.game.id, "branch-2");
  const g4 = await demoApi.getGame();
  assert.equal(g4.game.stores.length, 3);
  const invB = await demoApi.getInventory(b2.store.id, g2.game.id);
  assert.ok(invB.inventory.length >= 9);
  assert.ok(invB.inventory.every(i=>i.quantity===0));

  const finEnd = await demoApi.getFinance(g2.game.id);
  assert.equal(finEnd.reconciliation.matches, true);

  resetDemoState();
  const gReset = await demoApi.getGame();
  assert.equal(gReset.game.currentDay, 2);
  assert.equal(gReset.game.balance, "4553000");
  console.log("DEMO_SMOKE_OK");
  } finally {
    (globalThis as any).fetch = originalFetch;
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
