import { useEffect, useState } from "react";
import { api } from "./services/api";
import type { AutomationLog, AutomationRule, CustomerVisit, FinanceSummary, Game, InventoryItem, Operation, SimulationResult } from "./types/game";
import { formatDate, formatMoney, opTypeLabels, toKopecks } from "./utils/format";
import { runIdempotent } from "./utils/idempotency";
import { StoreScene, type SceneFlash } from "./components/StoreScene";
import { EventFeed } from "./components/EventFeed";
import { AssortmentPanel } from "./components/AssortmentPanel";
import { MoneyPanel } from "./components/MoneyPanel";
import { AutomationPanel } from "./components/AutomationPanel";
import { GrowthPanel } from "./components/GrowthPanel";

type Tab = "shop" | "finance" | "history";
type DockTab = "assortment" | "money" | "growth" | "automation";

const dockTabs: { id: DockTab; label: string; icon: string }[] = [
  { id: "assortment", label: "Ассортимент", icon: "🧺" },
  { id: "money", label: "Деньги", icon: "💰" },
  { id: "growth", label: "Развитие", icon: "🚀" },
  { id: "automation", label: "Автозаказ", icon: "🤖" },
];

export function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [visit, setVisit] = useState<CustomerVisit | null>(null);
  const [visits, setVisits] = useState<CustomerVisit[]>([]);
  const [finance, setFinance] = useState<FinanceSummary | null>(null);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [recentOps, setRecentOps] = useState<Operation[]>([]);
  const [opTotal, setOpTotal] = useState(0);
  const [opPage, setOpPage] = useState(1);
  const [opPages, setOpPages] = useState(1);
  const [opType, setOpType] = useState("");
  const [opQuery, setOpQuery] = useState("");
  const [tab, setTab] = useState<Tab>("shop");
  const [dockTab, setDockTab] = useState<DockTab>("assortment");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [activeTip, setActiveTip] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [sceneFlash, setSceneFlash] = useState<SceneFlash | null>(null);

  const [buyQty, setBuyQty] = useState<Record<string, number>>({});
  const [priceEdit, setPriceEdit] = useState<Record<string, string>>({});
  const [expenseAmount, setExpenseAmount] = useState("100.00");
  const [expenseCategory, setExpenseCategory] = useState("RENT");
  const [expenseDesc, setExpenseDesc] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("100.00");
  const [selectedOp, setSelectedOp] = useState<Operation | null>(null);
  const [simDays, setSimDays] = useState(3);
  const [simCustomersPerDay, setSimCustomersPerDay] = useState(10);
  const [simSeed, setSimSeed] = useState("");
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>([]);
  const [automationLogs, setAutomationLogs] = useState<AutomationLog[]>([]);
  const [autoDraft, setAutoDraft] = useState<Record<string, { enabled: boolean; minimumStock: number; orderQuantity: number }>>({});
  const [demandCoeffs, setDemandCoeffs] = useState<any[]>([]);
  const [demandLogs, setDemandLogs] = useState<any[]>([]);
  const [demandResult, setDemandResult] = useState<any | null>(null);
  const [progressionStatus, setProgressionStatus] = useState<any | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);

  const store = game?.stores?.find((s) => s.id === selectedStoreId) ?? game?.stores?.[0] ?? null;

  const notify = (kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice(null), 3500);
  };

  const flashScene = (kind: SceneFlash["kind"], text: string) => {
    const id = Date.now();
    setSceneFlash({ kind, text, id });
    window.setTimeout(() => setSceneFlash((cur) => (cur?.id === id ? null : cur)), 3000);
  };

  async function loadAll(nextPage = opPage, nextType = opType, nextQuery = opQuery, storeIdOverride?: string | null) {
    const g = (await api.getGame()).game;
    setGame(g);
    const storeId = (storeIdOverride && g.stores.some(s => s.id === storeIdOverride))
      ? storeIdOverride
      : (storeIdOverride === null)
        ? g.stores[0]?.id
        : (selectedStoreId && g.stores.some(s => s.id === selectedStoreId))
          ? selectedStoreId
          : g.stores[0]?.id;
    if (!storeId) return;
    setSelectedStoreId(storeId);
    const [invRes, fin, opsRes, visitsRes, autoRulesRes, autoLogsRes, demandRes, progressionRes, recentOpsRes] = await Promise.all([
      api.getInventory(storeId, g.id),
      api.getFinance(g.id, storeId),
      api.getOperations({ gameId: g.id, storeId, page: nextPage, limit: 12, type: nextType || undefined, q: nextQuery || undefined }),
      api.getVisits(storeId, g.id),
      api.getAutomationRules(storeId, g.id).catch(() => ({ rules: [] as AutomationRule[] })),
      api.getAutomationLogs(storeId, g.id, 10).catch(() => ({ logs: [] as AutomationLog[] })),
      api.getDemandCoefficients(storeId, g.id).catch(() => ({ coefficients: [], logs: [] as any[] })),
      api.getProgression(g.id).catch(() => ({ status: null })),
      api.getOperations({ gameId: g.id, storeId, page: 1, limit: 8 }).catch(() => ({ items: [] as Operation[] })),
    ]);
    setInventory(invRes.inventory);
    setFinance(fin);
    setOperations(opsRes.items);
    setOpTotal(opsRes.total);
    setOpPage(opsRes.page);
    setOpPages(Math.max(1, opsRes.pages));
    setRecentOps(recentOpsRes.items);
    setVisits(visitsRes.visits);
    const waiting = visitsRes.visits.find(v => v.status === "WAITING") || null;
    setVisit(waiting);
    setAutomationRules(autoRulesRes.rules);
    setAutomationLogs(autoLogsRes.logs);
    setDemandCoeffs(((demandRes as any).coefficients) ?? []);
    setDemandLogs(((demandRes as any).logs) ?? []);
    setProgressionStatus((progressionRes as any)?.status ?? null);
    setAutoDraft((prev) => {
      const next = { ...prev };
      for (const rule of autoRulesRes.rules) {
        next[rule.productId] = { enabled: rule.isEnabled, minimumStock: rule.minimumStock, orderQuantity: rule.orderQuantity };
      }
      for (const inv of invRes.inventory) {
        if (!next[inv.productId]) next[inv.productId] = { enabled: false, minimumStock: 2, orderQuantity: 5 };
      }
      return next;
    });
  }

  useEffect(() => {
    (async () => {
      try { setLoading(true); await loadAll(1, "", ""); }
      catch (e: any) { notify("err", e.message || "Не удалось загрузить игру"); }
      finally { setLoading(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    setVisit(res.visit);
    await loadAll();
    notify("ok", `Покупатель подошёл: ${res.visit.customer.name} хочет ${res.visit.product.name} x${res.visit.requestedQty}`);
  });

  const handleServe = () => act(async () => {
    if (!store || !visit || !game) return;
    const body = { gameId: game.id, storeId: store.id, productId: visit.productId, quantity: visit.requestedQty, allowPartial: true, customerVisitId: visit.id };
    const res = await runIdempotent("sale", body, (key) => api.sell(body, key));
    await loadAll();
    if (res.sale && res.unmetDemand) {
      flashScene("info", `Частично: продано ${res.unmetDemand.servedQty} шт., не хватило ${res.unmetDemand.unmetQty}`);
      notify("ok", `Частично обслужено: продано ${res.unmetDemand.servedQty}, не хватило ${res.unmetDemand.unmetQty} (упущенный спрос зафиксирован)`);
    } else if (res.sale) {
      const total = res.sale.totalAmount ? `+${formatMoney(res.sale.totalAmount)}` : `×${res.sale.items[0].quantity}`;
      flashScene("sale", `Продажа: ${visit.product.name} ${total}`);
      notify("ok", `Продажа проведена: ${visit.product.name} x${res.sale.items[0].quantity}`);
    } else {
      flashScene("unmet", `Нет в наличии: ${visit.product.name} — упущенный спрос`);
      notify("err", `Покупатель ушёл: ${visit.product.name} нет в наличии (упущенный спрос зафиксирован)`);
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
  });

  const handlePriceSave = (productId: string) => act(async () => {
    const raw = priceEdit[productId];
    if (!raw) return;
    await api.updateProductPrice(productId, toKopecks(raw));
    await loadAll();
    notify("ok", "Цена обновлена");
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
    const res = await api.resetDemand({ gameId: game.id, storeId: store.id });
    setDemandResult(null);
    await loadAll();
    notify("ok", `Коэффициенты спроса сброшены к 1.0 (изменено: ${res.resetCount})`);
  });

  const handleSaveAutomation = (productId: string) => act(async () => {
    if (!store || !game) return;
    const draft = autoDraft[productId] ?? { enabled: false, minimumStock: 2, orderQuantity: 5 };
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

  const handleWithdraw = () => act(async () => {
    if (!store || !game) return;
    const amount = toKopecks(withdrawAmount);
    const body = { gameId: game.id, storeId: store.id, amount, description: "Личное изъятие владельца" };
    await runIdempotent("withdraw", body, (key) => api.withdraw(body, key));
    await loadAll();
    notify("ok", "Личное изъятие выполнено");
  });

  const applyHistoryFilter = () => act(async () => { await loadAll(1, opType, opQuery); });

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
    await loadAll(1, "", "", storeId);
  });

  if (loading) return <div className="p-8 text-slate-600">Загрузка игры...</div>;
  if (!game || !store) return <div className="p-8 text-rose-700">Игра не найдена. Проверьте backend/API.</div>;

  const totalStock = inventory.reduce((a, i) => a + i.quantity, 0);
  const netProfit = finance?.metrics.netProfit ?? "0";
  const conditions = progressionStatus?.conditions ?? [];
  const metCount = conditions.filter((c: any) => c.met).length;
  const progressPct = conditions.length > 0 ? Math.round((metCount / conditions.length) * 100) : 100;
  const stageLabel = progressionStatus?.currentStageLabel ?? (game.currentStage === "STORE" ? "Магазин" : game.currentStage === "CHAIN" ? "Торговая сеть" : "Ларёк");
  const stageReady = !!progressionStatus?.canUpgrade || !!progressionStatus?.canOpenBranch;

  return (
    <div className="game-shell">
      <div className="game-container">
        <header className="hud">
          <div className="hud-top">
            <div className="brand-block">
              <div className="brand-mark" aria-hidden="true">🏪</div>
              <div>
                <div className="brand-title">Retail Simulator</div>
                <div className="brand-sub">От ларька до торговой сети</div>
              </div>
            </div>

            <div className="hud-stats">
              <div className="hud-stat hud-stat--day">
                <div className="hud-stat__label">День</div>
                <div className="hud-stat__value">{game.currentDay}</div>
              </div>
              <div className="hud-stat hud-stat--balance">
                <div className="hud-stat__label">Баланс <button type="button" className="info-dot info-dot--dark" aria-label="Подсказка: баланс" onClick={() => setActiveTip('balance')}>i</button></div>
                <div className="hud-stat__value">{formatMoney(game.balance)}</div>
              </div>
              <div className="hud-stat">
                <div className="hud-stat__label">Выручка <button type="button" className="info-dot info-dot--dark" aria-label="Подсказка: выручка" onClick={() => setActiveTip('revenue')}>i</button></div>
                <div className="hud-stat__value">{formatMoney(finance?.metrics.revenue ?? "0")}</div>
              </div>
              <div className="hud-stat">
                <div className="hud-stat__label">Чистая прибыль <button type="button" className="info-dot info-dot--dark" aria-label="Подсказка: прибыль" onClick={() => setActiveTip('profit')}>i</button></div>
                <div className={`hud-stat__value ${BigInt(netProfit) < 0n ? "is-bad" : ""}`}>{formatMoney(netProfit)}</div>
              </div>
              <div className="hud-stat hud-stat--compact">
                <div className="hud-stat__label">На полках</div>
                <div className="hud-stat__value">{totalStock} шт.</div>
              </div>
            </div>

            <div className="hud-actions">
              <label className="store-picker">
                <span className="sr-only">Торговая точка</span>
                <select
                  value={store.id}
                  onChange={(e) => void handleSelectStore(e.target.value)}
                  disabled={busy}
                  aria-label="Торговая точка"
                  className="store-picker__select"
                >
                  {(game.stores ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.type === "BRANCH" ? "🏬" : "🏪"} {st.name} ({st.type === "BRANCH" ? "филиал" : st.type === "SHOP" ? "магазин" : "ларёк"})
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => setHelpOpen(true)} disabled={busy} className="hud-btn hud-btn--ghost" title="Как играть">
                Как играть
              </button>
              <button type="button" onClick={handleAdvanceDay} disabled={busy} className="hud-btn hud-btn--gold">
                Следующий день
              </button>
              <button type="button" onClick={refresh} disabled={busy} className="hud-btn hud-btn--ghost">
                Обновить
              </button>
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
                  setOpTotal(0);
                  setOpPage(1);
                  setOpPages(1);
                  setOpType("");
                  setOpQuery("");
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
                  setDockTab("assortment");
                  setTab("shop");
                  await loadAll(1, "", "", null);
                  notify("ok", "Новая игра создана");
                })}
                disabled={busy}
                className="hud-btn hud-btn--danger"
              >
                Новая игра
              </button>
            </div>
          </div>

          <div className="hud-nav">
            <div className="nav-tabs" role="tablist" aria-label="Разделы игры">
              {(["shop", "finance", "history"] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => { setTab(t); if (t !== "shop") refresh(); }}
                  className={`nav-tab ${tab === t ? "is-active" : ""}`}
                >
                  {t === "shop" ? "🏪 Магазин" : t === "finance" ? "📊 Финансы" : "🧾 История"}
                </button>
              ))}
            </div>

            <div className="hud-nav__right">
              <button
                type="button"
                onClick={() => { setTab("shop"); setDockTab("growth"); }}
                className={`stage-pill ${stageReady ? "stage-pill--ready" : ""}`}
                title="Открыть развитие и условия перехода"
              >
                <span className="stage-pill__icon" aria-hidden="true">
                  {game.currentStage === "CHAIN" ? "🏙️" : game.currentStage === "STORE" ? "🏬" : "🏪"}
                </span>
                <span>
                  <span className="stage-pill__label">Этап: {stageLabel}</span>
                  <span className="stage-pill__sub">
                    {stageReady
                      ? "Доступно развитие!"
                      : conditions.length > 0
                        ? `Условия: ${metCount}/${conditions.length}`
                        : `${game.stores.length}/${progressionStatus?.maxStores ?? 3} точек`}
                  </span>
                </span>
                {conditions.length > 0 && (
                  <span className="stage-progress" aria-hidden="true">
                    <span style={{ width: `${progressPct}%` }} />
                  </span>
                )}
              </button>
              <span className="points-chip points-chip--dark">
                {(game.stores?.length ?? 0)}/{progressionStatus?.maxStores ?? 3} точек
              </span>
            </div>
          </div>
        </header>

        {notice && (
          <div className={`notice-toast notice-toast--${notice.kind === "ok" ? "ok" : "err"}`} role="status">
            {notice.text}
          </div>
        )}

        {tab === "shop" && (
          <main className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
            <div className="min-w-0 space-y-5">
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
              />
              <EventFeed visits={visits} operations={recentOps} automationLogs={automationLogs} />
            </div>

            <aside className="min-w-0">
              <section className="panel-card dock">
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
                    />
                  )}
                  {dockTab === "money" && (
                    <MoneyPanel
                      busy={busy}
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
                      onSave={handleSaveAutomation}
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
              <p className="panel-desc">Показатели выбранной точки за период. Общий баланс компании — во всех точках сети.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  ["Текущий баланс", finance.metrics.currentBalance],
                  ["Начальный баланс", finance.metrics.initialBalance],
                  ["Выручка", finance.metrics.revenue],
                  ["Себестоимость продаж (COGS)", finance.metrics.cogs],
                  ["Валовая прибыль", finance.metrics.grossProfit],
                  ["Операционные расходы", finance.metrics.operatingExpenses],
                  ["Чистая прибыль", finance.metrics.netProfit],
                  ["Закупки (денежный отток)", finance.metrics.purchasesTotal],
                  ["Личные изъятия", finance.metrics.withdrawalsTotal],
                ].map(([label, value]) => (
                  <div key={label} className="panel-block">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8a765c]">{label}</div>
                    <div className="mt-1 text-lg font-extrabold">{formatMoney(value as string)}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel-card">
              <h2 className="text-xl font-extrabold">Сверка (ledger)</h2>
              <p className="mt-1 text-sm text-[#7b6a54]">Сверка общего баланса компании по всем операциям сети. {finance.reconciliation.formula}</p>
              <div className="mt-4 space-y-2 text-sm">
                {[
                  ["Начальный баланс", finance.reconciliation.openingBalance, "+"],
                  ["Продажи", finance.reconciliation.ledgerRevenue, "+"],
                  ["Закупки", finance.reconciliation.ledgerPurchases, "-"],
                  ["Операционные расходы", finance.reconciliation.ledgerExpenses, "-"],
                  ["Личные изъятия", finance.reconciliation.ledgerWithdrawals, "-"],
                ].map(([label, value, sign]) => (
                  <div key={label} className="flex items-center justify-between rounded-xl bg-white/60 px-3 py-2 ring-1 ring-[rgba(120,85,35,.12)]">
                    <span>{sign} {label}</span>
                    <span className="font-semibold">{formatMoney(value as string)}</span>
                  </div>
                ))}
                <div className="border-t border-[rgba(120,85,35,.15)] pt-2" />
                <div className="flex items-center justify-between px-3 py-2 font-bold">
                  <span>Ожидаемый баланс</span><span>{formatMoney(finance.reconciliation.expectedBalance)}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2 font-bold">
                  <span>Фактический баланс</span><span>{formatMoney(finance.reconciliation.actualBalance)}</span>
                </div>
                <div className={`rounded-xl px-3 py-3 font-bold ${finance.reconciliation.matches ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                  {finance.reconciliation.matches ? "Сверка сошлась" : "Расхождение! Проверьте операции"}
                </div>
              </div>
            </section>
          </main>
        )}

        {tab === "history" && (
          <main className="mt-5">
            <section className="panel-card">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h2 className="text-xl font-extrabold">История операций</h2>
                  <p className="panel-desc">Всего: {opTotal}. Показаны последние записи с фильтрами.</p>
                </div>
                <div className="history-filters flex flex-wrap gap-2">
                  <input className="game-input history-search" placeholder="Поиск по описанию" value={opQuery} onChange={e => setOpQuery(e.target.value)} aria-label="Поиск по описанию" />
                  <select className="game-input history-type" value={opType} onChange={e => setOpType(e.target.value)} aria-label="Тип операции">
                    <option value="">Все типы</option>
                    {Object.entries(opTypeLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <button type="button" onClick={applyHistoryFilter} className="btn-panel btn-panel--dark">Применить</button>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-[rgba(120,85,35,.18)] text-left text-[#8a765c]">
                      <th className="py-2 pr-3">День</th>
                      <th className="py-2 pr-3">Время</th>
                      <th className="py-2 pr-3">Тип</th>
                      <th className="py-2 pr-3">Описание</th>
                      <th className="py-2 pr-3">Сумма</th>
                      <th className="py-2 pr-3">Баланс после</th>
                      <th className="py-2 pr-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {operations.map(op => (
                      <tr key={op.id} className="border-b border-[rgba(120,85,35,.1)]">
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{op.gameDay ?? "—"}</td>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{formatDate(op.createdAt)}</td>
                        <td className="py-2 pr-3"><span className="rounded-full bg-[#f1e6d2] px-2 py-1 text-xs font-semibold text-[#4c3a22]">{opTypeLabels[op.type] || op.type}</span></td>
                        <td className="py-2 pr-3">{op.description}</td>
                        <td className="py-2 pr-3 font-semibold">{formatMoney(op.amount)}</td>
                        <td className="py-2 pr-3">{formatMoney(op.balanceAfter)}</td>
                        <td className="py-2 pr-3"><button type="button" onClick={() => setSelectedOp(op)} className="font-semibold text-brand-700 underline">Детали</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button type="button" disabled={opPage <= 1 || busy} onClick={() => act(async () => { await loadAll(opPage - 1, opType, opQuery); })} className="btn-mini btn-mini--dark disabled:opacity-50">Назад</button>
                <span className="text-sm text-[#7b6a54]">Страница {opPage} из {opPages}</span>
                <button type="button" disabled={opPage >= opPages || busy} onClick={() => act(async () => { await loadAll(opPage + 1, opType, opQuery); })} className="btn-mini btn-mini--dark disabled:opacity-50">Вперёд</button>
              </div>

              {selectedOp && (
                <div className="mt-4 rounded-2xl border border-[rgba(120,85,35,.16)] bg-white/60 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold">Детали операции</h3>
                    <button type="button" onClick={() => setSelectedOp(null)} className="text-sm text-[#7b6a54] underline">Закрыть</button>
                  </div>
                  <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <div><span className="text-slate-500">ID:</span> {selectedOp.id}</div>
                    <div><span className="text-slate-500">День:</span> {selectedOp.gameDay ?? "—"}</div>
                    <div><span className="text-slate-500">Тип:</span> {opTypeLabels[selectedOp.type] || selectedOp.type}</div>
                    <div><span className="text-slate-500">Сумма:</span> {formatMoney(selectedOp.amount)}</div>
                    <div><span className="text-slate-500">Баланс до/после:</span> {formatMoney(selectedOp.balanceBefore)} → {formatMoney(selectedOp.balanceAfter)}</div>
                    <div className="sm:col-span-2"><span className="text-slate-500">Описание:</span> {selectedOp.description}</div>
                    {selectedOp.metadata && <pre className="sm:col-span-2 overflow-auto rounded-lg bg-white p-2 text-xs ring-1 ring-slate-200">{JSON.stringify(selectedOp.metadata, null, 2)}</pre>}
                  </div>
                </div>
              )}
            </section>
          </main>
        )}
      </div>

      {helpOpen && (
        <div className="help-overlay" role="dialog" aria-modal="true" aria-label="Как играть" onClick={() => setHelpOpen(false)}>
          <div className="help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="help-modal__head">
              <div>
                <div className="help-modal__title">Как играть</div>
                <div className="help-modal__sub">Коротко о главных правилах</div>
              </div>
              <button type="button" className="btn-mini btn-mini--dark" onClick={() => setHelpOpen(false)}>Закрыть</button>
            </div>
            <div className="help-list">
              <div className="help-item"><div className="help-item__n">1</div><div><div className="help-item__t">Начало игры</div><div className="help-item__p">Вы начинаете с ларька: есть стартовый баланс и начальный ассортимент. Цель — развивать торговлю и расширять бизнес.</div></div></div>
              <div className="help-item"><div className="help-item__n">2</div><div><div className="help-item__t">Закупки и продажи</div><div className="help-item__p">Закупка увеличивает остатки и уменьшает деньги. Продажа приносит выручку и уменьшает остатки.</div></div></div>
              <div className="help-item"><div className="help-item__n">3</div><div><div className="help-item__t">Покупатели</div><div className="help-item__p">Обслуживайте покупателей, следите за спросом и наличием товаров. Если товара не хватает, часть спроса может быть потеряна.</div></div></div>
              <div className="help-item"><div className="help-item__n">4</div><div><div className="help-item__t">Развитие</div><div className="help-item__p">Переход на следующий этап открывается, когда выполнены условия по игровым дням и продажам. Они показаны в разделе развития.</div></div></div>
              <div className="help-item"><div className="help-item__n">5</div><div><div className="help-item__t">Автозаказ</div><div className="help-item__p">Правило автоматически заказывает товар при снижении остатка до порога, если компании хватает денег.</div></div></div>
              <div className="help-item"><div className="help-item__n">6</div><div><div className="help-item__t">Адаптация спроса</div><div className="help-item__p">Анализирует продажи за завершённые игровые дни и корректирует коэффициенты будущего спроса. Прошлые операции не меняются.</div></div></div>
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
              balance: 'Сколько денег сейчас находится в распоряжении компании.',
              revenue: 'Сколько получено от продаж.',
              profit: 'Разница между выручкой, себестоимостью проданных товаров и операционными расходами.',
              purchase: 'Стоимость заказа уменьшает баланс, а остаток товара увеличивается.',
              auto: 'Минимальный остаток — порог, при котором сработает правило. Количество заказа — сколько товара система попробует закупить, если хватает денег.',
              adapt: 'Анализ использует завершённые игровые дни и влияет только на будущий спрос. Прошлые операции не меняются.',
              progress: 'Здесь видно, какие условия уже выполнены и чего не хватает для перехода на следующий этап.',
            } as Record<string,string>)[activeTip]}</div>
            <button type="button" className="btn-mini btn-mini--dark mt-3" onClick={() => setActiveTip(null)}>Понятно</button>
          </div>
        </div>
      )}
    </div>
  );
}
