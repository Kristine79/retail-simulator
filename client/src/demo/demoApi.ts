import type { AutomationLog, AutomationRule, CustomerVisit, FinanceSummary, Game, InventoryItem, Operation, Product, SimulationResult } from "../types/game";
import { computeLedgerConsistencyReport, computeLedgerReconciliation } from "../utils/ledgerReconciliation";
import { DEMO_STORAGE_KEY } from "./keys";
import { computeAdaptationAnalysis, ADAPTATION_WINDOW_DAYS } from "../../../server/src/services/adaptationFormula.ts";

type StoreKind = "KIOSK" | "SHOP" | "BRANCH";

type DemoProduct = { id: string; name: string; category: string; description: string; purchasePrice: string; sellingPrice: string; isActive: boolean };
type DemoInv = { id: string; storeId: string; productId: string; quantity: number; averageCost: string; product: DemoProduct };
type DemoStore = { id: string; gameId: string; name: string; type: StoreKind; stage: string };
type DemoCustomer = { id: string; name: string; archetype: string; avatar: string };
type DemoRule = { id: string; storeId: string; productId: string; isEnabled: boolean; minimumStock: number; orderQuantity: number; product: DemoProduct; logs: AutomationLog[] };

type DemoAutoSettings = { enabled: boolean; reserveBalance: string };

type DemoState = {
  version: 1;
  game: { id: string; name: string; currentStage: "KIOSK"|"STORE"|"CHAIN"; currentDay: number; balance: string; initialBalance: string; stores: DemoStore[] };
  products: DemoProduct[];
  inventory: DemoInv[];
  customers: DemoCustomer[];
  visits: (CustomerVisit & { storeId: string })[];
  operations: any[];
  rules: DemoRule[];
  autoLogs: AutomationLog[];
  demandCoeffs: Array<{ productId: string; productName: string; demandCoefficient: number; baseCoefficient: number; observationsCount: number; updatedAt: string | null }>;
  demandLogs: any[];
  demandResult: any | null;
  lastVisitIndex: number;
  seenIdempotency: Record<string, any>;
  autoSettingsByStore: Record<string, DemoAutoSettings>;
};

const nowIso = () => new Date().toISOString();
let _lastOpTs = 0;
const nextOpTs = () => {
  const t = Date.now();
  _lastOpTs = Math.max(t, _lastOpTs + 1);
  return new Date(_lastOpTs).toISOString();
};
const rub = (r: number) => String(Math.round(r * 100));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
const opId = () => uid("op");

function p(id:string,name:string,category:string,description:string,buy:number,sell:number): DemoProduct {
  return { id, name, category, description, purchasePrice: rub(buy), sellingPrice: rub(sell), isActive: true };
}

// Required assortment (agreed)
const KIOSK_PRODUCTS: DemoProduct[] = [
  p("p-water","Вода 0.5 л","Напитки","Питьевая вода",70,130),
  p("p-bread","Хлеб","Хлеб","Белый батон",90,150),
  p("p-milk","Молоко 1 л","Молочка","Молоко 3.2%",110,180),
  p("p-choco","Шоколад","Сладости","Плитка молочного шоколада",120,200),
  p("p-chips","Чипсы","Снэки","Картофельные чипсы",100,160),
  p("p-coffee","Кофе баночный","Напитки","Холодный кофе",150,250),
];
const KIOSK_EXTRA_PRODUCTS: DemoProduct[] = [
  p("p-tea","Чай холодный","Напитки","Чай 0.5 л",80,140),
  p("p-yogurt","Йогурт","Молочка","Питьевой йогурт",70,130),
  p("p-bun","Булочка","Хлеб","Сдобная булочка",60,110),
  p("p-juice2","Сок яблочный","Напитки","Сок 0.2 л",60,110),
  p("p-kefir","Кефир 1 л","Молочка","Кефир 2.5%",95,150),
  p("p-cookie2","Печенье овсяное","Сладости","Овсяное печенье",70,120),
  p("p-nuts","Орехи","Снэки","Арахис жареный",90,160),
  p("p-gum","Жвачка","Сладости","Жевательная резинка",40,80),
  p("p-water2","Вода 1 л","Напитки","Питьевая вода 1 л",90,150),
  p("p-croissant","Круассан","Хлеб","Круассан классический",85,150),
  p("p-rye","Хлеб ржаной","Хлеб","Ржаной хлеб",80,140),
  p("p-soda","Лимонад","Напитки","Газированный напиток",75,130),
  p("p-choco2","Шоколад тёмный","Сладости","Горький шоколад",130,210),
  p("p-crackers","Крекер","Снэки","Солёный крекер",65,120),
  p("p-milkshake","Молочный коктейль","Молочка","Коктейль ванильный",120,190),
  p("p-bar","Батончик","Сладости","Шоколадный батончик",70,130),
];
const STORE_EXTRA_PRODUCTS: DemoProduct[] = [
  p("p-cream","Сметана","Молочка","Сметана для еды",110,170),
  p("p-cookie","Печенье","Сладости","Песочное печенье",80,130),
  p("p-juice","Сок 1 л","Напитки","Фруктовый сок",140,220),
];

function makeInitialState(): DemoState {
  const gameId = "demo-game";
  const store1: DemoStore = { id: "demo-store-1", gameId, name: "Ларёк у метро", type: "KIOSK", stage: "KIOSK" };
  const products: DemoProduct[] = clone([...KIOSK_PRODUCTS, ...KIOSK_EXTRA_PRODUCTS]);
  const inv = (storeId: string, qtys: Record<string, number>): DemoInv[] => products.filter(pr=>qtys[pr.id]!==undefined).map(pr => ({
    id: `inv_${storeId}_${pr.id}`, storeId, productId: pr.id, quantity: qtys[pr.id], averageCost: pr.purchasePrice, product: pr,
  }));
  const customers: DemoCustomer[] = [
    { id:"c1", name:"Анна", archetype:"student", avatar:"🎓" },
    { id:"c2", name:"Игорь", archetype:"worker", avatar:"🧰" },
    { id:"c3", name:"Марина", archetype:"office", avatar:"💼" },
    { id:"c4", name:"Дед Борис", archetype:"senior", avatar:"👴" },
    { id:"c5", name:"Семья", archetype:"family", avatar:"👨‍👩‍👧" },
  ];
  // Consistent initial economics:
  // Opening: 50 000.00
  // Purchase day 1: Вода 10*70=700 + Хлеб 8*90=720 + Молоко 6*110=660 + Шоколад 5*120=600 + Чипсы 6*100=600 + Кофе 4*150=600 = 3 880.00 => balance 46 120.00
  // Sale day 1: Вода 2*130=260 (COGS 140) => 46 380.00
  // Sale day 1: Хлеб 1*150=150 (COGS 90) => 46 530.00
  // Expense day 1: Аренда 1 000.00 => 45 530.00
  // Deterministic, strictly increasing timestamps keep ledger chain order stable in reconciliation.
  const t0 = Date.parse("2026-04-01T08:00:00.000Z");
  const ts = (n: number) => new Date(t0 + n * 60_000).toISOString();
  const operations: any[] = [
    { id: opId(), type:"OPENING_BALANCE", amount:"5000000", balanceBefore:"0", balanceAfter:"5000000", description:"Начальный баланс", createdAt: ts(0), gameDay:0, storeId: store1.id, store:{id:store1.id,name:store1.name} },
    { id: opId(), type:"PURCHASE", amount:"388000", balanceBefore:"5000000", balanceAfter:"4612000", description:"Закупка: Вода 0.5 л x10, Хлеб x8, Молоко 1 л x6, Шоколад x5, Чипсы x6, Кофе баночный x4", createdAt: ts(1), gameDay:1, storeId: store1.id, store:{id:store1.id,name:store1.name} },
    { id: opId(), type:"SALE", amount:"26000", cogsAmount:"14000", balanceBefore:"4612000", balanceAfter:"4638000", description:"Продажа: Вода 0.5 л x2", createdAt: ts(2), gameDay:1, storeId: store1.id, store:{id:store1.id,name:store1.name} },
    { id: opId(), type:"SALE", amount:"15000", cogsAmount:"9000", balanceBefore:"4638000", balanceAfter:"4653000", description:"Продажа: Хлеб x1", createdAt: ts(3), gameDay:1, storeId: store1.id, store:{id:store1.id,name:store1.name} },
    { id: opId(), type:"OPERATING_EXPENSE", amount:"100000", balanceBefore:"4653000", balanceAfter:"4553000", description:"Расход (RENT): Аренда за день", createdAt: ts(4), gameDay:1, storeId: store1.id, store:{id:store1.id,name:store1.name} },
  ];
  _lastOpTs = Math.max(_lastOpTs, ...operations.map((o) => Date.parse(String(o.createdAt))).filter(Number.isFinite));
  const visits: DemoState["visits"] = [
    { id:"v1", storeId:store1.id, customerId:"c1", productId:"p-water", requestedQty:2, servedQty:2, unmetQty:0, status:"SERVED", note:"Анна купила Вода 0.5 л x2", createdAt: nowIso(), customer: customers[0], product: products[0] },
    { id:"v2", storeId:store1.id, customerId:"c3", productId:"p-bread", requestedQty:1, servedQty:1, unmetQty:0, status:"SERVED", note:"Марина купила Хлеб x1", createdAt: nowIso(), customer: customers[2], product: products[1] },
  ];
  return {
    version: 1,
    game: { id: gameId, name: "Демо-игра: Ларёк у метро", currentStage:"KIOSK", currentDay: 2, balance:"4553000", initialBalance:"5000000", stores:[store1] },
    products,
    inventory: inv(store1.id, { "p-water": 8, "p-bread": 7, "p-milk": 6, "p-choco": 5, "p-chips": 6, "p-coffee": 4, "p-tea": 0, "p-yogurt": 0, "p-bun": 0, "p-juice2": 0, "p-kefir": 0, "p-cookie2": 0, "p-nuts": 0, "p-gum": 0, "p-water2": 0, "p-croissant": 0, "p-rye": 0, "p-soda": 0, "p-choco2": 0, "p-crackers": 0, "p-milkshake": 0, "p-bar": 0 }),
    customers,
    visits,
    operations,
    rules: [],
    autoLogs: [],
    demandCoeffs: products.map(pr => ({ productId: pr.id, productName: pr.name, demandCoefficient: 1.0, baseCoefficient: 1.0, observationsCount: 0, updatedAt: null })),
    demandLogs: [],
    demandResult: null,
    lastVisitIndex: 0,
    seenIdempotency: {},
    autoSettingsByStore: { [store1.id]: { enabled: true, reserveBalance: "0" } },
  };
}

function loadState(): DemoState {
  try {
    if (typeof localStorage === "undefined") return makeInitialState();
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return makeInitialState();
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !parsed.game?.id) return makeInitialState();
    const st = parsed as DemoState;
    if (!st.autoSettingsByStore || typeof st.autoSettingsByStore !== "object") st.autoSettingsByStore = {};
    for (const store of st.game?.stores ?? []) {
      const cur = (st.autoSettingsByStore as any)[store.id] ?? {};
      (st.autoSettingsByStore as any)[store.id] = {
        enabled: cur.enabled !== false,
        reserveBalance: typeof cur.reserveBalance === "string" ? cur.reserveBalance : String(cur.reserveBalance ?? "0"),
      };
    }
    // Ensure demo catalog products exist in saved state (qty 0 for new ones), without changing existing balances.
    const catalog: DemoProduct[] = [...KIOSK_PRODUCTS, ...KIOSK_EXTRA_PRODUCTS, ...STORE_EXTRA_PRODUCTS];
    for (const prod of catalog) {
      if (!st.products.find((p: any) => p.id === prod.id)) st.products.push(clone(prod));
      for (const store of st.game?.stores ?? []) {
        if (!st.inventory.find((i: any) => i.storeId === store.id && i.productId === prod.id)) {
          st.inventory.push({ id: `inv_${store.id}_${prod.id}`, storeId: store.id, productId: prod.id, quantity: 0, averageCost: prod.purchasePrice, product: clone(prod) } as any);
        }
      }
    }
    return st;
  } catch {
    return makeInitialState();
  }
}

let state: DemoState = loadState();
function save() { try { if (typeof localStorage !== "undefined") localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state)); } catch {} }
function resetState() { state = makeInitialState(); save(); return state; }
function getState() { return state; }

function storeById(storeId: string) {
  const s = state.game.stores.find(x => x.id === storeId);
  if (!s) throw Object.assign(new Error("Магазин не найден в этой игре"), { code:"STORE_NOT_FOUND", status:404 });
  return s;
}
function invFor(storeId: string) { return state.inventory.filter(i => i.storeId === storeId).map(clone); }
function pushOp(op: any) {
  const createdAt = op.createdAt ?? nextOpTs();
  // Keep monotonic timestamps for deterministic ledger ordering when many ops are created within the same millisecond.
  const createdAtMs = Date.parse(createdAt);
  if (Number.isFinite(createdAtMs)) _lastOpTs = Math.max(_lastOpTs, createdAtMs);
  const full: any = { id: op.id ?? opId(), ...op, createdAt };
  if (full.store?.id && !full.storeId) full.storeId = full.store.id;
  state.operations.unshift(full);
  return full;
}
function recalcFinance(storeId?: string): FinanceSummary {
  const ops = state.operations.filter((o:any) => !storeId || o.storeId === storeId || o.store?.id === storeId);
  const sum = (t: string) => ops.filter(o => o.type === t).reduce((a,o)=>a+BigInt(o.amount as any),0n);
  const revenue = sum("SALE");
  const purchases = sum("PURCHASE") + sum("AUTOMATION_PURCHASE");
  const expenses = sum("OPERATING_EXPENSE");
  const withdrawals = sum("OWNER_WITHDRAWAL");
  const cogs = ops.filter(o=>o.type==="SALE").reduce((a,o)=>a + BigInt((o as any).cogsAmount ?? Math.round(Number(o.amount)*0.6)), 0n);
  const gross = revenue - cogs;
  const net = gross - expenses;
  const toS = (v: bigint | number) => v.toString();
  // Reconciliation uses the full game ledger (balance is shared across stores), same as the server.
  const reconciliation = computeLedgerReconciliation({
    gameId: state.game.id,
    storeId: storeId ?? null,
    actualBalance: state.game.balance,
    operations: state.operations as any,
  });
  return {
    metrics: {
      revenue: toS(revenue), cogs: toS(cogs), grossProfit: toS(gross), operatingExpenses: toS(expenses), netProfit: toS(net),
      purchasesTotal: toS(purchases), withdrawalsTotal: toS(withdrawals), currentBalance: state.game.balance, initialBalance: state.game.initialBalance,
      salesCount: ops.filter(o=>o.type==="SALE").length, purchasesCount: ops.filter(o=>o.type==="PURCHASE"||o.type==="AUTOMATION_PURCHASE").length,
    },
    reconciliation,
  };
}

function progressionStatus() {
  const g = state.game;
  const revenue = state.operations.filter(o=>o.type==="SALE").reduce((a,o)=>a+Number(o.amount),0);
  const salesCount = state.operations.filter(o=>o.type==="SALE").length;
  const day = g.currentDay;
  if (g.currentStage === "KIOSK") {
    const conditions = [
      { key:"days", label:`Пройдено дней: ${day} / 1`, met: day >= 1, current:String(day), target:"1" },
      { key:"sales", label:`Выручка: ${(revenue/100).toFixed(2)} ₽ / 500.00 ₽ или продажи ${salesCount} / 2`, met: revenue >= 50000 || salesCount >= 2, current:String(revenue), target:"50000", salesCount, minSalesCount:2 },
    ];
    return { gameId:g.id, currentStage:"KIOSK", currentStageLabel:"Ларёк", nextStage:"STORE", nextStageLabel:"Магазин", canUpgrade: conditions.every(c=>c.met), conditions, metrics:{ day, balance:g.balance, revenue:String(revenue), salesCount }, storesCount:g.stores.length, maxStores:3, branchOpenCost:"200000", canOpenBranch:false, unlocked:["Одна торговая точка (ларёк)","Базовый ассортимент","Ручные покупки, симуляция, автоматизация, аналитика"], nextUnlocks:["Расширенный ассортимент товаров","Улучшенная вместимость магазина","Подготовка к сети"] };
  }
  if (g.currentStage === "STORE") {
    const conditions = [
      { key:"days", label:`Пройдено дней: ${day} / 2`, met: day >= 2, current:String(day), target:"2" },
      { key:"revenue", label:`Выручка: ${(revenue/100).toFixed(2)} ₽ / 2000.00 ₽`, met: revenue >= 200000, current:String(revenue), target:"200000" },
    ];
    return { gameId:g.id, currentStage:"STORE", currentStageLabel:"Магазин", nextStage:"CHAIN", nextStageLabel:"Торговая сеть", canUpgrade: conditions.every(c=>c.met), conditions, metrics:{ day, balance:g.balance, revenue:String(revenue), salesCount }, storesCount:g.stores.length, maxStores:3, branchOpenCost:"200000", canOpenBranch:false, unlocked:["Расширенный ассортимент товаров","Улучшенная вместимость магазина","Стабильный ларёк"], nextUnlocks:["Открытие дополнительных торговых точек","Управление сетью магазинов (переключение точек)"] };
  }
  const canOpenBranch = g.stores.length < 3 && Number(g.balance) >= 200000;
  return { gameId:g.id, currentStage:"CHAIN", currentStageLabel:"Торговая сеть", nextStage:null, nextStageLabel:null, canUpgrade:false, conditions:[], metrics:{ day, balance:g.balance, revenue:String(revenue), salesCount }, storesCount:g.stores.length, maxStores:3, branchOpenCost:"200000", canOpenBranch, unlocked:["Торговая сеть","Открытие дополнительных точек (до 3 всего)","Расширенный ассортимент и управление"], nextUnlocks:[] };
}

function ensureStoreInGame(storeId: string, gameId: string) {
  if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
  return storeById(storeId);
}

function makeVisit(storeId: string): CustomerVisit {
  storeById(storeId);
  const inv = state.inventory.filter(i => i.storeId === storeId && i.product.isActive && i.quantity > 0);
  const pool = inv.length > 0 ? inv : state.inventory.filter(i => i.storeId === storeId && i.product.isActive);
  const customer = state.customers[state.lastVisitIndex % state.customers.length];
  state.lastVisitIndex += 1;
  const product = (pool[state.lastVisitIndex % Math.max(1, pool.length)]?.product) ?? state.products[0];
  const requestedQty = ((state.lastVisitIndex % 3) + 1);
  const v: any = { id: uid("visit"), storeId, customerId: customer.id, productId: product.id, requestedQty, servedQty: 0, unmetQty: 0, status: "WAITING", note: `${customer.name} хочет купить ${product.name} x${requestedQty}`, createdAt: nowIso(), customer: clone(customer), product: clone(product) };
  state.visits.unshift(v);
  save();
  return v;
}

function addLog(ruleId: string, status: "SUCCESS"|"FAILED"|"SKIPPED", message: string, metadata?: any) {
  const log: any = { id: uid("alog"), ruleId, status, message, metadata, createdAt: nowIso() };
  state.autoLogs.unshift(log);
  return log;
}

function ensureAutoSettings(storeId: string) {
  if (!state.autoSettingsByStore) state.autoSettingsByStore = {};
  if (!state.autoSettingsByStore[storeId]) state.autoSettingsByStore[storeId] = { enabled: true, reserveBalance: "0" };
  const cur = state.autoSettingsByStore[storeId] as any;
  state.autoSettingsByStore[storeId] = {
    enabled: cur.enabled !== false,
    reserveBalance: typeof cur.reserveBalance === "string" ? cur.reserveBalance : String(cur.reserveBalance ?? "0"),
  };
  return state.autoSettingsByStore[storeId];
}

function runAutoForProduct(storeId: string, productId: string) {
  const settings = ensureAutoSettings(storeId);
  if (settings.enabled === false) return;
  const rule = state.rules.find(r => r.storeId === storeId && r.productId === productId && r.isEnabled);
  if (!rule) return;
  const inv = state.inventory.find(i => i.storeId === storeId && i.productId === productId);
  if (!inv || inv.quantity > rule.minimumStock) return;
  const qty = Math.max(1, rule.orderQuantity);
  const cost = BigInt(inv.averageCost || inv.product.purchasePrice) * BigInt(qty);
  const bal = BigInt(state.game.balance);
  const reserve = BigInt(settings.reserveBalance || "0");
  if (bal - cost < reserve) {
    addLog(rule.id, "FAILED", `Автозакупка: недостаточно средств с учётом резерва для ${inv.product.name}`, { productId, qty, reserve: reserve.toString(), required: cost.toString(), available: bal.toString() });
    return;
  }
  const before = state.game.balance;
  state.game.balance = String(bal - cost);
  inv.quantity += qty;
  const op = pushOp({ type:"AUTOMATION_PURCHASE", amount:String(cost), balanceBefore: before, balanceAfter: state.game.balance, description:`Автозакупка: ${inv.product.name} x${qty}`, gameDay: state.game.currentDay, store:{id:storeId,name:storeById(storeId).name} } as any);
  addLog(rule.id, "SUCCESS", `Автозакупка выполнена: ${inv.product.name} x${qty}`, { productId, qty, amount:String(cost), operationId: op.id, reserve: reserve.toString() });
}

function applyDemandAnalysis(storeId: string) {
  storeById(storeId);
  const completedDays = state.game.currentDay; // days 0..currentDay-1 are completed
  const windowDays = ADAPTATION_WINDOW_DAYS;
  const windowToDay = state.game.currentDay - 1;
  const windowFromDay = state.game.currentDay - windowDays;

  const inventory = state.inventory.filter((i: any) => i.storeId === storeId && i.product?.isActive);
  const existingCoeffs = new Map(state.demandCoeffs.map((c: any) => [c.productId, c]));

  const soldByProduct: Record<string, number> = {};
  if (completedDays >= windowDays) {
    const ops = state.operations.filter((o: any) => o.storeId === storeId && o.type === "SALE" && (o.gameDay ?? 0) >= windowFromDay && (o.gameDay ?? 0) <= windowToDay);
    for (const o of ops) {
      const name = (o.description || "").replace("Продажа: ", "").split(" x")[0];
      const prod = state.products.find((p: any) => name.startsWith(p.name));
      const qty = Number((o.description || "").match(/x(\d+)/)?.[1] ?? 1);
      if (prod) soldByProduct[prod.id] = (soldByProduct[prod.id] ?? 0) + qty;
    }
  }

  const analysis = computeAdaptationAnalysis({
    products: inventory.map((inv: any) => ({ productId: inv.productId, productName: inv.product.name })),
    soldByProduct,
    previousCoefficients: Object.fromEntries(inventory.map((inv: any) => [inv.productId, existingCoeffs.get(inv.productId)?.demandCoefficient])),
    completedDays,
    windowDays,
  });

  if (!analysis.applied) {
    state.demandResult = analysis;
    return state.demandResult;
  }

  // Apply computed coefficients to demo state (same formula/side effects as server).
  for (const item of analysis.items) {
    const coeff = existingCoeffs.get(item.productId);
    if (coeff) {
      coeff.demandCoefficient = item.demandCoefficient;
      coeff.baseCoefficient = 1.0;
      coeff.observationsCount = windowDays;
      coeff.updatedAt = nowIso();
    } else {
      state.demandCoeffs.push({
        productId: item.productId,
        productName: item.productName,
        demandCoefficient: item.demandCoefficient,
        baseCoefficient: 1.0,
        observationsCount: windowDays,
        updatedAt: nowIso(),
      });
    }

    if (item.changed) {
      state.demandLogs.unshift({
        id: uid("dlog"),
        gameId: state.game.id,
        storeId,
        productId: item.productId,
        previousCoefficient: item.previousCoefficient,
        newCoefficient: item.demandCoefficient,
        reason: item.reason,
        metadata: {
          kind: "DEMAND_ANALYSIS",
          windowFromDay,
          windowToDay,
          soldQty: item.soldQtyLastWindow,
          avgSoldQty: item.avgSoldQty,
          ratio: item.ratio,
        },
        createdAt: nowIso(),
        product: { id: item.productId, name: item.productName },
      });
    }
  }

  state.demandResult = analysis;
  return state.demandResult;
}

export const demoApi = {
  getGame: async () => ({ game: clone(state.game) }),
  resetGame: async (_gameId: string, name?: string) => { resetState(); if (name) state.game.name = name; save(); return { game: clone(state.game) }; },
  advanceDay: async (gameId: string, idempotencyKey?: string) => {
    if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    state.game.currentDay += 1;
    pushOp({ type:"SYSTEM", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Переход на день ${state.game.currentDay}`, gameDay: state.game.currentDay } as any);
    const res = { game: clone(state.game), day: state.game.currentDay, idempotent: false };
    if (idempotencyKey) state.seenIdempotency[idempotencyKey] = res;
    save(); return res;
  },
  getProducts: async () => ({ products: clone(state.products) }),
  updateProductPrice: async (id: string, sellingPrice: string) => {
    const prod = state.products.find(p=>p.id===id); if (!prod) throw new Error("Товар не найден");
    prod.sellingPrice = String(sellingPrice);
    state.inventory.filter(i=>i.productId===id).forEach(i=>{ i.product.sellingPrice = String(sellingPrice); });
    save(); return { product: clone(prod) };
  },
  getInventory: async (storeId: string, gameId: string) => { ensureStoreInGame(storeId, gameId); return { inventory: invFor(storeId) }; },
  nextCustomer: async (storeId: string, gameId: string) => { ensureStoreInGame(storeId, gameId); const existing = state.visits.find(v => v.storeId===storeId && v.status==="WAITING"); return { visit: clone(existing ?? makeVisit(storeId)) }; },
  getVisits: async (storeId: string, gameId: string, limit = 20) => { ensureStoreInGame(storeId, gameId); const lim = Math.min(100, Math.max(1, Math.floor(limit))); return { visits: clone(state.visits.filter(v=>v.storeId===storeId).slice(0, lim)) }; },
  purchase: async (body: { gameId: string; storeId: string; items: { productId: string; quantity: number; unitCost?: string }[]; supplier?: string }, idempotencyKey?: string) => {
    ensureStoreInGame(body.storeId, body.gameId);
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    const items = body.items.map(it => { const inv = state.inventory.find(i=>i.storeId===body.storeId && i.productId===it.productId); if (!inv) throw new Error("Товар не найден в магазине"); const qty = Math.max(1, Math.floor(it.quantity)); const unit = BigInt(it.unitCost ?? inv.product.purchasePrice); return { inv, qty, unit, total: unit * BigInt(qty) }; });
    const total = items.reduce((a,i)=>a+i.total,0n); const bal = BigInt(state.game.balance);
    if (bal < total) throw Object.assign(new Error("Недостаточно средств"), { code:"INSUFFICIENT_FUNDS", status:400 });
    const before = state.game.balance; state.game.balance = String(bal - total);
    for (const it of items) { it.inv.quantity += it.qty; it.inv.averageCost = String(it.unit); }
    const op = pushOp({ type:"PURCHASE", amount:String(total), balanceBefore: before, balanceAfter: state.game.balance, description: "Закупка: " + items.map(i=>`${i.inv.product.name} x${i.qty}`).join(", "), gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any);
    const res = { operation: clone(op), balanceBefore: before, balanceAfter: state.game.balance, idempotent:false }; if (idempotencyKey) state.seenIdempotency[idempotencyKey]=res; save(); return res;
  },
  sell: async (body: { gameId: string; storeId: string; productId: string; quantity: number; allowPartial: boolean; customerVisitId?: string }, idempotencyKey?: string) => {
    ensureStoreInGame(body.storeId, body.gameId);
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    const inv = state.inventory.find(i=>i.storeId===body.storeId && i.productId===body.productId); if (!inv) throw new Error("Товар не найден в магазине");
    const requested = Math.max(1, Math.floor(body.quantity)); const canSell = Math.min(requested, inv.quantity);
    if (canSell <= 0) {
      const unmetOp = pushOp({ type:"UNMET_DEMAND", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Неудовлетворённый спрос: ${inv.product.name} x${requested}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any);
      if (body.customerVisitId) { const v = state.visits.find(x=>x.id===body.customerVisitId); if (v) { v.status="LEFT_UNMET" as any; v.unmetQty=requested; v.servedQty=0; v.unmetOperationId = unmetOp.id; v.note = `${v.customer.name} ушёл: ${inv.product.name} нет в наличии`; } }
      const res = { sale:null, operation: clone(unmetOp), unmetDemand:{ productId: inv.productId, requestedQty: requested, unmetQty: requested, servedQty:0 }, balanceBefore: state.game.balance, balanceAfter: state.game.balance, idempotent:false }; if (idempotencyKey) state.seenIdempotency[idempotencyKey] = res; save(); return res;
    }
    const unitPrice = BigInt(inv.product.sellingPrice); const unitCost = BigInt(inv.averageCost || inv.product.purchasePrice); const total = unitPrice * BigInt(canSell); const cogs = unitCost * BigInt(canSell);
    const before = state.game.balance; inv.quantity -= canSell; state.game.balance = String(BigInt(before) + total);
    const op = pushOp({ type:"SALE", amount:String(total), balanceBefore: before, balanceAfter: state.game.balance, description:`Продажа: ${inv.product.name} x${canSell}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name}, cogsAmount: String(cogs) } as any);
    let unmetOpId: string | undefined;
    const unmetQty = Math.max(0, requested - canSell);
    if (unmetQty > 0) { const unmetOp = pushOp({ type:"UNMET_DEMAND", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Неудовлетворённый спрос: ${inv.product.name} x${unmetQty}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any); unmetOpId = unmetOp.id; }
    if (body.customerVisitId) { const v = state.visits.find(x=>x.id===body.customerVisitId); if (v) { v.status = (canSell < requested ? "PARTIALLY_SERVED" : "SERVED") as any; v.servedQty=canSell; v.unmetQty=Math.max(0, requested-canSell); v.operationId = op.id; v.saleId = op.id; if (unmetOpId) v.unmetOperationId = unmetOpId; v.note = `${v.customer.name} ${canSell < requested ? "купил частично" : "купил"} ${inv.product.name} x${canSell}`; } }
    runAutoForProduct(body.storeId, body.productId);
    const res = { sale:{ items:[{ quantity: canSell }], totalAmount:String(total) }, operation: clone(op), unmetDemand: unmetQty>0 ? { productId: inv.productId, requestedQty: requested, unmetQty, servedQty: canSell } : null, balanceBefore: before, balanceAfter: state.game.balance, idempotent:false }; if (idempotencyKey) state.seenIdempotency[idempotencyKey] = res; save(); return res;
  },
  addExpense: async (body: { gameId: string; storeId: string; category: string; amount: string; description?: string }, idempotencyKey?: string) => {
    ensureStoreInGame(body.storeId, body.gameId);
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    const amount = BigInt(body.amount); const bal = BigInt(state.game.balance); if (amount <= 0n) throw new Error("Сумма должна быть больше 0"); if (bal < amount) throw Object.assign(new Error("Недостаточно средств"), { code:"INSUFFICIENT_FUNDS", status:400 });
    const before = state.game.balance; state.game.balance = String(bal - amount);
    const op = pushOp({ type:"OPERATING_EXPENSE", amount:String(amount), balanceBefore: before, balanceAfter: state.game.balance, description:`Расход (${body.category}): ${body.description || "без описания"}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any);
    const res = { operation: clone(op), idempotent:false }; if (idempotencyKey) state.seenIdempotency[idempotencyKey]=res; save(); return res;
  },
  withdraw: async (body: { gameId: string; storeId: string; amount: string; description?: string }, idempotencyKey?: string) => {
    ensureStoreInGame(body.storeId, body.gameId);
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    const amount = BigInt(body.amount); const bal = BigInt(state.game.balance); if (amount <= 0n) throw new Error("Сумма должна быть больше 0"); if (bal < amount) throw Object.assign(new Error("Недостаточно средств"), { code:"INSUFFICIENT_FUNDS", status:400 });
    const before = state.game.balance; state.game.balance = String(bal - amount);
    const op = pushOp({ type:"OWNER_WITHDRAWAL", amount:String(amount), balanceBefore: before, balanceAfter: state.game.balance, description:`Вывод средств: ${body.description || "без описания"}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any);
    const res = { operation: clone(op), idempotent:false }; if (idempotencyKey) state.seenIdempotency[idempotencyKey]=res; save(); return res;
  },
  getOperations: async (params: Record<string, string | number | undefined>) => {
    const gameId = String(params.gameId || ""); if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
    let items = state.operations.filter((o:any) => !params.storeId || o.storeId === params.storeId || o.store?.id === params.storeId);
    if (params.type) items = items.filter((o: any) => o.type === params.type);
    if (params.gameDay !== undefined && params.gameDay !== "") {
      const gd = Number(params.gameDay);
      if (Number.isInteger(gd) && gd >= 0) items = items.filter((o: any) => Number(o.gameDay) === gd);
    }
    if (params.from) { const from = new Date(String(params.from)).getTime(); if (!Number.isNaN(from)) items = items.filter((o: any) => new Date(o.createdAt).getTime() >= from); }
    if (params.to) { const to = new Date(String(params.to)).getTime(); if (!Number.isNaN(to)) items = items.filter((o: any) => new Date(o.createdAt).getTime() <= to); }
    const productId = params.productId ? String(params.productId) : "";
    const q = params.q ? String(params.q).trim().toLowerCase() : "";
    const matchedProductIds = new Set<string>();
    if (q) {
      for (const prod of state.products) {
        if (String(prod.name || "").toLowerCase().includes(q)) matchedProductIds.add(prod.id);
      }
      for (const inv of state.inventory) {
        if (String(inv?.product?.name || "").toLowerCase().includes(q)) matchedProductIds.add(inv.productId);
      }
    }
    if (productId) matchedProductIds.add(productId);
    if (q) {
      items = items.filter((o: any) => {
        const desc = String(o.description || "").toLowerCase();
        const metaProductId = String(o?.metadata?.productId || "");
        const inDesc = desc.includes(q);
        const inMeta = metaProductId.toLowerCase().includes(q);
        const byName = [...matchedProductIds].some((id) => {
          if (!id) return false;
          if (metaProductId === id) return true;
          const pname = String(state.products.find(p=>p.id===id)?.name || state.inventory.find(i=>i.productId===id)?.product?.name || "").toLowerCase();
          return pname ? desc.includes(pname) : false;
        });
        return inDesc || inMeta || byName;
      });
    } else if (productId) {
      const pName = String(state.products.find(p=>p.id===productId)?.name || state.inventory.find(i=>i.productId===productId)?.product?.name || "").toLowerCase();
      items = items.filter((o: any) => {
        const metaProductId = String(o?.metadata?.productId || "");
        const desc = String(o.description || "").toLowerCase();
        return metaProductId === productId || (pName && desc.includes(pName));
      });
    }
    const limit = Math.min(100, Math.max(1, Number(params.limit || 12))); const page = Math.max(1, Number(params.page || 1)); const total = items.length; const pages = Math.max(1, Math.ceil(total/limit));
    return { items: clone(items.slice((page-1)*limit, page*limit)), total, page, limit, pages };
  },
  seedDemoOperations: async (count: number) => {
    const target = Math.max(1, Math.min(1000, Math.floor(count)));
    const store = state.game.stores[0];
    if (!store) throw new Error("No store");
    const products = state.products.length ? state.products : [];
    const types = ["SALE", "PURCHASE", "OPERATING_EXPENSE", "OWNER_WITHDRAWAL"] as const;
    const baseDay = Math.max(1, state.game.currentDay);
    let balance = BigInt(state.game.balance || "0");
    for (let i = 0; i < target; i++) {
      const type = types[i % types.length];
      const product = products[i % Math.max(1, products.length)];
      const qty = (i % 5) + 1;
      const amount = BigInt(5000 + (i % 20) * 750);
      const before = balance;
      if (type === "SALE") balance = balance + amount;
      else balance = balance - amount;
      const day = Math.max(1, baseDay - (i % 12));
      const createdAt = new Date(Date.now() - i * 60000).toISOString();
      const productName = product?.name || ("Товар " + (((i % 12) + 1)));
      const desc = type === "SALE"
        ? ("Продажа: " + productName + " x" + qty)
        : type === "PURCHASE"
          ? ("Закупка: " + productName + " x" + qty)
          : type === "OPERATING_EXPENSE"
            ? ("Расход (RENT): Тестовая операция #" + (i + 1) + " — " + productName)
            : ("Вывод средств: Тестовая операция #" + (i + 1));
      const op: any = {
        id: uid("op"),
        type,
        amount: String(amount),
        balanceBefore: String(before),
        balanceAfter: String(balance),
        description: desc,
        createdAt,
        gameDay: day,
        storeId: store.id,
        store: { id: store.id, name: store.name },
        metadata: product ? { productId: product.id, quantity: qty } : { quantity: qty },
      };
      if (type === "SALE" && product) {
        op.sale = { items: [{ id: uid("si"), quantity: qty, productId: product.id, product: { id: product.id, name: product.name } }] };
        op.cogsAmount = String((amount * 60n) / 100n);
      }
      if (type === "PURCHASE" && product) {
        op.purchase = { items: [{ id: uid("pi"), quantity: qty, productId: product.id, product: { id: product.id, name: product.name } }] };
      }
      state.operations.push(op);
    }
    state.operations.sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    state.game.balance = String(balance);
    save();
    return { ok: true, total: state.operations.length };
  },
  getFinance: async (gameId: string, storeId?: string) => { if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 }); if (storeId) ensureStoreInGame(storeId, gameId); return recalcFinance(storeId); },
  getFinanceConsistency: async (gameId: string, storeId?: string) => {
    if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
    if (storeId) ensureStoreInGame(storeId, gameId);
    return computeLedgerConsistencyReport({
      gameId,
      storeId: storeId ?? null,
      actualBalance: state.game.balance,
      operations: state.operations as any,
    });
  },
  getOperation: async (gameId: string, id: string) => {
    if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
    const op = state.operations.find((o: any) => o.id === id);
    if (!op) throw Object.assign(new Error("Операция не найдена"), { code:"OPERATION_NOT_FOUND", status:404 });
    return { operation: JSON.parse(JSON.stringify(op)) };
  },
  simulate: async (body: { gameId: string; storeId: string; days: number; customersPerDay: number; seed?: string | number }, idempotencyKey: string) => {
    ensureStoreInGame(body.storeId, body.gameId);
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    const days = Math.max(1, Math.min(30, body.days)); const cpd = Math.max(1, Math.min(50, body.customersPerDay));
    let totalVisits=0, served=0, partial=0, unmet=0, salesOps=0, unmetOps=0, revenue=0n, unmetQty=0; const startDay = state.game.currentDay;
    for (let d=0; d<days; d++) {
      state.game.currentDay += 1;
      for (let c=0; c<cpd; c++) {
        totalVisits++; const visit = makeVisit(body.storeId); const inv = state.inventory.find(i=>i.storeId===body.storeId && i.productId===visit.productId); if (!inv) continue;
        const canSell = Math.min(visit.requestedQty, inv.quantity);
        if (canSell <= 0) { unmet++; unmetOps++; unmetQty += visit.requestedQty; visit.status="LEFT_UNMET" as any; visit.servedQty=0; visit.unmetQty=visit.requestedQty; visit.note = `${visit.customer.name} ушёл: ${inv.product.name} нет в наличии`; pushOp({ type:"UNMET_DEMAND", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Неудовлетворённый спрос: ${inv.product.name} x${visit.requestedQty}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any); continue; }
        const unitPrice = BigInt(inv.product.sellingPrice); const total = unitPrice * BigInt(canSell); const before = state.game.balance; inv.quantity -= canSell; state.game.balance = String(BigInt(before) + total); revenue += total; salesOps++;
        visit.status = (canSell < visit.requestedQty ? "PARTIALLY_SERVED" : "SERVED") as any; visit.servedQty = canSell; visit.unmetQty = Math.max(0, visit.requestedQty-canSell); visit.note = `${visit.customer.name} ${visit.unmetQty>0?"купил частично":"купил"} ${inv.product.name} x${canSell}`;
        pushOp({ type:"SALE", amount:String(total), balanceBefore: before, balanceAfter: state.game.balance, description:`Продажа: ${inv.product.name} x${canSell}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name}, cogsAmount:String(BigInt(inv.averageCost||inv.product.purchasePrice)*BigInt(canSell)) } as any);
        if (visit.unmetQty>0) { partial++; unmetOps++; unmetQty += visit.unmetQty; pushOp({ type:"UNMET_DEMAND", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Неудовлетворённый спрос: ${inv.product.name} x${visit.unmetQty}`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any); } else { served++; }
        runAutoForProduct(body.storeId, visit.productId);
      }
      pushOp({ type:"SYSTEM", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Симуляция: день ${state.game.currentDay} завершён`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any);
    }
    pushOp({ type:"SYSTEM", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Симуляция завершена: ${days} дн., ${totalVisits} визитов`, gameDay: state.game.currentDay, store:{id:body.storeId,name:storeById(body.storeId).name} } as any);
    const result: SimulationResult = { runKey: idempotencyKey, gameId: body.gameId, storeId: body.storeId, startDay, endDay: state.game.currentDay, daysSimulated: days, customersPerDay: cpd, seed: body.seed ?? null, totalVisits, servedVisits: served, partiallyServedVisits: partial, unmetVisits: unmet, salesOperations: salesOps, unmetDemandOperations: unmetOps, totalRevenue: String(revenue), totalUnmetDemandQty: unmetQty, finalBalance: state.game.balance, idempotent:false };
    const res = { result }; if (idempotencyKey) state.seenIdempotency[idempotencyKey] = res; save(); return res;
  },
  getAutomationRules: async (storeId: string, gameId: string) => { ensureStoreInGame(storeId, gameId); const inv = state.inventory.filter(i=>i.storeId===storeId); for (const i of inv) { if (!state.rules.find(r=>r.storeId===storeId && r.productId===i.productId)) { state.rules.push({ id: uid("rule"), storeId, productId: i.productId, isEnabled:false, minimumStock:2, orderQuantity:5, product: clone(i.product), logs: [] }); } } save(); return { rules: clone(state.rules.filter(r=>r.storeId===storeId)) }; },
  upsertAutomationRule: async (body: { gameId: string; storeId: string; productId: string; isEnabled: boolean; minimumStock: number; orderQuantity: number }) => { ensureStoreInGame(body.storeId, body.gameId); let rule = state.rules.find(r=>r.storeId===body.storeId && r.productId===body.productId); const prod = state.products.find(p=>p.id===body.productId) || state.inventory.find(i=>i.productId===body.productId)?.product; if (!rule) { rule = { id: uid("rule"), storeId: body.storeId, productId: body.productId, isEnabled: body.isEnabled, minimumStock: body.minimumStock, orderQuantity: body.orderQuantity, product: clone(prod as any), logs: [] }; state.rules.push(rule); } rule.isEnabled = body.isEnabled; rule.minimumStock = body.minimumStock; rule.orderQuantity = body.orderQuantity; save(); return { rule: clone(rule) }; },
  setAutomationRuleEnabled: async (ruleId: string, isEnabled: boolean, gameId: string, storeId: string) => { ensureStoreInGame(storeId, gameId); const rule = state.rules.find(r=>r.id===ruleId); if (!rule) throw new Error("Правило не найдено"); rule.isEnabled = isEnabled; save(); return { rule: clone(rule) }; },
  getAutomationLogs: async (storeId: string, gameId: string, limit = 20) => { ensureStoreInGame(storeId, gameId); const ruleIds = new Set(state.rules.filter(r=>r.storeId===storeId).map(r=>r.id)); return { logs: clone(state.autoLogs.filter(l=>ruleIds.has(l.ruleId)).slice(0,limit)) }; },
  getAutomationSettings: async (storeId: string, gameId: string) => { ensureStoreInGame(storeId, gameId); return { settings: clone(ensureAutoSettings(storeId)) }; },
  updateAutomationSettings: async (body: { gameId: string; storeId: string; enabled?: boolean; reserveBalance?: string }) => {
    ensureStoreInGame(body.storeId, body.gameId);
    const cur = ensureAutoSettings(body.storeId);
    if (typeof body.enabled === "boolean") cur.enabled = body.enabled;
    if (body.reserveBalance !== undefined) {
      const n = BigInt(String(body.reserveBalance));
      if (n < 0n) throw new Error("Резерв не может быть отрицательным");
      cur.reserveBalance = n.toString();
    }
    save();
    return { settings: clone(cur) };
  },
  getDemandCoefficients: async (storeId: string, gameId: string) => {
    ensureStoreInGame(storeId, gameId);
    const WINDOW_DAYS = 3;
    const completedDays = state.game.currentDay; // days 0..currentDay-1 are completed
    const windowToDay = state.game.currentDay - 1;
    const windowFromDay = state.game.currentDay - WINDOW_DAYS;
    // Read-only facts from saved sales operations (no adaptation mutation).
    const saleOps = state.operations.filter((o: any) => o.storeId === storeId && o.type === "SALE");
    const windowOps = completedDays >= WINDOW_DAYS
      ? saleOps.filter((o: any) => (o.gameDay ?? 0) >= windowFromDay && (o.gameDay ?? 0) <= windowToDay)
      : [];
    const soldByProduct = new Map<string, number>();
    for (const o of windowOps) {
      const name = (o.description || "").replace("Продажа: ", "").split(" x")[0];
      const prod = state.products.find((p: any) => name.startsWith(p.name));
      const qty = Number((o.description || "").match(/x(\d+)/)?.[1] ?? 1);
      if (prod) soldByProduct.set(prod.id, (soldByProduct.get(prod.id) ?? 0) + qty);
    }
    const totalSoldInWindow = [...soldByProduct.values()].reduce((a,b)=>a+b,0);
    const coefficients = state.demandCoeffs.map((c: any) => ({ ...c, soldQtyLastWindow: soldByProduct.get(c.productId) ?? 0 }));
    return {
      storeId,
      gameId,
      coefficients: clone(coefficients),
      logs: clone(state.demandLogs.slice(0, 20)),
      status: {
        hasSales: saleOps.length > 0,
        totalSalesCount: saleOps.length,
        completedDays,
        completedDaysRequired: WINDOW_DAYS,
        window: { fromDay: windowFromDay, toDay: windowToDay },
        windowHasSales: totalSoldInWindow > 0,
        totalSoldInWindow,
      },
    };
  },
  analyzeDemand: async (body: { gameId: string; storeId: string }) => { ensureStoreInGame(body.storeId, body.gameId); const result = applyDemandAnalysis(body.storeId); save(); return { result: clone(result) }; },
  resetDemand: async (body: { gameId: string; storeId: string }) => {
    ensureStoreInGame(body.storeId, body.gameId);
    let resetCount = 0;
    const now = nowIso();
    for (const c of state.demandCoeffs) {
      if (c.demandCoefficient !== 1.0 || c.observationsCount !== 0) {
        state.demandLogs.unshift({
          id: uid("dlog"),
          gameId: body.gameId,
          storeId: body.storeId,
          productId: c.productId,
          previousCoefficient: c.demandCoefficient,
          newCoefficient: 1.0,
          reason: "Сброс коэффициентов к 1.0",
          metadata: { kind: "RESET", resetAt: now },
          createdAt: now,
          product: { id: c.productId, name: c.productName },
        });
        c.demandCoefficient = 1.0;
        c.baseCoefficient = 1.0;
        c.observationsCount = 0;
        c.updatedAt = now;
        resetCount++;
      }
    }
    // Sales/history/operations are NOT touched. Logs keep RESET entries (consistent with server).
    state.demandResult = null;
    save();
    return { ok: true, resetCount };
  },
  getProgression: async (gameId: string) => { if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 }); return { status: progressionStatus() }; },
  upgradeStage: async (gameId: string) => {
    if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
    const status = progressionStatus(); if (!status.canUpgrade || !status.nextStage) throw Object.assign(new Error("Условия перехода не выполнены"), { code:"UPGRADE_CONDITIONS_NOT_MET", status:400 });
    const from = state.game.currentStage; const to = status.nextStage as any; state.game.currentStage = to; const main = state.game.stores[0];
    if (to === "STORE") {
      main.type = "SHOP" as any; main.stage = "STORE"; if (main.name === "Ларёк у метро") main.name = "Магазин у метро";
      // Add extra products to catalog/inventory with quantity 0 (must be purchased) - agreed rule.
      for (const ex of STORE_EXTRA_PRODUCTS) {
        if (!state.products.find(x=>x.id===ex.id)) state.products.push(clone(ex));
        if (!state.inventory.find(i=>i.storeId===main.id && i.productId===ex.id)) {
          state.inventory.push({ id:`inv_${main.id}_${ex.id}`, storeId: main.id, productId: ex.id, quantity: 0, averageCost: ex.purchasePrice, product: clone(ex) });
        }
      }
      for (const dc of state.products) { if (!state.demandCoeffs.find(c=>c.productId===dc.id)) state.demandCoeffs.push({ productId: dc.id, productName: dc.name, demandCoefficient:1, baseCoefficient:1, observationsCount:0, updatedAt:null }); }
    }
    if (to === "CHAIN") { main.stage = "CHAIN"; state.game.stores.forEach(s=>s.stage="CHAIN"); }
    pushOp({ type:"SYSTEM", amount:"0", balanceBefore: state.game.balance, balanceAfter: state.game.balance, description:`Переход уровня: ${from} -> ${to}`, gameDay: state.game.currentDay, store:{id:main.id,name:main.name}, metadata:{kind:"STAGE_UPGRADE", from, to} } as any);
    save(); return { from, to, gameId, status: progressionStatus() };
  },
  openBranch: async (gameId: string, idempotencyKey: string, name?: string) => {
    if (gameId !== state.game.id) throw Object.assign(new Error("Игра не найдена"), { code:"GAME_NOT_FOUND", status:404 });
    if (idempotencyKey && state.seenIdempotency[idempotencyKey]) { const cached = clone(state.seenIdempotency[idempotencyKey]); if (cached && typeof cached === "object") { cached.idempotent = true; if (cached.result && typeof cached.result === "object") cached.result.idempotent = true; } return cached; }
    if (state.game.currentStage !== "CHAIN") throw Object.assign(new Error("Открывать филиалы можно только на уровне Сеть"), { code:"BRANCH_OPEN_NOT_ALLOWED", status:400 });
    if (state.game.stores.length >= 3) throw Object.assign(new Error("Достигнут лимит торговых точек (3)"), { code:"BRANCH_LIMIT_REACHED", status:400 });
    const cost = 200000n; const bal = BigInt(state.game.balance); if (bal < cost) throw Object.assign(new Error("Недостаточно средств для открытия филиала"), { code:"INSUFFICIENT_FUNDS", status:400 });
    const before = state.game.balance; state.game.balance = String(bal - cost);
    const branchIndex = state.game.stores.length;
    const branch: DemoStore = { id: uid("demo-store"), gameId, name: name?.trim() || `Филиал №${branchIndex}`, type:"BRANCH", stage:"CHAIN" };
    state.game.stores.push(branch);
    const main = state.game.stores[0]; const mainInv = state.inventory.filter(i=>i.storeId===main.id);
    for (const mi of mainInv) { state.inventory.push({ id:`inv_${branch.id}_${mi.productId}`, storeId: branch.id, productId: mi.productId, quantity: 0, averageCost: mi.averageCost, product: clone(mi.product) }); }
    const op = pushOp({ type:"OPERATING_EXPENSE", amount:String(cost), balanceBefore: before, balanceAfter: state.game.balance, description:`Открытие филиала: ${branch.name}`, gameDay: state.game.currentDay, store:{id:branch.id,name:branch.name}, metadata:{kind:"BRANCH_OPEN"} } as any);
    const res = { operation: clone(op), expense: { amount:String(cost) }, store: clone(branch), idempotent:false, status: progressionStatus() }; if (idempotencyKey) state.seenIdempotency[idempotencyKey] = res; save(); return res;
  },
};

export function resetDemoState() { return resetState(); }
export function getDemoState() { return getState(); }
