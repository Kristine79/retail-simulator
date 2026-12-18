import { useEffect, useRef, useState } from "react";
import { api as realApi } from "./services/api";
import { demoApi, resetDemoState } from "./demo/demoApi";
import { DEMO_MODE_KEY, type DemoMode } from "./demo/keys";
import type { AutomationLog, AutomationRule, CustomerVisit, FinanceSummary, Game, InventoryItem, LedgerConsistencyReport, Operation, SimulationResult } from "./types/game";
import { amountToneClass, formatDate, formatMoney, formatSignedMoney, localizeOperationDescription, opTypeLabels, toKopecks } from "./utils/format";
import { runIdempotent } from "./utils/idempotency";
import { StoreScene, type SceneFlash, type LastReceipt } from "./components/StoreScene";
import { EventFeed } from "./components/EventFeed";
import { AssortmentPanel } from "./components/AssortmentPanel";
import { MoneyPanel } from "./components/MoneyPanel";
import { AutomationPanel, type AutomationSettings } from "./components/AutomationPanel";
import { GrowthPanel } from "./components/GrowthPanel";
import { OnboardingTour, type TourStepId } from "./components/OnboardingTour";

type Tab = "shop" | "finance" | "history";
type DockTab = "assortment" | "money" | "growth" | "automation";
type MobileView = "hall" | "goods" | "finance" | "history";

const dockTabs: { id: DockTab; label: string; icon: string }[] = [
  { id: "assortment", label: "Ассортимент", icon: "🧺" },
  { id: "money", label: "Деньги", icon: "💰" },
  { id: "growth", label: "Развитие", icon: "🚀" },
  { id: "automation", label: "Автозаказ", icon: "🤖" },
];

export function App() {
  const [mode, setMode] = useState<DemoMode>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("mode");
      if (q === "normal") return "normal";
      if (q === "demo") return "demo";
      return "demo"; // default for local test/demo launch
    } catch {
      return "demo";
    }
  });
  const api = mode === "demo" ? demoApi : realApi;
  const [game, setGame] = useState<Game | null>(null);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [visit, setVisit] = useState<CustomerVisit | null>(null);
  const [visits, setVisits] = useState<CustomerVisit[]>([]);
  const [finance, setFinance] = useState<FinanceSummary | null>(null);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [recentOps, setRecentOps] = useState<Operation[]>([]);
  const [todayOps, setTodayOps] = useState<Operation[]>([]);
  const [opTotal, setOpTotal] = useState(0);
  const [opPage, setOpPage] = useState(1);
  const [opPages, setOpPages] = useState(1);
  const [opLimit, setOpLimit] = useState(20);
  const [opType, setOpType] = useState("");
  const [opQuery, setOpQuery] = useState("");
  const [tab, setTab] = useState<Tab>("shop");
  const [dockTab, setDockTab] = useState<DockTab>("assortment");
  const [mobileView, setMobileView] = useState<MobileView>("hall");
  const [manageDrawerOpen, setManageDrawerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileKpiOpen, setMobileKpiOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [activeTip, setActiveTip] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [sceneFlash, setSceneFlash] = useState<SceneFlash | null>(null);
  const [lastReceipt, setLastReceipt] = useState<LastReceipt | null>(null);
  const [tourStep, setTourStep] = useState<TourStepId | null>(null);
  const tourStartedRef = useRef(false);

  const [buyQty, setBuyQty] = useState<Record<string, number>>({});
  const [priceEdit, setPriceEdit] = useState<Record<string, string>>({});
  const [expenseAmount, setExpenseAmount] = useState("100.00");
  const [expenseCategory, setExpenseCategory] = useState("RENT");
  const [expenseDesc, setExpenseDesc] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("100.00");
  const [selectedOp, setSelectedOp] = useState<Operation | null>(null);

  const [consistencyReport, setConsistencyReport] = useState<LedgerConsistencyReport | null>(null);
  const [consistencyBusy, setConsistencyBusy] = useState(false);
  const [reconDetailsOpen, setReconDetailsOpen] = useState(false);
  const [simDays, setSimDays] = useState(3);
  const [simCustomersPerDay, setSimCustomersPerDay] = useState(10);
  const [simSeed, setSimSeed] = useState("");
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>([]);
  const [automationLogs, setAutomationLogs] = useState<AutomationLog[]>([]);
  const [autoDraft, setAutoDraft] = useState<Record<string, { enabled: boolean; minimumStock: number; orderQuantity: number }>>({});
  const [autoSettings, setAutoSettings] = useState<AutomationSettings>({ enabled: true, reserveBalance: "0" });
  const [demandCoeffs, setDemandCoeffs] = useState<any[]>([]);
  const [demandLogs, setDemandLogs] = useState<any[]>([]);
  const [demandResult, setDemandResult] = useState<any | null>(null);
  const [demandStatus, setDemandStatus] = useState<any | null>(null);
  const [progressionStatus, setProgressionStatus] = useState<any | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [focusProductId, setFocusProductId] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const selectedStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedStoreIdRef.current = selectedStoreId;
    // Prevent showing another store's demand analysis/status.
    setDemandResult(null);
    setDemandStatus(null);
  }, [selectedStoreId]);

  useEffect(() => {
    if (!manageDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setManageDrawerOpen(false); };
    const onResize = () => { if (window.innerWidth >= 1440) setManageDrawerOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [manageDrawerOpen]);

  const store = game?.stores?.find((s) => s.id === selectedStoreId) ?? game?.stores?.[0] ?? null;

  const notify = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice(null), 3500);
  };

  const startTour = () => {
    setHelpOpen(false);
    setMobileMenuOpen(false);
    setTab("shop");
    setMobileView("goods");
    setDockTab("assortment");
    setTourStep(1);
  };
  const completeTour = () => {
    try { localStorage.setItem("tutorial_completed", "true"); } catch {}
    setTourStep(null);
  };
  const skipTour = () => {
    try { localStorage.setItem("tutorial_completed", "true"); } catch {}
    setTourStep(null);
  };

  const flashScene = (kind: SceneFlash["kind"], text: string) => {
    const id = Date.now();
    setSceneFlash({ kind, text, id });
    window.setTimeout(() => setSceneFlash((cur) => (cur?.id === id ? null : cur)), 3000);
  };

  async function loadAll(nextPage = opPage, nextType = opType, nextQuery = opQuery, storeIdOverride?: string | null, nextLimit = opLimit) {
    const seq = ++loadSeqRef.current;
    const g = (await api.getGame()).game;
    if (seq !== loadSeqRef.current) return;
    setGame(g);

    const currentSelectedStoreId = selectedStoreIdRef.current;
    const storeId = (storeIdOverride && g.stores.some((s) => s.id === storeIdOverride))
      ? storeIdOverride
      : (storeIdOverride === null)
        ? g.stores[0]?.id
        : (currentSelectedStoreId && g.stores.some((s) => s.id === currentSelectedStoreId))
          ? currentSelectedStoreId
          : g.stores[0]?.id;

    if (!storeId) {
      selectedStoreIdRef.current = null;
      setSelectedStoreId(null);
      setInventory([]);
      setVisits([]);
      setVisit(null);
      setOperations([]);
      setRecentOps([]);
      setFinance(null);
      return;
    }

    selectedStoreIdRef.current = storeId;
    setSelectedStoreId(storeId);
    let nextAutoSettings: AutomationSettings = (() => {
      try {
        const raw = localStorage.getItem(`retail:auto-settings:${storeId}`);
        if (!raw) return { enabled: true, reserveBalance: "0" } as AutomationSettings;
        const parsed = JSON.parse(raw);
        return { enabled: parsed?.enabled !== false, reserveBalance: typeof parsed?.reserveBalance === "string" ? parsed.reserveBalance : "0" } as AutomationSettings;
      } catch { return { enabled: true, reserveBalance: "0" } as AutomationSettings; }
    })();
    if (mode === "demo") {
      try { await (api as any).updateAutomationSettings?.({ gameId: g.id, storeId, enabled: nextAutoSettings.enabled, reserveBalance: nextAutoSettings.reserveBalance }); } catch {}
    } else {
      try {
        const res = await (api as any).getAutomationSettings?.(storeId, g.id);
        if (res?.settings) {
          nextAutoSettings = {
            enabled: res.settings.enabled !== false,
            reserveBalance: String(res.settings.reserveBalanceKopecks ?? res.settings.reserveBalance ?? "0"),
          };
          try { localStorage.setItem(`retail:auto-settings:${storeId}`, JSON.stringify(nextAutoSettings)); } catch {}
        }
      } catch {
        // fallback to localStorage cache
      }
    }
    setAutoSettings(nextAutoSettings);

    const [invRes, finRes, opsRes, visitsRes, autoRulesRes, autoLogsRes, demandRes, progressionRes, recentOpsRes, todayOpsRes] = await Promise.allSettled([
      api.getInventory(storeId, g.id),
      api.getFinance(g.id, storeId),
      api.getOperations({ gameId: g.id, storeId, page: nextPage, limit: nextLimit, type: nextType || undefined, q: nextQuery || undefined }),
      api.getVisits(storeId, g.id, 100),
      api.getAutomationRules(storeId, g.id),
      api.getAutomationLogs(storeId, g.id, 10),
      api.getDemandCoefficients(storeId, g.id),
      api.getProgression(g.id),
      api.getOperations({ gameId: g.id, storeId, page: 1, limit: 8 }),
      api.getOperations({ gameId: g.id, storeId, gameDay: g.currentDay, page: 1, limit: 100 }),
    ]);

    if (seq !== loadSeqRef.current) return;

    // If the selected store disappeared from this game (e.g. reset/recreated stores), recover to the first store.
    const storeMissing =
      (invRes.status === "rejected" && (invRes.reason as any)?.code === "STORE_NOT_FOUND") ||
      (finRes.status === "rejected" && (finRes.reason as any)?.code === "STORE_NOT_FOUND") ||
      (opsRes.status === "rejected" && (opsRes.reason as any)?.code === "STORE_NOT_FOUND");
    if (storeMissing && storeIdOverride !== null && g.stores[0]?.id && g.stores[0].id !== storeId) {
      return loadAll(nextPage, nextType, nextQuery, g.stores[0].id);
    }

    const firstCriticalError = [invRes, finRes, opsRes, visitsRes].find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (firstCriticalError) {
      throw firstCriticalError.reason;
    }

    const inv = (invRes as PromiseFulfilledResult<{ inventory: InventoryItem[] }>).value.inventory;
    const fin = (finRes as PromiseFulfilledResult<FinanceSummary>).value;
    const ops = (opsRes as PromiseFulfilledResult<{ items: Operation[]; total: number; page: number; pages: number }>).value;
    const visitsData = (visitsRes as PromiseFulfilledResult<{ visits: CustomerVisit[] }>).value;
    const autoRules = autoRulesRes.status === "fulfilled" ? autoRulesRes.value.rules : [] as AutomationRule[];
    const autoLogs = autoLogsRes.status === "fulfilled" ? autoLogsRes.value.logs : [] as AutomationLog[];
    const demand = demandRes.status === "fulfilled" ? demandRes.value : { coefficients: [], logs: [] as any[] };
    const progression = progressionRes.status === "fulfilled" ? progressionRes.value : { status: null };
    const recent = recentOpsRes.status === "fulfilled" ? recentOpsRes.value.items : [] as Operation[];
    const today = todayOpsRes.status === "fulfilled" ? todayOpsRes.value.items : [] as Operation[];

    setInventory(inv);
    setFinance(fin);
    setOperations(ops.items);
    setOpTotal(ops.total);
    setOpPage(ops.page);
    setOpPages(Math.max(1, ops.pages));
    setRecentOps(recent);
    setTodayOps(today);
    setVisits(visitsData.visits);
    const waiting = visitsData.visits.find((v) => v.status === "WAITING") || null;
    setVisit(waiting);
    setAutomationRules(autoRules);
    setAutomationLogs(autoLogs);
    setDemandCoeffs(((demand as any).coefficients) ?? []);
    setDemandLogs(((demand as any).logs) ?? []);
    setDemandStatus(((demand as any).status) ?? null);
    setProgressionStatus((progression as any)?.status ?? null);
    setAutoDraft((prev) => {
      const next = { ...prev };
      for (const rule of autoRules) {
        next[rule.productId] = { enabled: rule.isEnabled, minimumStock: rule.minimumStock, orderQuantity: rule.orderQuantity };
      }
      for (const item of inv) {
        if (!next[item.productId]) next[item.productId] = { enabled: false, minimumStock: 3, orderQuantity: 10 };
      }
      return next;
    });
  }

  useEffect(() => {
    try { localStorage.setItem(DEMO_MODE_KEY, mode); } catch {}
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        await loadAll(1, "", "", null);
      } catch (e: any) {
        if (!cancelled) notify("err", e.message || "Не удалось загрузить игру");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (loading || !game || tourStartedRef.current) return;
    tourStartedRef.current = true;
    try {
      if (!localStorage.getItem("tutorial_completed")) setTourStep(1);
    } catch {}
  }, [loading, game]);

  useEffect(() => {
    if (tourStep === 1 || tourStep === 2) { setTab("shop"); setMobileView("goods"); setDockTab("assortment"); }
    if (tourStep === 3) { setTab("shop"); setMobileView("hall"); }
    if (tourStep === 4) { setTab("shop"); setMobileView("hall"); }
  }, [tourStep]);

  const act = async (fn: () => Promise<void>) => {
    try { setBusy(true); await fn(); } catch (e: any) { notify("err", e.message || "Ошибка"); } finally { setBusy(false); }
  };

  const refresh = async () => { try { await loadAll(); } catch (e: any) { notify("err", e.message); } };

  const handleAdvanceDay = () => act(async () => {
    if (!game) return;
    const key = globalThis.crypto?.randomUUID?.() ?? `day-${Date.now()}-${Math.random()}`;
    const res = await api.advanceDay(game.id, key);
    await loadAll();
    notify("ok", res.idempotent ? `День уже был переключён (день ${res.day})` : `Наступил день ${res.day}`);
  });

  const handleSimulate = () => act(async () => {
    if (!game || !store) return;
    const key = globalThis.crypto?.randomUUID?.() ?? `sim-${Date.now()}-${Math.random()}`;
    const seed = simSeed.trim();
    const res = await api.simulate(
      {
        gameId: game.id,
        storeId: store.id,
        days: Math.max(1, Math.min(30, Number(simDays) || 1)),
        customersPerDay: Math.max(1, Math.min(50, Number(simCustomersPerDay) || 1)),
        ...(seed ? { seed } : {}),
      },
      key,
    );
    setSimResult(res.result);
    await loadAll();
    flashScene("info", `Симуляция: ${res.result.daysSimulated} дн. • выручка ${formatMoney(res.result.totalRevenue)}`);
    notify("ok", res.result.idempotent
      ? `Симуляция уже была выполнена (день ${res.result.endDay})`
      : `Симуляция завершена: ${res.result.daysSimulated} дн., выручка ${formatMoney(res.result.totalRevenue)}`);
  });

  const handleNextCustomer = () => act(async () => {
    if (!store || !game) return;
    const res = await api.nextCustomer(store.id, game.id);
    setLastReceipt(null);
    setVisit(res.visit);
    await loadAll();
    notify("ok", `Покупатель подошёл: ${res.visit.customer.name} хочет ${res.visit.product.name} x${res.visit.requestedQty}`);
  });

  const handleServe = () => act(async () => {
    if (!store || !visit || !game) return;
    const servedVisit = visit;
    const body = { gameId: game.id, storeId: store.id, productId: visit.productId, quantity: visit.requestedQty, allowPartial: true, customerVisitId: visit.id };
    const res = await runIdempotent("sale", body, (key) => api.sell(body, key));
    await loadAll();
    if (res.sale && res.unmetDemand) {
      setLastReceipt({
        kind: "partial",
        customerName: servedVisit.customer.name,
        productName: servedVisit.product.name,
        productCategory: servedVisit.product.category,
        requestedQty: servedVisit.requestedQty,
        soldQty: Number(res.unmetDemand.servedQty ?? res.sale.items?.[0]?.quantity ?? 0),
        unmetQty: Number(res.unmetDemand.unmetQty ?? 0),
        unitPrice: String(servedVisit.product.sellingPrice),
        totalAmount: String(res.sale.totalAmount ?? "0"),
      });
      flashScene("info", `Частично: продано ${res.unmetDemand.servedQty} шт., не хватило ${res.unmetDemand.unmetQty}`);
      notify("ok", `Частично обслужено: продано ${res.unmetDemand.servedQty}, не хватило ${res.unmetDemand.unmetQty} (упущенный спрос зафиксирован)`);
      if (tourStep === 3) setTourStep(4);
    } else if (res.sale) {
      const soldQty = Number(res.sale.items?.[0]?.quantity ?? servedVisit.requestedQty);
      setLastReceipt({
        kind: "sale",
        customerName: servedVisit.customer.name,
        productName: servedVisit.product.name,
        productCategory: servedVisit.product.category,
        requestedQty: servedVisit.requestedQty,
        soldQty,
        unmetQty: 0,
        unitPrice: String(servedVisit.product.sellingPrice),
        totalAmount: String(res.sale.totalAmount ?? "0"),
      });
      const total = res.sale.totalAmount ? `+${formatMoney(res.sale.totalAmount)}` : `×${res.sale.items[0].quantity}`;
      flashScene("sale", `Продажа: ${visit.product.name} ${total}`);
      notify("ok", `Продажа проведена: ${visit.product.name} x${res.sale.items[0].quantity}`);
      if (tourStep === 3) setTourStep(4);
    } else {
      setLastReceipt({
        kind: "unmet",
        customerName: servedVisit.customer.name,
        productName: servedVisit.product.name,
        productCategory: servedVisit.product.category,
        requestedQty: servedVisit.requestedQty,
        soldQty: 0,
        unmetQty: servedVisit.requestedQty,
        unitPrice: String(servedVisit.product.sellingPrice),
        totalAmount: "0",
      });
      flashScene("unmet", `Нет в наличии: ${visit.product.name} — упущенный спрос`);
      notify("err", `Покупатель ушёл: ${visit.product.name} нет в наличии (упущенный спрос зафиксирован)`);
      if (tourStep === 3) setTourStep(4);
    }
  });

  const handlePurchase = (productId: string) => act(async () => {
    if (!store || !game) return;
    const qty = Math.max(1, Math.floor(Number(buyQty[productId] ?? 5)) || 1);
    const itemName = inventory.find((i) => i.productId === productId)?.product.name ?? "Товар";
    const body = { gameId: game.id, storeId: store.id, items: [{ productId, quantity: qty }] };
    const res = await runIdempotent("purchase", body, (key) => api.purchase(body, key));
    await loadAll();
    flashScene("info", `Поставка: ${itemName} ×${qty} • списано ${formatMoney(res.operation.amount)}`);
    notify("ok", `Закупка проведена. Списано ${formatMoney(res.operation.amount)}`);
    if (tourStep === 1) setTourStep(2);
  });

  const handlePurchaseMissing = () => act(async () => {
    if (!store || !game) return;
    const missing = inventory.filter((i) => i.quantity <= 0);
    if (missing.length === 0) {
      notify("ok", "Все позиции уже в наличии");
      return;
    }
    const items = missing.map((i) => ({ productId: i.productId, quantity: Math.max(1, Math.floor(Number(buyQty[i.productId] ?? 5)) || 1) }));
    const body = { gameId: game.id, storeId: store.id, items };
    const res = await runIdempotent("purchase-missing", body, (key) => api.purchase(body, key));
    await loadAll();
    flashScene("info", `Дозакупка: ${items.length} поз. • списано ${formatMoney(res.operation.amount)}`);
    notify("ok", `Дозакуплено позиций: ${items.length}. Списано ${formatMoney(res.operation.amount)}`);
  });

  const handlePriceSave = (productId: string) => act(async () => {
    const item = inventory.find((i) => i.productId === productId);
    const raw = priceEdit[productId] ?? (item ? (Number(item.product.sellingPrice) / 100).toFixed(2) : "");
    if (!raw) return;
    await api.updateProductPrice(productId, toKopecks(raw));
    await loadAll();
    notify("ok", "Цена обновлена");
    if (tourStep === 2) setTourStep(3);
  });

  const handleExpense = () => act(async () => {
    if (!store || !game) return;
    const amount = toKopecks(expenseAmount);
    const body = { gameId: game.id, storeId: store.id, category: expenseCategory, amount, description: expenseDesc || undefined };
    await runIdempotent("expense", body, (key) => api.addExpense(body, key));
    setExpenseDesc("");
    await loadAll();
    notify("ok", "Операционный расход записан");
  });

  const handleUpgradeStage = () => act(async () => {
    if (!game) return;
    const res = await api.upgradeStage(game.id);
    await loadAll();
    flashScene("info", `Новый этап: ${res.to === "STORE" ? "Магазин" : res.to === "CHAIN" ? "Торговая сеть" : res.to}`);
    notify("ok", `Уровень повышен: ${res.from} → ${res.to}`);
  });

  const handleOpenBranch = () => act(async () => {
    if (!game) return;
    const key = `open-branch:${game.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const res = await api.openBranch(game.id, key);
    const newStoreId = res?.store?.id ?? null;
    await loadAll(1, "", "", newStoreId);
    notify("ok", `Филиал открыт: ${res?.store?.name ?? "новая точка"}`);
  });

  const handleAnalyzeDemand = () => act(async () => {
    if (!game || !store) return;
    const res = await api.analyzeDemand({ gameId: game.id, storeId: store.id });
    setDemandResult(res.result);
    await loadAll();
    notify(res.result?.applied ? "ok" : "err", res.result?.reason || "Анализ спроса выполнен");
  });

  const handleResetDemand = () => act(async () => {
    if (!game || !store) return;
    if (!confirm(`Сбросить параметры адаптации спроса для точки «${store.name}» к 1.0? История продаж и операций сохранится.`)) return;
    const res = await api.resetDemand({ gameId: game.id, storeId: store.id });
    setDemandResult(null);
    await loadAll();
    notify("ok", `Коэффициенты спроса сброшены к 1.0 (изменено: ${res.resetCount})`);
  });

  const handleSaveAutomation = (productId: string) => act(async () => {
    if (!store || !game) return;
    const draft = autoDraft[productId] ?? { enabled: false, minimumStock: 3, orderQuantity: 10 };
    await api.upsertAutomationRule({
      gameId: game.id,
      storeId: store.id,
      productId,
      isEnabled: draft.enabled,
      minimumStock: Math.max(0, Math.floor(Number(draft.minimumStock) || 0)),
      orderQuantity: Math.max(1, Math.floor(Number(draft.orderQuantity) || 1)),
    });
    await loadAll();
    notify("ok", "Правило автозаказа сохранено");
  });

  const handleApplyAutoPreset = () => act(async () => {
    if (!store || !game) return;
    const nextDraft = { ...autoDraft };
    for (const item of inventory) {
      nextDraft[item.productId] = { enabled: true, minimumStock: 3, orderQuantity: 10 };
    }
    setAutoDraft(nextDraft);
    const nextSettings = { ...autoSettings, enabled: true };
    setAutoSettings(nextSettings);
    try { localStorage.setItem(`retail:auto-settings:${store.id}`, JSON.stringify(nextSettings)); } catch {}
    if (mode === "demo") {
      await (api as any).updateAutomationSettings?.({ gameId: game.id, storeId: store.id, enabled: true, reserveBalance: nextSettings.reserveBalance });
    } else {
      await (api as any).updateAutomationSettings?.({ gameId: game.id, storeId: store.id, enabled: true, reserveBalanceKopecks: nextSettings.reserveBalance });
    }
    for (const item of inventory) {
      await api.upsertAutomationRule({
        gameId: game.id,
        storeId: store.id,
        productId: item.productId,
        isEnabled: true,
        minimumStock: 3,
        orderQuantity: 10,
      });
    }
    await loadAll();
    notify("ok", "Пресет автозаказа применён ко всем товарам");
  });

  const handleSaveAllAutomation = () => act(async () => {
    if (!store || !game) return;
    for (const item of inventory) {
      const draft = autoDraft[item.productId] ?? { enabled: false, minimumStock: 3, orderQuantity: 10 };
      await api.upsertAutomationRule({
        gameId: game.id,
        storeId: store.id,
        productId: item.productId,
        isEnabled: !!draft.enabled,
        minimumStock: Math.max(0, Math.floor(Number(draft.minimumStock) || 0)),
        orderQuantity: Math.max(1, Math.floor(Number(draft.orderQuantity) || 1)),
      });
    }
    await loadAll();
    notify("ok", "Все правила автозаказа сохранены");
  });

  const handleUpdateAutoSettings = (patch: Partial<AutomationSettings>) => {
    if (!store || !game) return;
    const next = { ...autoSettings, ...patch };
    setAutoSettings(next);
    try { localStorage.setItem(`retail:auto-settings:${store.id}`, JSON.stringify(next)); } catch {}
    if (mode === "demo") {
      void (api as any).updateAutomationSettings?.({ gameId: game.id, storeId: store.id, enabled: next.enabled, reserveBalance: next.reserveBalance });
    } else {
      void (api as any).updateAutomationSettings?.({ gameId: game.id, storeId: store.id, enabled: next.enabled, reserveBalanceKopecks: next.reserveBalance }).catch(() => {});
    }
  };

  const handleWithdraw = () => act(async () => {
    if (!store || !game) return;
    const amount = toKopecks(withdrawAmount);
    const body = { gameId: game.id, storeId: store.id, amount, description: "Личное изъятие владельца" };
    await runIdempotent("withdraw", body, (key) => api.withdraw(body, key));
    await loadAll();
    notify("ok", "Личное изъятие выполнено");
  });

  const applyHistoryFilter = () => act(async () => { await loadAll(1, opType, opQuery, undefined, opLimit); });

  const handleSelectStore = (storeId: string) => act(async () => {
    if (!storeId || storeId === selectedStoreId) return;
    setSelectedStoreId(storeId);
    setInventory([]);
    setVisit(null);
    setVisits([]);
    setOperations([]);
    setRecentOps([]);
    setOpTotal(0);
    setOpPage(1);
    setOpPages(1);
    setSelectedOp(null);
    setAutomationRules([]);
    setAutomationLogs([]);
    setDemandCoeffs([]);
    setDemandLogs([]);
    setDemandResult(null);
    setSimResult(null);
    setAutoDraft({});
    setBuyQty({});
    setPriceEdit({});
    setSceneFlash(null);
    await loadAll(1, opType, opQuery, storeId, opLimit);
  });

  
  const handleConsistencyCheck = () => act(async () => {
    if (!game) return;
    setConsistencyBusy(true);
    try {
      const report = await (api as any).getFinanceConsistency(game.id, store?.id);
      setConsistencyReport(report);
      notify(report.status === "balanced" ? "ok" : report.status === "insufficient_data" ? "err" : "err", report.summary?.message ?? "Проверка завершена");
    } finally {
      setConsistencyBusy(false);
    }
  });

  const openOperationFromReport = (operationId: string) => act(async () => {
    if (!game) return;
    // Read-only: fetch the operation and locate it in history.
    const res = await (api as any).getOperation(game.id, operationId);
    const target = (res?.operation ?? null) as Operation | null;
    if (!target) { notify("err", "Операция не найдена"); return; }

    const targetStoreId = (target as any).storeId ?? (target as any).store?.id ?? store?.id ?? game.stores?.[0]?.id;
    if (!targetStoreId) { notify("err", "Не удалось определить магазин операции"); return; }

    // Clear filters so the selected operation is not hidden by stale filters.
    setOpType("");
    setOpQuery("");
    setOpPage(1);
    setMobileView("history");
    setTab("history");

    const limit = opLimit || 20;
    let foundPage = 1;
    let found: Operation | null = null;
    for (let page = 1; page <= 50; page++) {
      const data = await api.getOperations({ gameId: game.id, storeId: targetStoreId, page, limit });
      const items = data.items ?? [];
      const hit = items.find((o) => o.id === operationId) ?? null;
      if (hit) { found = hit; foundPage = page; break; }
      const pages = Math.max(1, data.pages ?? page);
      if (page >= pages || items.length === 0) break;
    }

    await loadAll(found ? foundPage : 1, "", "", targetStoreId, limit);
    setSelectedOp(found ?? target);
  });

  const openHistoryForReconciliation = (categoryKey: string) => {
    const typeMap: Record<string, string> = {
      salesRevenue: "SALE",
      operatingExpenses: "OPERATING_EXPENSE",
      ownerWithdrawals: "OWNER_WITHDRAWAL",
      openingBalance: "OPENING_BALANCE",
    };
    // Purchases include both PURCHASE and AUTOMATION_PURCHASE; history filter supports a single type,
    // so use text query that matches both descriptions.
    const nextType = typeMap[categoryKey] ?? "";
    const nextQuery = categoryKey === "purchases" ? "закуп" : "";
    setTab("history");
    setMobileView("history");
    setOpType(nextType);
    setOpQuery(nextQuery);
    setOpPage(1);
    void act(async () => { await loadAll(1, nextType, nextQuery, undefined, opLimit); });
  };
if (loading) return <div className="p-8 text-slate-600">Загрузка игры...</div>;
  if (!game || !store) return <div className="p-8 text-rose-700">Игра не найдена. Проверьте backend/API.</div>;

  const totalStock = inventory.reduce((a, i) => a + i.quantity, 0);
  const outOfStockCount = inventory.filter((i) => i.quantity <= 0).length;
  const netProfit = finance?.metrics.netProfit ?? "0";
  const conditions = progressionStatus?.conditions ?? [];
  const metCount = conditions.filter((c: any) => c.met).length;
  const progressPct = conditions.length > 0 ? Math.round((metCount / conditions.length) * 100) : 100;
  const stageLabel = progressionStatus?.currentStageLabel ?? (game.currentStage === "STORE" ? "Магазин" : game.currentStage === "CHAIN" ? "Торговая сеть" : "Ларёк");
  const stageReady = !!progressionStatus?.canUpgrade || !!progressionStatus?.canOpenBranch;
  const lastFeedEvent = (() => {
    const items: { text: string; tone: string; at: string }[] = [];
    for (const v of visits) {
      const product = v.product?.name ?? "Товар";
      const name = v.customer?.name ?? "Покупатель";
      if (v.status === "SERVED") items.push({ text: `✅ ${name} купил(а) ${product}`, tone: "sale", at: v.createdAt });
      else if (v.status === "PARTIALLY_SERVED") items.push({ text: `⚠️ ${name}: частично ${product}`, tone: "unmet", at: v.createdAt });
      else if (v.status === "LEFT_UNMET") items.push({ text: `❌ ${name}: нет ${product}`, tone: "unmet", at: v.createdAt });
      else if (v.status === "WAITING") items.push({ text: `🧍 ${name} у прилавка`, tone: "info", at: v.createdAt });
    }
    for (const log of automationLogs) items.push({ text: `🤖 Автозаказ: ${log.rule?.product?.name ?? "Товар"}`, tone: "auto", at: log.createdAt });
    for (const op of recentOps) {
      if (!["PURCHASE", "AUTOMATION_PURCHASE", "OPERATING_EXPENSE", "OWNER_WITHDRAWAL"].includes(op.type)) continue;
      const label = opTypeLabels[op.type] ?? op.type;
      items.push({ text: `${op.type === "PURCHASE" || op.type === "AUTOMATION_PURCHASE" ? "📦" : "💸"} ${label}`, tone: "info", at: op.createdAt });
    }
    items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return items[0] ?? null;
  })();

  const goMobile = (view: MobileView) => {
    setMobileView(view);
    if (view === "hall" || view === "goods") {
      setTab("shop");
      if (view === "goods") setManageDrawerOpen(true);
      if (view === "hall") setManageDrawerOpen(false);
    } else {
      setManageDrawerOpen(false);
      setTab(view);
      refresh();
    }
  };

  return (
    <div className="game-shell">
      <div className="game-container">
        <header className="hud">
          <div className="hud-top">
            <div className="brand-block">
              <div className="brand-mark" aria-hidden="true">🏪</div>
              <div>
                <div className="brand-title">Retail Simulator</div>
                <div className="brand-sub">От ларька до торговой сети{mode === "demo" ? " · Демо-режим" : ""}</div>
              </div>
            </div>

            <div className="hud-mobile-actions">
              <button type="button" onClick={handleAdvanceDay} disabled={busy} className="hud-btn hud-btn--gold hud-btn--mobile-day" aria-label="Следующий день" data-tour="next-day">
                <span aria-hidden="true">☀️</span><span className="hud-btn__label">День</span>
              </button>
              <div className="mobile-menu-wrap">
                <button type="button" className="hud-btn hud-btn--ghost hud-btn--menu" aria-label="Меню" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((v) => !v)}>⋮</button>
                {mobileMenuOpen && (
                  <div className="mobile-menu" role="menu">
                    <button type="button" role="menuitem" className="mobile-menu__item" onClick={() => { setHelpOpen(true); setMobileMenuOpen(false); }}>Как играть</button>
                    <button type="button" role="menuitem" className="mobile-menu__item mobile-menu__item--danger" onClick={() => { setMobileMenuOpen(false); void act(async () => {
                      if (!game) return;
                      if (!confirm("Начать новую игру? Текущий прогресс будет сброшен.")) return;
                      await api.resetGame(game.id);
                      setSelectedStoreId(null);
                      setInventory([]); setVisit(null); setVisits([]); setOperations([]); setRecentOps([]);
                      setAutomationRules([]); setAutomationLogs([]); setProgressionStatus(null);
                      setDemandCoeffs([]); setDemandLogs([]); setDemandResult(null);
                      await loadAll(1, "", "", null); notify("ok", "Новая игра начата");
                    }); }}>Новая игра</button>
                  </div>
                )}
              </div>
            </div>

            <div className="hud-stats">
              <div className="hud-stat hud-stat--day">
                <div className="hud-stat__label">День</div>
                <div className="hud-stat__value">{game.currentDay}</div>
              </div>
              <button type="button" className="hud-stat hud-stat--balance hud-stat--tap" onClick={() => setMobileKpiOpen((v) => !v)} aria-expanded={mobileKpiOpen} aria-label="Баланс. Нажмите, чтобы показать детали">
                <div className="hud-stat__label">Баланс <span className="hud-stat__caret" aria-hidden="true">▾</span></div>
                <div className="hud-stat__value">{formatMoney(game.balance)}</div>
              </button>
              <div className="hud-stat hud-stat--desktop-only">
                <div className="hud-stat__label">Выручка <button type="button" className="info-dot info-dot--dark" aria-label="Подсказка: выручка" onClick={(e) => { e.stopPropagation(); setActiveTip('revenue'); }}>i</button></div>
                <div className="hud-stat__value">{formatMoney(finance?.metrics.revenue ?? "0")}</div>
              </div>
              <div className="hud-stat" data-tour="profit">
                <div className="hud-stat__label">Прибыль <button type="button" className="info-dot info-dot--dark hud-stat__info-desktop" aria-label="Подсказка: прибыль" onClick={(e) => { e.stopPropagation(); setActiveTip('profit'); }}>i</button></div>
                <div className={`hud-stat__value ${BigInt(netProfit) < 0n ? "is-bad" : ""}`}>{formatMoney(netProfit)}</div>
              </div>
              <div className="hud-stat hud-stat--compact hud-stat--desktop-only">
                <div className="hud-stat__label">На складе</div>
                <div className="hud-stat__value">{totalStock} шт.</div>
              </div>
            </div>

            {mobileKpiOpen && (
              <div className="mobile-kpi-drawer">
                <div className="mobile-kpi-drawer__item"><span>Выручка</span><strong>{formatMoney(finance?.metrics.revenue ?? "0")}</strong></div>
                <div className="mobile-kpi-drawer__item"><span>На складе</span><strong>{totalStock} шт.</strong></div>
                <div className="mobile-kpi-drawer__item"><span>Продаж</span><strong>{finance?.metrics.salesCount ?? 0}</strong></div>
              </div>
            )}

            <div className="hud-top__status">
              <div className={`stage-pill ${stageReady ? "stage-pill--ready" : ""}`} aria-label={`Этап: ${stageLabel}. Прогресс ${progressPct}%`}>
                <span className="stage-pill__dot" aria-hidden="true" />
                <span>
                  <span className="stage-pill__label">Этап: {stageLabel}</span>
                  <span className="stage-pill__sub">{stageReady ? "Доступно развитие" : `Прогресс ${progressPct}%`}</span>
                </span>
                <span className="stage-progress" aria-hidden="true"><span style={{ width: `${progressPct}%` }} /></span>
              </div>
              <span className="points-chip points-chip--dark" title="Количество продаж (обслуженных визитов)">
                <span aria-hidden="true">⭐</span> {finance?.metrics.salesCount ?? 0} продаж
              </span>
            </div>
          </div>

          <div className="hud-nav">
            <nav className="nav-tabs" aria-label="Основные разделы">
              {([
                { k: "shop" as Tab, label: "Магазин", icon: "🏪" },
                { k: "finance" as Tab, label: "Финансы", icon: "📊" },
                { k: "history" as Tab, label: "История", icon: "🧾" },
              ]).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.k}
                  className={`nav-tab ${tab === t.k ? "is-active" : ""}`}
                  onClick={() => {
                    setTab(t.k);
                    if (t.k === "shop") setMobileView("hall");
                    else setMobileView(t.k);
                    if (t.k !== "shop") {
                      setManageDrawerOpen(false);
                      refresh();
                    }
                  }}
                >
                  <span aria-hidden="true">{t.icon}</span> {t.label}
                </button>
              ))}
            </nav>

            <div className="hud-nav__right">
              <label className="store-picker">
                <span className="store-picker__label">Торговая точка</span>
                <select
                  value={store.id}
                  onChange={(e) => void handleSelectStore(e.target.value)}
                  disabled={busy}
                  aria-label="Торговая точка"
                  className="store-picker__select"
                >
                  {(game.stores ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.type === "BRANCH" ? "📍" : "🏪"} {st.name} ({st.type === "BRANCH" ? "филиал" : st.type === "SHOP" ? "магазин" : "ларёк"})
                    </option>
                  ))}
                </select>
              </label>
              {tab === "shop" && (
                <button
                  type="button"
                  onClick={() => setManageDrawerOpen(true)}
                  className="hud-btn hud-btn--ghost hud-btn--drawer-toggle"
                  aria-haspopup="dialog"
                  aria-expanded={manageDrawerOpen}
                  aria-controls="management-drawer"
                  title="Открыть управление магазином"
                >
                  <span aria-hidden="true">⚙️</span>
                  <span>Управление</span>
                  {outOfStockCount > 0 && <span className="hud-btn__badge">{outOfStockCount}</span>}
                </button>
              )}
              <button type="button" onClick={handleAdvanceDay} disabled={busy} className="hud-btn hud-btn--gold hud-btn--desktop-only" data-tour="next-day">
                Следующий день
              </button>
              <button type="button" onClick={() => setHelpOpen(true)} disabled={busy} className="hud-btn hud-btn--ghost hud-btn--desktop-only" title="Как играть">
                Как играть
              </button>
              {mode !== "demo" && (
                <button
                  type="button"
                  onClick={() => { setMode("demo"); setSelectedStoreId(null); setLoading(true); notify("ok","Демо-режим включён"); }}
                  disabled={busy}
                  className="hud-btn hud-btn--ghost hud-btn--desktop-only"
                  title="Включить демонстрационный режим"
                >
                  Демо-режим
                </button>
              )}
              <button
                type="button"
                onClick={() => act(async () => {
                  if (!game) return;
                  if (!confirm("Начать новую игру? Текущий прогресс будет сброшен.")) return;
                  await api.resetGame(game.id);
                  setSelectedStoreId(null);
                  setInventory([]);
                  setVisit(null);
                  setVisits([]);
                  setOperations([]);
                  setRecentOps([]);
                  setAutomationRules([]);
                  setAutomationLogs([]);
                  setProgressionStatus(null);
                  setDemandCoeffs([]);
                  setDemandLogs([]);
                  setDemandResult(null);
                  await loadAll(1, "", "", null);
                  notify("ok", "Новая игра начата");
                })}
                disabled={busy}
                className="hud-btn hud-btn--danger hud-btn--desktop-only"
                title="Сбросить прогресс и начать заново"
              >
                Новая игра
              </button>
            </div>
          </div>
        </header>

        {notice && (
          <div className={`notice-toast notice-toast--${notice.kind === "ok" ? "ok" : "err"}`} role="status">
            {notice.text}
          </div>
        )}

        {tab === "shop" && (
          <main className={`mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_500px] shop-layout mobile-view-${mobileView}`}>
            <div className={`min-w-0 space-y-5 shop-hall-pane ${mobileView === "goods" ? "mobile-hidden" : ""}`}>
              <StoreScene
                game={game}
                store={store}
                inventory={inventory}
                visit={visit}
                busy={busy}
                flash={sceneFlash}
                onNextCustomer={handleNextCustomer}
                onServe={handleServe}
                onSelectStore={handleSelectStore}
                onSelectProduct={(productId) => { setDockTab("assortment"); setFocusProductId(productId); setMobileView("goods"); setTab("shop"); setManageDrawerOpen(true); }}
                demandCoeffs={demandCoeffs}
                demandResult={demandResult}
                demandStatus={demandStatus}
                salesCount={finance?.metrics.salesCount ?? 0}
                automationRules={automationRules}
                automationEnabled={autoSettings.enabled}
                visits={visits}
                lastReceipt={lastReceipt}
                todayOps={todayOps}
              />
              <div className="mobile-event-ticker" aria-live="polite">
                <span className="mobile-event-ticker__label">Событие</span>
                <span className={`mobile-event-ticker__text ${lastFeedEvent ? `is-${lastFeedEvent.tone}` : ""}`}>{lastFeedEvent?.text ?? "Пока событий нет"}</span>
              </div>
              <div className="desktop-event-feed">
                <EventFeed visits={visits} operations={recentOps} automationLogs={automationLogs} />
              </div>
            </div>

            {manageDrawerOpen && <button type="button" className="manage-drawer-backdrop" aria-label="Закрыть панель управления" onClick={() => setManageDrawerOpen(false)} />}
            <aside id="management-drawer" className={`min-w-0 shop-goods-pane ${mobileView === "hall" ? "mobile-hidden" : ""} ${manageDrawerOpen ? "is-drawer-open" : ""}`}>
              <section className="panel-card dock">
                <div className="drawer-close-row">
                  <button type="button" className="drawer-close-btn" onClick={() => setManageDrawerOpen(false)} aria-label="Закрыть панель управления">×</button>
                </div>
                <div className="dock-head">
                  <div>
                    <h2 className="dock-title">Управление магазином</h2>
                    <p className="dock-sub">{store.name}</p>
                  </div>
                  <span className="points-chip">{game.stores.length}/{progressionStatus?.maxStores ?? 3} точек</span>
                </div>
                <div className="dock-tabs" role="tablist" aria-label="Панели управления">
                  {dockTabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={dockTab === t.id}
                      onClick={() => setDockTab(t.id)}
                      className={`dock-tab ${dockTab === t.id ? "is-active" : ""}`}
                    >
                      <span aria-hidden="true">{t.icon}</span>
                      {t.label}
                      {t.id === "growth" && stageReady && <span className="dock-tab__dot" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
                <div className="dock-body">
                  {dockTab === "assortment" && (
                    <AssortmentPanel
                      inventory={inventory}
                      busy={busy}
                      buyQty={buyQty}
                      priceEdit={priceEdit}
                      setBuyQty={setBuyQty}
                      setPriceEdit={setPriceEdit}
                      onPurchase={handlePurchase}
                      onPriceSave={handlePriceSave}
                      onPurchaseAllMissing={handlePurchaseMissing}
                      focusProductId={focusProductId}
                      onFocusHandled={() => setFocusProductId(null)}
                    />
                  )}
                  {dockTab === "money" && (
                    <MoneyPanel
                      busy={busy}
                      game={game}
                      finance={finance}
                      expenseCategory={expenseCategory}
                      setExpenseCategory={setExpenseCategory}
                      expenseAmount={expenseAmount}
                      setExpenseAmount={setExpenseAmount}
                      expenseDesc={expenseDesc}
                      setExpenseDesc={setExpenseDesc}
                      onExpense={handleExpense}
                      withdrawAmount={withdrawAmount}
                      setWithdrawAmount={setWithdrawAmount}
                      onWithdraw={handleWithdraw}
                      simDays={simDays}
                      setSimDays={setSimDays}
                      simCustomersPerDay={simCustomersPerDay}
                      setSimCustomersPerDay={setSimCustomersPerDay}
                      simSeed={simSeed}
                      setSimSeed={setSimSeed}
                      simResult={simResult}
                      onSimulate={handleSimulate}
                    />
                  )}
                  {dockTab === "growth" && (
                    <GrowthPanel
                      game={game}
                      busy={busy}
                      progressionStatus={progressionStatus}
                      onUpgrade={handleUpgradeStage}
                      onOpenBranch={handleOpenBranch}
                      demandCoeffs={demandCoeffs}
                      demandLogs={demandLogs}
                      demandResult={demandResult}
                      onAnalyzeDemand={handleAnalyzeDemand}
                      onResetDemand={handleResetDemand}
                      inventory={inventory}
                    />
                  )}
                  {dockTab === "automation" && (
                    <AutomationPanel
                      inventory={inventory}
                      busy={busy}
                      autoDraft={autoDraft}
                      setAutoDraft={setAutoDraft}
                      automationRules={automationRules}
                      automationLogs={automationLogs}
                      settings={autoSettings}
                      onSave={handleSaveAutomation}
                      onSaveAll={handleSaveAllAutomation}
                      onApplyPreset={handleApplyAutoPreset}
                      onUpdateSettings={handleUpdateAutoSettings}
                    />
                  )}
                </div>
              </section>
            </aside>
          </main>
        )}

        {tab === "finance" && finance && (
          <main className="mt-5 grid gap-5 xl:grid-cols-2">
            <section className="panel-card">
              <h2 className="text-xl font-extrabold">Финансовая сводка</h2>
              <p className="panel-desc">Показатели выбранной точки на сегодня. Общий баланс компании — по всем точкам сети.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  ["Текущий баланс", finance.metrics.currentBalance],
                  ["Начальный баланс", finance.metrics.initialBalance],
                  ["Выручка", finance.metrics.revenue],
                  ["Себестоимость продаж", finance.metrics.cogs],
                  ["Валовая прибыль", finance.metrics.grossProfit],
                  ["Операционные расходы", finance.metrics.operatingExpenses],
                  ["Чистая прибыль", finance.metrics.netProfit],
                  ["Закупки (денежный поток)", finance.metrics.purchasesTotal],
                  ["Вывод средств", finance.metrics.withdrawalsTotal],
                ].map(([label, value]) => {
                  const isNetProfit = label === "Чистая прибыль";
                  const isNegative = BigInt(value as string) < 0n;
                  return (
                    <div
                      key={label}
                      className={`panel-block finance-metric ${isNetProfit ? `finance-metric--profit ${isNegative ? "is-negative" : "is-positive"}` : ""}`}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8a765c] finance-metric__label">{label}</div>
                      <div className={`mt-1 font-extrabold finance-metric__value ${isNetProfit ? "text-2xl" : "text-lg"}`}>{formatMoney(value as string)}</div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="panel-card">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-xl font-extrabold">Сверка баланса</h2>
                  <p className="mt-1 text-sm text-[#7b6a54]">Проверка общего денежного баланса игры по фактическим операциям. Показатели выручки/прибыли могут быть отфильтрованы по магазину, но сверка баланса всегда выполняется по всему игровому журналу.</p>
                </div>
                <button
                  type="button"
                  onClick={handleConsistencyCheck}
                  disabled={busy || consistencyBusy}
                  className="btn-panel btn-panel--dark"
                  style={{ padding: "8px 14px", fontSize: 13, borderRadius: 10, lineHeight: 1.25, alignSelf: "flex-start", whiteSpace: "nowrap" }}
                >
                  {consistencyBusy ? "Проверка..." : "Проверить консистентность"}
                </button>
              </div>

              {(() => {
                const r = finance.reconciliation;
                const rawDiffStr = String(r.difference ?? "0").trim();
                let diff = 0n;
                try {
                  diff = BigInt(rawDiffStr);
                } catch {
                  const asNum = Number(rawDiffStr.replace(",", "."));
                  diff = BigInt(Math.round((Number.isFinite(asNum) ? asNum : 0) * 100));
                }
                const diffAbs = diff < 0n ? -diff : diff;
                // Round to kopecks: treat |diff| < 0.01 ₽ (i.e. < 1 kopeck) as no discrepancy.
                const diffIsZero = diffAbs < 1n;
                const rawStatus = r.status ?? (r.matches ? "balanced" : "mismatch");
                const status = rawStatus === "insufficient_data" ? "insufficient_data" : (diffIsZero ? "balanced" : "mismatch");
                const hasAmountMismatch = !diffIsZero;
                const badge = status === "balanced"
                  ? { text: "✅ Баланс сходится", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" }
                  : status === "insufficient_data"
                    ? { text: "Недостаточно данных", cls: "bg-amber-50 text-amber-800 ring-1 ring-amber-200" }
                    : { text: "Обнаружено расхождение", cls: "bg-rose-50 text-rose-700 ring-1 ring-rose-200" };
                const rows = (r.categories && r.categories.length > 0 ? r.categories : [
                  { key: "openingBalance", label: "Начальный капитал", sign: "+" as const, amount: r.openingBalance, count: 0, operationTypes: ["OPENING_BALANCE"] },
                  { key: "salesRevenue", label: "Поступления от продаж", sign: "+" as const, amount: r.ledgerRevenue, count: 0, operationTypes: ["SALE"] },
                  { key: "purchases", label: "Закупки", sign: "-" as const, amount: r.ledgerPurchases, count: 0, operationTypes: ["PURCHASE","AUTOMATION_PURCHASE"] },
                  { key: "operatingExpenses", label: "Операционные расходы", sign: "-" as const, amount: r.ledgerExpenses, count: 0, operationTypes: ["OPERATING_EXPENSE"] },
                  { key: "ownerWithdrawals", label: "Изъятия владельца", sign: "-" as const, amount: r.ledgerWithdrawals, count: 0, operationTypes: ["OWNER_WITHDRAWAL"] },
                ]);
                return (
                  <div className="mt-4 text-sm" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div className={`rounded-xl px-3 py-3 font-bold ${badge.cls}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>{badge.text}</span>
                        <span className="text-xs font-semibold opacity-80">Проверено: {r.checkedAt ? formatDate(r.checkedAt) : "—"}</span>
                      </div>
                      {status === "mismatch" && hasAmountMismatch && (
                        <div className="mt-1 text-sm font-semibold">
                          Расхождение: {diff > 0n ? "+" : "−"}{formatMoney(diffAbs.toString())} ({diff > 0n ? "фактический баланс больше расчётного" : "фактический баланс меньше расчётного"}).
                        </div>
                      )}
                      {status === "insufficient_data" && r.insufficientDataReason && (
                        <div className="mt-1 text-sm font-semibold">{r.insufficientDataReason}</div>
                      )}
                    </div>

                    <div style={{ background: "#f8f9fa", padding: "10px 12px", borderRadius: 8, marginTop: 4, marginBottom: 0 }}>
                      <div className="text-xs font-semibold uppercase tracking-wide text-[#8a765c]">Формула сверки</div>
                      <div className="mt-1 text-sm text-[#4c3a22]">{r.formula || "Начальный капитал + поступления от продаж − закупки − операционные расходы − изъятия владельца = расчётный баланс"}</div>
                    </div>

                    <div className="space-y-2">
                      {rows.map((row: any) => (
                        <button
                          key={row.key}
                          type="button"
                          onClick={() => openHistoryForReconciliation(row.key)}
                          className="recon-line flex w-full items-center justify-between gap-3 rounded-xl bg-white/60 px-3 py-2 text-left ring-1 ring-[rgba(120,85,35,.12)] transition hover:bg-white/90"
                          title="Открыть операции в истории"
                        >
                          <span className="min-w-0 break-words">
                            <span className="font-semibold text-[#6b5536]">{row.sign}</span> {row.label}
                            {typeof row.count === "number" && row.count > 0 && <span className="ml-2 text-xs text-[#8a765c]">({row.count} оп.)</span>}
                          </span>
                          <span className="font-semibold whitespace-nowrap">{formatMoney(row.amount as string)}</span>
                        </button>
                      ))}
                    </div>

                    <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: 12, marginTop: 0 }}>
                      <div className="flex items-center justify-between gap-3 px-3 py-2" style={{ fontWeight: 800, fontSize: 16 }}>
                        <span className="min-w-0">Расчётный баланс</span><span className="whitespace-nowrap">{formatMoney(r.expectedBalance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 px-3 py-2 font-bold">
                        <span className="min-w-0">Фактический баланс</span><span className="whitespace-nowrap">{formatMoney(r.actualBalance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 px-3 py-2 font-bold">
                        <span className="min-w-0">Расхождение</span>
                        <span className={`whitespace-nowrap ${diffIsZero ? "text-emerald-700" : "text-rose-700"}`}>{diffIsZero ? "" : (diff > 0n ? "+" : "−")}{formatMoney(diffAbs.toString())}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="text-sm font-semibold text-[#6b5536]"
                      style={{ marginTop: 0, alignSelf: "flex-start", padding: "8px 12px", borderRadius: 8, border: "1px solid #d8ccb8", background: "#f7f3ec", cursor: "pointer" }}
                      onClick={() => setReconDetailsOpen(v => !v)}
                    >
                      {reconDetailsOpen ? "Скрыть детали проверки" : "Показать детали проверки"}
                    </button>

                    {reconDetailsOpen && (
                      <div className="rounded-xl bg-white/60 px-3 py-3 ring-1 ring-[rgba(120,85,35,.12)] space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wide text-[#8a765c]">Детали</div>
                        <div className="grid gap-1 sm:grid-cols-2">
                          <div><span className="text-slate-500">Операций в журнале:</span> {r.operationsCount ?? "—"}</div>
                          <div><span className="text-slate-500">Операций, влияющих на баланс:</span> {r.balanceAffectingOperationsCount ?? "—"}</div>
                          <div><span className="text-slate-500">Период:</span> {r.period?.from ? formatDate(r.period.from) : "—"}{r.period?.to ? ` — ${formatDate(r.period.to)}` : ""}</div>
                          <div><span className="text-slate-500">Дни игры:</span> {r.period?.gameDayFrom ?? "—"}{r.period?.gameDayTo != null ? ` — ${r.period.gameDayTo}` : ""}</div>
                        </div>
                        <div className="text-xs text-[#7b6a54]">
                          Примечание: COGS (себестоимость продаж) используется для расчёта прибыли, но не вычитается из баланса повторно — закупки уже уменьшили денежный баланс.
                        </div>
                        {r.issues && r.issues.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-semibold text-rose-700">Найденные проблемы ({r.issues.length}):</div>
                            {r.issues.map((issue: any, i: number) => (
                              <div key={`${issue.code}-${i}`} className="rounded-lg bg-rose-50 px-2 py-1 text-rose-700">
                                {issue.message}
                                {issue.operationId && <button type="button" className="ml-2 underline" onClick={() => void openOperationFromReport(issue.operationId!)}>Открыть в истории</button>}
                              </div>
                            ))}
                          </div>
                        )}
                        {(!r.issues || r.issues.length === 0) && status === "balanced" && (
                          <div className="rounded-lg bg-emerald-50 px-2 py-2 text-emerald-700">Проблем не обнаружено. Цепочка баланса и суммы по категориям согласованы.</div>
                        )}
                        {status === "insufficient_data" && (
                          <div className="rounded-lg bg-amber-50 px-2 py-2 text-amber-800">Проверка не подтверждает корректность баланса: недостаточно данных для достоверного вывода.</div>
                        )}
                      </div>
                    )}

                    {consistencyReport && (
                      <div className="rounded-xl bg-white/70 px-3 py-3 ring-1 ring-[rgba(120,85,35,.16)] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold">Отчёт проверки консистентности</div>
                          <div className="text-xs text-[#8a765c]">{formatDate(consistencyReport.checkedAt)}</div>
                        </div>
                        <div className={`rounded-lg px-2 py-2 font-semibold ${consistencyReport.status === "balanced" ? "bg-emerald-50 text-emerald-700" : consistencyReport.status === "insufficient_data" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700"}`}>
                          {consistencyReport.summary.message}
                        </div>
                        <div className="grid gap-1 sm:grid-cols-2">
                          <div><span className="text-slate-500">Проверено операций:</span> {consistencyReport.operationsCount}</div>
                          <div><span className="text-slate-500">Влияют на баланс:</span> {consistencyReport.balanceAffectingOperationsCount}</div>
                          <div><span className="text-slate-500">Расчётный баланс:</span> {formatMoney(consistencyReport.totals.expectedBalance)}</div>
                          <div><span className="text-slate-500">Фактический баланс:</span> {formatMoney(consistencyReport.totals.actualBalance)}</div>
                          <div><span className="text-slate-500">Расхождение:</span> {formatMoney((BigInt(consistencyReport.totals.difference) < 0n ? (-BigInt(consistencyReport.totals.difference)).toString() : consistencyReport.totals.difference))}{BigInt(consistencyReport.totals.difference) > 0n ? " (факт больше)" : BigInt(consistencyReport.totals.difference) < 0n ? " (факт меньше)" : ""}</div>
                          <div><span className="text-slate-500">Период:</span> {consistencyReport.period.from ? formatDate(consistencyReport.period.from) : "—"}{consistencyReport.period.to ? ` — ${formatDate(consistencyReport.period.to)}` : ""}</div>
                        </div>
                        <div className="text-xs text-[#7b6a54]">
                          Проверки: формула {consistencyReport.checks.balanceFormulaMatches ? "OK" : "ошибка"}; цепочка балансов {consistencyReport.checks.chainConsistent ? "OK" : "ошибка"}; дельты операций {consistencyReport.checks.operationDeltasConsistent ? "OK" : "ошибка"}; баланс игры = последняя операция {consistencyReport.checks.lastOperationMatchesGameBalance === null ? "н/д" : consistencyReport.checks.lastOperationMatchesGameBalance ? "OK" : "ошибка"}.
                        </div>
                        {consistencyReport.issues.length > 0 ? (
                          <div className="space-y-1">
                            {consistencyReport.issues.map((issue, i) => (
                              <div key={`${issue.code}-${i}`} className={`rounded-lg px-2 py-1 ${issue.severity === "error" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>
                                {issue.message}
                                {issue.operationId && <button type="button" className="ml-2 underline" onClick={() => void openOperationFromReport(issue.operationId!)}>Открыть в истории</button>}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-lg bg-emerald-50 px-2 py-2 text-emerald-700">Проблем не найдено.</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </section>
          </main>
        )}

        {tab === "history" && (
          <main className="mt-5">
            <section className="panel-card">
              <div className="history-head">
                <div className="min-w-0 history-head__title">
                  <div>
                    <h2 className="text-xl font-extrabold">История операций</h2>
                    <p className="panel-desc">Всего: {opTotal}. Показаны последние записи с фильтрами.</p>
                  </div>
                  <button type="button" className="history-filter-toggle" onClick={() => setMobileFiltersOpen((v) => !v)} aria-expanded={mobileFiltersOpen} aria-controls="history-filters">
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                    Фильтр
                  </button>
                </div>
                <div id="history-filters" className={`history-filters ${mobileFiltersOpen ? "is-open" : ""}`}>
                  <input className="game-input history-search" placeholder="Поиск по товару или описанию" value={opQuery} onChange={e => setOpQuery(e.target.value)} aria-label="Поиск по товару или описанию" />
                  <select className="game-input history-type" value={opType} onChange={e => setOpType(e.target.value)} aria-label="Тип операции">
                    <option value="">Все типы</option>
                    {Object.entries(opTypeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <button type="button" onClick={() => { void applyHistoryFilter(); setMobileFiltersOpen(false); }} className="btn-panel btn-panel--dark history-apply">Применить</button>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto history-table-wrap">
                <table className="min-w-full text-sm history-table">
                  <thead>
                    <tr className="border-b border-[rgba(120,85,35,.18)] text-left text-[#8a765c]">
                      <th className="py-2 pr-3 text-left">День</th>
                      <th className="py-2 pr-3 text-left">Время</th>
                      <th className="py-2 pr-3 text-left">Магазин</th>
                      <th className="py-2 pr-3 text-left">Тип</th>
                      <th className="py-2 pr-3 text-left">Товар / кол-во</th>
                      <th className="py-2 pr-3 text-left">Описание</th>
                      <th className="py-2 pr-3 text-left history-num">Сумма</th>
                      <th className="py-2 pr-3 text-left history-num">Баланс после</th>
                      <th className="py-2 pr-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {operations.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-slate-500">Операций по выбранным условиям не найдено.</td>
                      </tr>
                    )}
                    {operations.map(op => {
                      const items = (op.sale?.items ?? op.purchase?.items ?? []) as Array<any>;
                      const itemText = items.length
                        ? items.map((it: any) => `${it.product?.name ?? "Товар"} x${it.quantity}`).join(", ")
                        : (op.metadata?.productId ? `Товар x${op.metadata?.quantity ?? "-"}` : "—");
                      return (
                        <tr key={op.id} className="border-b border-[rgba(120,85,35,.1)]">
                          <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{op.gameDay ?? "-"}</td>
                          <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{formatDate(op.createdAt)}</td>
                          <td className="py-2 pr-3 whitespace-nowrap">{op.store?.name ?? "—"}</td>
                          <td className="py-2 pr-3"><span className="rounded-full bg-[#f1e6d2] px-2 py-1 text-xs font-semibold text-[#4c3a22]">{opTypeLabels[op.type] || op.type}</span></td>
                          <td className="py-2 pr-3 history-desc" title={itemText}>{itemText}</td>
                          <td className="py-2 pr-3 history-desc">{localizeOperationDescription(op.description)}</td>
                          <td className={`py-2 pr-3 font-semibold whitespace-nowrap history-num ${amountToneClass(op.type, op.amount)}`}>{formatSignedMoney(op.amount, op.type)}</td>
                          <td className="py-2 pr-3 whitespace-nowrap history-num">{formatMoney(op.balanceAfter)}</td>
                          <td className="py-2 pr-3"><button type="button" onClick={() => setSelectedOp(op)} className="history-detail-btn">Детали</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="history-cards">
                {operations.length === 0 && (
                  <div className="history-empty">Операций по выбранным условиям не найдено.</div>
                )}
                {operations.map((op) => {
                  const items = (op.sale?.items ?? op.purchase?.items ?? []) as Array<any>;
                  const itemText = items.length
                    ? items.map((it: any) => `${it.product?.name ?? "Товар"} x${it.quantity}`).join(", ")
                    : (op.metadata?.productId ? `Товар x${op.metadata?.quantity ?? "-"}` : "");
                  return (
                    <button key={op.id} type="button" className="history-card" onClick={() => setSelectedOp(op)}>
                      <div className="history-card__left">
                        <div className="history-card__title">{localizeOperationDescription(op.description)}</div>
                        <div className="history-card__meta">
                          <span className="history-card__type">{opTypeLabels[op.type] || op.type}</span>
                          <span className="history-card__time">День {op.gameDay ?? "-"} · {formatDate(op.createdAt)}</span>
                          <span className="history-card__time">{op.store?.name ?? "—"}{itemText ? ` · ${itemText}` : ""}</span>
                        </div>
                      </div>
                      <div className="history-card__right">
                        <div className={`history-card__amount ${amountToneClass(op.type, op.amount)}`}>{formatSignedMoney(op.amount, op.type)}</div>
                        <div className="history-card__balance">{formatMoney(op.balanceAfter)}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="history-pagination">
                <button type="button" disabled={opPage <= 1 || busy} onClick={() => act(async () => { await loadAll(opPage - 1, opType, opQuery, undefined, opLimit); })} className="history-page-btn">Назад</button>
                <span className="history-page-indicator">Страница {opPage} из {opPages}</span>
                <label className="history-page-size">
                  <span>На странице</span>
                  <select
                    className="game-input history-page-size__select"
                    value={opLimit}
                    onChange={(e) => {
                      const next = Number(e.target.value) || 12;
                      setOpLimit(next);
                      void act(async () => { await loadAll(1, opType, opQuery, undefined, next); });
                    }}
                    disabled={busy}
                    aria-label="Записей на странице"
                  >
                    {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <button type="button" disabled={opPage >= opPages || busy} onClick={() => act(async () => { await loadAll(opPage + 1, opType, opQuery, undefined, opLimit); })} className="history-page-btn">Вперёд</button>
              </div>

              {selectedOp && (() => {
                const items = (selectedOp.sale?.items ?? selectedOp.purchase?.items ?? []) as Array<any>;
                const itemText = items.length
                  ? items.map((it: any) => `${it.product?.name ?? "Товар"} x${it.quantity}`).join(", ")
                  : (selectedOp.metadata?.quantity ? `x${selectedOp.metadata.quantity}` : "-");
                const before = BigInt(selectedOp.balanceBefore ?? "0");
                const after = BigInt(selectedOp.balanceAfter ?? "0");
                const delta = after - before;
                const deltaAbs = delta < 0n ? -delta : delta;
                const deltaText = `${delta > 0n ? "+" : delta < 0n ? "−" : ""}${formatMoney(deltaAbs.toString())}`;
                return (
                <div className="mt-4 rounded-2xl border border-[rgba(120,85,35,.16)] bg-white/60 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-bold">Детали операции</h3>
                    <button type="button" onClick={() => setSelectedOp(null)} className="text-sm text-[#7b6a54] underline">Закрыть</button>
                  </div>
                  <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <div><span className="text-slate-500">ID:</span> {selectedOp.id}</div>
                    <div><span className="text-slate-500">Дата и время:</span> {formatDate(selectedOp.createdAt)}</div>
                    <div><span className="text-slate-500">День игры:</span> {selectedOp.gameDay ?? "-"}</div>
                    <div><span className="text-slate-500">Магазин:</span> {selectedOp.store?.name ?? "-"}</div>
                    <div><span className="text-slate-500">Тип:</span> {opTypeLabels[selectedOp.type] || selectedOp.type}</div>
                    <div><span className="text-slate-500">Сумма операции:</span> <span className={amountToneClass(selectedOp.type, selectedOp.amount)}>{formatSignedMoney(selectedOp.amount, selectedOp.type)}</span></div>
                    <div><span className="text-slate-500">Баланс до:</span> {formatMoney(selectedOp.balanceBefore)}</div>
                    <div><span className="text-slate-500">Изменение баланса:</span> <span className={delta === 0n ? "text-slate-600" : delta > 0n ? "text-emerald-700 font-semibold" : "text-rose-700 font-semibold"}>{deltaText}</span></div>
                    <div><span className="text-slate-500">Баланс после:</span> {formatMoney(selectedOp.balanceAfter)}</div>
                    <div className="sm:col-span-2 min-w-0 break-words"><span className="text-slate-500">Товар / кол-во:</span> {itemText}</div>
                    <div className="sm:col-span-2 min-w-0 break-words"><span className="text-slate-500">Описание:</span> {localizeOperationDescription(selectedOp.description)}</div>
                    {selectedOp.metadata && <pre className="sm:col-span-2 overflow-auto rounded-lg bg-white p-2 text-xs ring-1 ring-slate-200">{JSON.stringify(selectedOp.metadata, null, 2)}</pre>}
                  </div>
                </div>
                );
              })()}
            </section>
          </main>
        )}
      </div>

      <nav className="mobile-bottom-nav" aria-label="Мобильная навигация">
        {([
          { id: "hall" as MobileView, label: "Зал", icon: "🏪" },
          { id: "goods" as MobileView, label: "Товары", icon: "🧺", badge: outOfStockCount > 0 ? outOfStockCount : 0 },
          { id: "finance" as MobileView, label: "Финансы", icon: "📊" },
          { id: "history" as MobileView, label: "История", icon: "🧾" },
        ]).map((item) => (
          <button
            key={item.id}
            type="button"
            className={`mobile-bottom-nav__item ${(mobileView === item.id) ? "is-active" : ""}`}
            aria-current={mobileView === item.id ? "page" : undefined}
            onClick={() => goMobile(item.id)}
          >
            <span className="mobile-bottom-nav__icon" aria-hidden="true">
              {item.icon}
              {!!item.badge && <span className="mobile-bottom-nav__badge">{item.badge}</span>}
            </span>
            <span className="mobile-bottom-nav__label">{item.label}</span>
          </button>
        ))}
      </nav>

      {tourStep && (
        <OnboardingTour
          step={tourStep}
          onSkip={skipTour}
          onNext={() => setTourStep((s) => (s === 2 ? 3 : s))}
          onComplete={completeTour}
        />
      )}

      {helpOpen && (
        <div className="help-overlay" role="dialog" aria-modal="true" aria-label="Как играть" onClick={() => setHelpOpen(false)}>
          <div className="help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="help-modal__head">
              <div>
                <div className="help-modal__title">Как играть</div>
                <div className="help-modal__sub">Короткие правила игры</div>
              </div>
              <button type="button" className="btn-mini btn-mini--dark" onClick={() => setHelpOpen(false)}>Закрыть</button>
            </div>

            <div className="help-cards">
              <div className="help-card">
                <div className="help-card__icon" aria-hidden="true">🧺</div>
                <div className="help-card__title">Закупайте и ставьте наценку</div>
                <div className="help-card__text">Следите за остатками на полках. Ставьте цену выше закупочной — слишком высокая цена снизит спрос, слишком низкая не покроет расходы.</div>
              </div>
              <div className="help-card">
                <div className="help-card__icon" aria-hidden="true">🛒</div>
                <div className="help-card__title">Обслуживайте очередь</div>
                <div className="help-card__text">Вызывайте покупателей на кассу и оформляйте чеки. Чем больше товаров в наличии, тем крупнее средний чек.</div>
              </div>
              <div className="help-card">
                <div className="help-card__icon" aria-hidden="true">📈</div>
                <div className="help-card__title">Следите за арендой и спросом</div>
                <div className="help-card__text">Каждый новый день списывает аренду точки. Используйте «Адаптацию спроса» во вкладке Развитие, чтобы подстраиваться под рынок.</div>
              </div>
              <div className="help-card">
                <div className="help-card__icon" aria-hidden="true">🚀</div>
                <div className="help-card__title">Масштабируйте бизнес</div>
                <div className="help-card__text">Выполняйте цели по выручке и продажам, чтобы улучшить ларёк до магазина, а затем открыть собственную торговую сеть.</div>
              </div>
            </div>

            <div className="help-recon" style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #e5decd" }}>
              <div className="help-h" style={{ fontSize: 16, marginBottom: 6 }}>Сверка баланса (Ledger Reconciliation)</div>
              <p className="panel-desc" style={{ marginTop: 0, marginBottom: 12 }}>
                Раздел в «Деньги / Финансы», который проверяет, сходится ли денежный баланс игры с журналом финансовых операций.
              </p>

              <div className="help-list">
                <div className="help-item">
                  <div className="help-item__n">1</div>
                  <div>
                    <div className="help-item__t">Назначение</div>
                    <div className="help-item__p">Ledger Reconciliation сравнивает расчётный баланс (по операциям) с фактическим балансом игры. Это внутренняя проверка целостности финансового журнала, а не автоматическое исправление ошибок.</div>
                  </div>
                </div>

                <div className="help-item">
                  <div className="help-item__n">2</div>
                  <div>
                    <div className="help-item__t">Формула</div>
                    <div className="help-item__p">
                      <strong>Начальный капитал + поступления от продаж − закупки − операционные расходы − изъятия владельца = расчётный баланс.</strong>
                      <div style={{ marginTop: 6 }}>
                        <div><strong>Начальный капитал</strong> — стартовые деньги игры (OPENING_BALANCE).</div>
                        <div><strong>Поступления от продаж</strong> — деньги, полученные от покупателей (SALE).</div>
                        <div><strong>Закупки</strong> — обычные и автоматические закупки товара (PURCHASE, AUTOMATION_PURCHASE).</div>
                        <div><strong>Операционные расходы</strong> — списания расходов (OPERATING_EXPENSE).</div>
                        <div><strong>Изъятия владельца</strong> — личные изъятия из кассы (OWNER_WITHDRAWAL).</div>
                      </div>
                      <div style={{ marginTop: 6 }}>
                        Себестоимость продаж (COGS) используется для расчёта валовой прибыли, но <strong>не вычитается повторно</strong> из денежного баланса: деньги уже были списаны при закупке товара.
                      </div>
                    </div>
                  </div>
                </div>

                <div className="help-item">
                  <div className="help-item__n">3</div>
                  <div>
                    <div className="help-item__t">Статусы</div>
                    <div className="help-item__p">
                      <div><strong>Баланс сходится</strong> — расчётный и фактический баланс совпадают, проверки целостности журнала пройдены.</div>
                      <div><strong>Обнаружено расхождение</strong> — есть отличие балансов или нарушена целостность цепочки/дельт операций.</div>
                      <div><strong>Недостаточно данных</strong> — данных недостаточно для достоверной проверки (например, нет начального баланса или журнала операций).</div>
                    </div>
                  </div>
                </div>

                <div className="help-item">
                  <div className="help-item__n">4</div>
                  <div>
                    <div className="help-item__t">Какие проверки выполняются</div>
                    <div className="help-item__p">
                      <div>• Совпадение итогового расчётного и фактического баланса.</div>
                      <div>• Последовательность цепочки <code>balanceBefore</code> / <code>balanceAfter</code> между операциями.</div>
                      <div>• Соответствие денежного изменения типу операции (продажа увеличивает баланс, закупка/расход/изъятие уменьшают, нейтральные операции не меняют).</div>
                      <div>• Совпадение <code>balanceAfter</code> последней операции с текущим <code>Game.balance</code>.</div>
                    </div>
                  </div>
                </div>

                <div className="help-item">
                  <div className="help-item__n">5</div>
                  <div>
                    <div className="help-item__t">Как пользоваться</div>
                    <div className="help-item__p">
                      1. Откройте вкладку «Финансы».<br />
                      2. Найдите блок «Сверка баланса».<br />
                      3. Нажмите «Проверить консистентность».<br />
                      4. Посмотрите статус и сумму расхождения (если есть).<br />
                      5. Откройте «Показать детали проверки», чтобы увидеть проверки и найденные проблемы.<br />
                      6. Если у проблемы есть ссылка на операцию, нажмите «Открыть в истории» — откроется соответствующая операция.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="help-recon" style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid #e5decd" }}>
              <div className="help-h" style={{ fontSize: 16, marginBottom: 6 }}>Адаптация спроса и автозаказ</div>
              <div className="help-list">
                <div className="help-item">
                  <div className="help-item__n">6</div>
                  <div>
                    <div className="help-item__t">Адаптация спроса</div>
                    <div className="help-item__p">
                      На панели «Развитие» нажмите «Проанализировать спрос». Анализ использует продажи выбранной точки за последние 3 завершённых игровых дня и корректирует коэффициенты спроса (0.9 / 1.0 / 1.1). Новые коэффициенты влияют на будущие запросы покупателей и симуляцию; история продаж не пересчитывается.
                      <div style={{ marginTop: 6 }}><strong>Сброс:</strong> кнопка «Сбросить к 1.0» возвращает параметры адаптации выбранной точки к начальному значению после подтверждения. История продаж, операции и другие данные магазина не удаляются.</div>
                    </div>
                  </div>
                </div>
                <div className="help-item">
                  <div className="help-item__n">7</div>
                  <div>
                    <div className="help-item__t">Автозаказ</div>
                    <div className="help-item__p">В разделе «Автозаказ» можно настроить правила пополнения по товарам (порог остатка и количество закупки), общий переключатель и резерв баланса. Автозаказ срабатывает после продажи; при нехватке средств закупка не выполняется, а событие фиксируется в журнале.</div>
                  </div>
                </div>
                <div className="help-item">
                  <div className="help-item__n">8</div>
                  <div>
                    <div className="help-item__t">Demo Mode</div>
                    <div className="help-item__p">Демо-режим работает локально в браузере (localStorage) и не требует backend/БД. Он подходит для быстрого просмотра интерфейса. Для проверки реальной серверной логики и PostgreSQL используйте обычный запуск с backend.</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="help-modal__footer">
              <button type="button" className="help-link-btn" onClick={startTour}>Пройти интерактивное обучение заново</button>
              <button type="button" className="btn-game btn-game--green help-ok-btn" onClick={() => setHelpOpen(false)}>Понятно</button>
            </div>
          </div>
        </div>
      )}

      {activeTip && (
        <div className="tip-overlay" onClick={() => setActiveTip(null)}>
          <div className="tip-card" onClick={(e) => e.stopPropagation()}>
            <div className="tip-card__title">{({
              balance: 'Баланс',
              revenue: 'Выручка',
              profit: 'Прибыль',
              purchase: 'Закупка',
              auto: 'Автозаказ',
              adapt: 'Адаптация спроса',
              progress: 'Прогрессия',
            } as Record<string,string>)[activeTip] ?? 'Подсказка'}</div>
            <div className="tip-card__text">{({
              balance: 'Текущие деньги компании с учётом операций выбранной точки и общих средств.',
              revenue: 'Сумма продаж за период.',
              profit: 'Чистая прибыль после выручки, себестоимости товаров и операционных расходов.',
              purchase: 'Закупка товара увеличивает остаток, а также влияет на себестоимость.',
              auto: 'Автозаказ срабатывает в конце дня перед следующим днём: если остаток ниже порога, покупается указанное количество (при наличии денег).',
              adapt: 'Анализ спроса пересчитывает коэффициенты спроса по последним дням. Баланс при этом не меняется.',
              progress: 'Следующий этап открывается, когда выполнены условия по дню, прибыли и формату магазина.',
            } as Record<string,string>)[activeTip]}</div>
            <button type="button" className="btn-mini btn-mini--dark mt-3" onClick={() => setActiveTip(null)}>Понятно</button>
          </div>
        </div>
      )}

    </div>
  );
}

