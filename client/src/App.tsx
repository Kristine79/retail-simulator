import { useEffect, useMemo, useState } from "react";
import { api } from "./services/api";
import type { AutomationLog, AutomationRule, CustomerVisit, FinanceSummary, Game, InventoryItem, Operation, SimulationResult } from "./types/game";
import { expenseLabels, formatDate, formatMoney, opTypeLabels, toKopecks } from "./utils/format";

type Tab = "shop" | "finance" | "history";

const expenseOptions = [
  { value: "RENT", label: "Аренда" },
  { value: "UTILITIES", label: "Коммунальные" },
  { value: "SALARY", label: "Зарплата" },
  { value: "TAXES", label: "Налоги" },
  { value: "MARKETING", label: "Маркетинг" },
  { value: "OTHER", label: "Другое" },
];

function StatCard({ label, value, tone = "slate" }: { label: string; value: string; tone?: "slate" | "green" | "amber" | "rose" }) {
  const tones = {
    slate: "bg-white border-slate-200",
    green: "bg-emerald-50 border-emerald-200",
    amber: "bg-amber-50 border-amber-200",
    rose: "bg-rose-50 border-rose-200",
  } as const;
  return (
    <div className={`rounded-2xl border p-4 shadow-panel ${tones[tone]}`}>
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-2 text-2xl font-extrabold text-ink">{value}</div>
    </div>
  );
}

export function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [visit, setVisit] = useState<CustomerVisit | null>(null);
  const [visits, setVisits] = useState<CustomerVisit[]>([]);
  const [finance, setFinance] = useState<FinanceSummary | null>(null);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [opTotal, setOpTotal] = useState(0);
  const [opPage, setOpPage] = useState(1);
  const [opType, setOpType] = useState("");
  const [opQuery, setOpQuery] = useState("");
  const [tab, setTab] = useState<Tab>("shop");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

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
    const [invRes, fin, opsRes, visitsRes, autoRulesRes, autoLogsRes, demandRes, progressionRes] = await Promise.all([
      api.getInventory(storeId),
      api.getFinance(g.id, storeId),
      api.getOperations({ gameId: g.id, storeId, page: nextPage, limit: 12, type: nextType || undefined, q: nextQuery || undefined }),
      api.getVisits(storeId),
      api.getAutomationRules(storeId).catch(() => ({ rules: [] as AutomationRule[] })),
      api.getAutomationLogs(storeId, 10).catch(() => ({ logs: [] as AutomationLog[] })),
      api.getDemandCoefficients(storeId).catch(() => ({ coefficients: [], logs: [] as any[] })),
      api.getProgression(g.id).catch(() => ({ status: null })),
    ]);
    setInventory(invRes.inventory);
    setFinance(fin);
    setOperations(opsRes.items);
    setOpTotal(opsRes.total);
    setOpPage(opsRes.page);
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
    notify("ok", res.result.idempotent
      ? `Симуляция уже была выполнена (день ${res.result.endDay})`
      : `Симуляция завершена: ${res.result.daysSimulated} дн., выручка ${formatMoney(res.result.totalRevenue)}`);
  });

  const handleNextCustomer = () => act(async () => {
    if (!store) return;
    const res = await api.nextCustomer(store.id);
    setVisit(res.visit);
    await loadAll();
    notify("ok", `Покупатель подошёл: ${res.visit.customer.name} хочет ${res.visit.product.name} x${res.visit.requestedQty}`);
  });

  const handleServe = () => act(async () => {
    if (!store || !visit) return;
    const res = await api.sell({ storeId: store.id, productId: visit.productId, quantity: visit.requestedQty, allowPartial: true, customerVisitId: visit.id });
    await loadAll();
    if (res.sale && res.unmetDemand) notify("ok", `Частично обслужено: продано ${res.unmetDemand.servedQty}, не хватило ${res.unmetDemand.unmetQty} (упущенный спрос зафиксирован)`);
    else if (res.sale) notify("ok", `Продажа проведена: ${visit.product.name} x${res.sale.items[0].quantity}`);
    else notify("err", `Покупатель ушёл: ${visit.product.name} нет в наличии (упущенный спрос зафиксирован)`);
  });

  const handlePurchase = (productId: string) => act(async () => {
    if (!store) return;
    const qty = Math.max(1, Number(buyQty[productId] || 1));
    const res = await api.purchase({ storeId: store.id, items: [{ productId, quantity: qty }] });
    await loadAll();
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
    if (!store) return;
    const amount = toKopecks(expenseAmount);
    await api.addExpense({ storeId: store.id, category: expenseCategory, amount, description: expenseDesc || undefined });
    setExpenseDesc("");
    await loadAll();
    notify("ok", "Операционный расход записан");
  });

  const handleUpgradeStage = () => act(async () => {
    if (!game) return;
    const res = await api.upgradeStage(game.id);
    await loadAll();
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
    if (!store) return;
    const draft = autoDraft[productId] ?? { enabled: false, minimumStock: 2, orderQuantity: 5 };
    await api.upsertAutomationRule({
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
    if (!store) return;
    const amount = toKopecks(withdrawAmount);
    await api.withdraw({ storeId: store.id, amount, description: "Личное изъятие владельца" });
    await loadAll();
    notify("ok", "Личное изъятие выполнено");
  });

  const currentInvForVisit = useMemo(() => inventory.find(i => i.productId === visit?.productId), [inventory, visit]);
  const availableForVisit = currentInvForVisit?.quantity ?? 0;

  const applyHistoryFilter = () => act(async () => { await loadAll(1, opType, opQuery); });

  const handleSelectStore = (storeId: string) => act(async () => {
    if (!storeId || storeId === selectedStoreId) return;
    setSelectedStoreId(storeId);
    setInventory([]);
    setVisit(null);
    setVisits([]);
    setOperations([]);
    setOpTotal(0);
    setOpPage(1);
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
    await loadAll(1, "", "", storeId);
  });

  if (loading) return <div className="p-8 text-slate-600">Загрузка игры...</div>;
  if (!game || !store) return <div className="p-8 text-rose-700">Игра не найдена. Проверьте backend/API.</div>;

  return (
    <div className="min-h-screen px-4 py-6 text-ink">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="rounded-3xl bg-white/85 p-5 shadow-panel backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-700">Retail Simulator • Этап: {progressionStatus?.currentStageLabel ?? (game.currentStage === "STORE" ? "Магазин" : game.currentStage === "CHAIN" ? "Торговая сеть" : "Ларёк")}</p>
              <h1 className="mt-1 text-3xl font-extrabold">{store.name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Торговая точка</label>
                <select
                  value={store.id}
                  onChange={(e) => void handleSelectStore(e.target.value)}
                  disabled={busy}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                >
                  {(game.stores ?? []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.type})
                    </option>
                  ))}
                </select>
                <span className="text-xs text-slate-500">{(game.stores?.length ?? 0)}/{progressionStatus?.maxStores ?? 3} точек</span>
              </div>
              <p className="mt-1 text-sm text-slate-600">Управляй магазином: обслуживай покупателей, закупай товары, следи за деньгами.</p>
              <div className="mt-2 inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">
                День {game.currentDay}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(["shop","finance","history"] as Tab[]).map(t => (
                <button key={t} onClick={() => { setTab(t); if (t!=="shop") refresh(); }} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab===t?"bg-brand-600 text-white":"bg-slate-100 text-slate-700"}`}>
                  {t==="shop"?"Магазин":t==="finance"?"Финансы":"История"}
                </button>
              ))}
              <button onClick={handleAdvanceDay} disabled={busy} className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600 disabled:opacity-50">Следующий день</button>
              <button onClick={refresh} disabled={busy} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50">Обновить</button>
              <button onClick={() => act(async () => {
                if (!game) return;
                if (!confirm("Начать новую игру? Текущий прогресс будет сброшен.")) return;
                await api.resetGame(game.id);
                setSelectedStoreId(null);
                setInventory([]);
                setVisit(null);
                setVisits([]);
                setOperations([]);
                setOpTotal(0);
                setOpPage(1);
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
                await loadAll(1, "", "", null);
                notify("ok", "Новая игра создана");
              })} disabled={busy} className="rounded-xl bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-50">Новая игра</button>
            </div>
          </div>
          {notice && <div className={`mt-4 rounded-xl px-4 py-3 text-sm ${notice.kind==="ok"?"bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200":"bg-rose-50 text-rose-800 ring-1 ring-rose-200"}`}>{notice.text}</div>}
        </header>

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Баланс" value={formatMoney(game.balance)} tone="green" />
          <StatCard label="Выручка" value={formatMoney(finance?.metrics.revenue ?? "0")} />
          <StatCard label="Валовая прибыль" value={formatMoney(finance?.metrics.grossProfit ?? "0")} tone="amber" />
          <StatCard label="Чистая прибыль" value={formatMoney(finance?.metrics.netProfit ?? "0")} tone={BigInt(finance?.metrics.netProfit ?? "0") < 0n ? "rose" : "green"} />
          <StatCard label="Товаров на полке" value={String(inventory.reduce((a,i)=>a+i.quantity,0))} />
        </section>

        {tab === "shop" && (
          <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
            <section className="rounded-3xl bg-white p-5 shadow-panel">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold">Игровая сцена</h2>
                  <p className="text-sm text-slate-500">Ларёк, полки и очередь покупателей</p>
                </div>
                <button onClick={handleNextCustomer} disabled={busy} className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-white hover:bg-amber-600 disabled:opacity-50">Следующий покупатель</button>
              </div>

              <div className="mt-4 rounded-2xl border border-amber-200 bg-gradient-to-b from-amber-50 to-orange-50 p-4">
                <div className="rounded-2xl bg-white/80 p-4 ring-1 ring-amber-100">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-bold text-amber-900">🏪 {store.name}</div>
                    <div className="text-xs text-slate-500">Касса: {formatMoney(game.balance)}</div>
                  </div>

                  <div className="mt-4 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
                    <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Покупатель</div>
                      {visit ? (
                        <div className="mt-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-3xl shadow-sm ring-1 ring-slate-200">{visit.customer.avatar || "🙂"}</div>
                            <div>
                              <div className="font-bold">{visit.customer.name}</div>
                              <div className="text-sm text-slate-600">Хочет: <span className="font-semibold text-ink">{visit.product.name}</span> × {visit.requestedQty}</div>
                            </div>
                          </div>
                          <div className="mt-3 rounded-xl bg-white p-3 text-sm ring-1 ring-slate-200">
                            <div>На полке: <span className={`font-bold ${availableForVisit <= 0 ? "text-rose-600" : availableForVisit < visit.requestedQty ? "text-amber-600" : "text-emerald-700"}`}>{availableForVisit} шт.</span></div>
                            <div className="text-slate-500">Цена: {formatMoney(visit.product.sellingPrice)} / шт.</div>
                            {availableForVisit < visit.requestedQty && availableForVisit > 0 && <div className="mt-1 text-amber-700">Можно обслужить частично: {availableForVisit} из {visit.requestedQty}.</div>}
                            {availableForVisit <= 0 && <div className="mt-1 text-rose-700">Товара нет — покупатель уйдёт, спрос будет зафиксирован.</div>}
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button onClick={handleServe} disabled={busy} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">Обслужить</button>
                            <button onClick={handleNextCustomer} disabled={busy} className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">Пропустить / следующий</button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 rounded-xl bg-white p-4 text-sm text-slate-600 ring-1 ring-slate-200">
                          У прилавка пока никого. Нажмите «Следующий покупатель».
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Полка товаров</div>
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {inventory.map(item => (
                          <div key={item.id} className={`rounded-xl border p-3 text-sm ${item.quantity <= 0 ? "border-rose-200 bg-rose-50" : item.quantity <= 3 ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white"}`}>
                            <div className="font-semibold leading-tight">{item.product.name}</div>
                            <div className="mt-1 text-xs text-slate-500">{formatMoney(item.product.sellingPrice)}</div>
                            <div className={`mt-2 text-lg font-extrabold ${item.quantity<=0?"text-rose-600":item.quantity<=3?"text-amber-700":"text-emerald-700"}`}>{item.quantity} шт.</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-5">
                <h3 className="text-lg font-bold">Ассортимент и управление</h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-slate-500">
                        <th className="py-2 pr-3">Товар</th>
                        <th className="py-2 pr-3">Остаток</th>
                        <th className="py-2 pr-3">Закупка</th>
                        <th className="py-2 pr-3">Цена продажи</th>
                        <th className="py-2 pr-3">Закупить</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inventory.map(item => (
                        <tr key={item.id} className="border-b border-slate-100 align-middle">
                          <td className="py-3 pr-3">
                            <div className="font-semibold">{item.product.name}</div>
                            <div className="text-xs text-slate-500">{item.product.category}</div>
                          </td>
                          <td className={`py-3 pr-3 font-bold ${item.quantity<=0?"text-rose-600":item.quantity<=3?"text-amber-700":"text-slate-800"}`}>{item.quantity}</td>
                          <td className="py-3 pr-3">{formatMoney(item.product.purchasePrice)}</td>
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2">
                              <input className="w-24 rounded-lg border border-slate-200 px-2 py-1" value={priceEdit[item.productId] ?? (Number(item.product.sellingPrice)/100).toFixed(2)} onChange={e=>setPriceEdit(p=>({...p,[item.productId]:e.target.value}))} />
                              <button onClick={()=>handlePriceSave(item.productId)} disabled={busy} className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold hover:bg-slate-200">OK</button>
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2">
                              <input type="number" min={1} className="w-20 rounded-lg border border-slate-200 px-2 py-1" value={buyQty[item.productId] ?? 5} onChange={e=>setBuyQty(p=>({...p,[item.productId]:Number(e.target.value)}))} />
                              <button onClick={()=>handlePurchase(item.productId)} disabled={busy} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50">Закупить</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            <div className="space-y-5">
              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Операционные расходы</h2>
                <p className="text-sm text-slate-500">Расходы уменьшают баланс и учитываются в прибыли отдельно.</p>
                <div className="mt-3 grid gap-3">
                  <select className="rounded-xl border border-slate-200 px-3 py-2" value={expenseCategory} onChange={e=>setExpenseCategory(e.target.value)}>
                    {expenseOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <input className="rounded-xl border border-slate-200 px-3 py-2" value={expenseAmount} onChange={e=>setExpenseAmount(e.target.value)} placeholder="Сумма, ₽" />
                  <input className="rounded-xl border border-slate-200 px-3 py-2" value={expenseDesc} onChange={e=>setExpenseDesc(e.target.value)} placeholder="Комментарий (необязательно)" />
                  <button onClick={handleExpense} disabled={busy} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">Добавить расход</button>
                </div>
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Личное изъятие</h2>
                <p className="text-sm text-slate-500">Деньги уходят владельцу. Баланс уменьшается, прибыль не меняется.</p>
                <div className="mt-3 flex gap-2">
                  <input className="flex-1 rounded-xl border border-slate-200 px-3 py-2" value={withdrawAmount} onChange={e=>setWithdrawAmount(e.target.value)} placeholder="Сумма, ₽" />
                  <button onClick={handleWithdraw} disabled={busy} className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-bold text-white hover:bg-slate-900 disabled:opacity-50">Забрать</button>
                </div>
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Симуляция дней</h2>
                <p className="text-sm text-slate-500">Прогоняет несколько игровых дней: покупатели приходят, продажи фиксируются, день переключается автоматически.</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className="text-sm">
                    <div className="mb-1 text-slate-500">Дней</div>
                    <input type="number" min={1} max={30} className="w-full rounded-xl border border-slate-200 px-3 py-2" value={simDays} onChange={e=>setSimDays(Number(e.target.value))} />
                  </label>
                  <label className="text-sm">
                    <div className="mb-1 text-slate-500">Покупателей в день</div>
                    <input type="number" min={1} max={50} className="w-full rounded-xl border border-slate-200 px-3 py-2" value={simCustomersPerDay} onChange={e=>setSimCustomersPerDay(Number(e.target.value))} />
                  </label>
                  <label className="text-sm">
                    <div className="mb-1 text-slate-500">Seed (необязательно)</div>
                    <input className="w-full rounded-xl border border-slate-200 px-3 py-2" value={simSeed} onChange={e=>setSimSeed(e.target.value)} placeholder="demo-1" />
                  </label>
                </div>
                <button onClick={handleSimulate} disabled={busy} className="mt-3 rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">Запустить симуляцию</button>
                {simResult && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
                    <div className="font-semibold">Итог симуляции {simResult.idempotent ? "(повтор по ключу)" : ""}</div>
                    <div className="mt-2 grid gap-1 text-slate-700 sm:grid-cols-2">
                      <div>Дни: {simResult.startDay} → {simResult.endDay} ({simResult.daysSimulated})</div>
                      <div>Визитов: {simResult.totalVisits}</div>
                      <div>Продаж (полных): {simResult.servedVisits}</div>
                      <div>Частичных: {simResult.partiallyServedVisits}</div>
                      <div>Не обслужено: {simResult.unmetVisits}</div>
                      <div>UNMET спрос (шт): {simResult.totalUnmetDemandQty}</div>
                      <div>Выручка: {formatMoney(simResult.totalRevenue)}</div>
                      <div>Баланс после: {formatMoney(simResult.finalBalance)}</div>
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Автозаказ</h2>
                <p className="text-sm text-slate-500">Настройте автозакупку по товарам: при низком остатке магазин попробует пополнить запас через обычную закупку.</p>
                <div className="mt-3 space-y-3">
                  {inventory.map((item) => {
                    const draft = autoDraft[item.productId] ?? { enabled: false, minimumStock: 2, orderQuantity: 5 };
                    const rule = automationRules.find((r) => r.productId === item.productId);
                    return (
                      <div key={item.id} className="rounded-xl border border-slate-200 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-sm">{item.product.name}</div>
                            <div className="text-xs text-slate-500">Остаток: {item.quantity} шт. {rule ? (rule.isEnabled ? '• правило включено' : '• правило выключено') : '• правило не задано'}</div>
                          </div>
                          <label className="flex items-center gap-2 text-xs text-slate-600">
                            <input type="checkbox" checked={draft.enabled} onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, enabled: e.target.checked } }))} />
                            Вкл.
                          </label>
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          <label className="text-xs text-slate-500">Мин. остаток
                            <input type="number" min={0} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1 text-sm" value={draft.minimumStock}
                              onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, minimumStock: Number(e.target.value) } }))} />
                          </label>
                          <label className="text-xs text-slate-500">Кол-во заказа
                            <input type="number" min={1} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1 text-sm" value={draft.orderQuantity}
                              onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, orderQuantity: Number(e.target.value) } }))} />
                          </label>
                          <div className="flex items-end">
                            <button onClick={() => handleSaveAutomation(item.productId)} disabled={busy} className="w-full rounded-lg bg-slate-800 px-2 py-2 text-xs font-bold text-white hover:bg-slate-900 disabled:opacity-50">Сохранить</button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {inventory.length === 0 && <div className="text-sm text-slate-500">Нет товаров для настройки.</div>}
                </div>
                <div className="mt-4">
                  <div className="text-sm font-semibold">Последние события автозаказа</div>
                  <div className="mt-2 space-y-2">
                    {automationLogs.slice(0, 8).map((log) => (
                      <div key={log.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{log.rule?.product?.name ?? 'Товар'}</span>
                          <span className={`text-xs font-semibold ${log.status === 'SUCCESS' ? 'text-emerald-700' : log.status === 'FAILED' ? 'text-rose-700' : 'text-slate-500'}`}>{log.status}</span>
                        </div>
                        <div className="text-xs text-slate-600">{log.message}</div>
                        <div className="text-xs text-slate-400">{formatDate(log.createdAt)}</div>
                      </div>
                    ))}
                    {automationLogs.length === 0 && <div className="text-sm text-slate-500">Событий автозаказа пока нет.</div>}
                  </div>
                </div>
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Прогрессия развития</h2>
                <p className="text-sm text-slate-500">Текущий уровень, условия следующего перехода и открытые возможности.</p>
                <div className="mt-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                  <div className="font-semibold">Текущий уровень: {progressionStatus?.currentStageLabel ?? "—"}</div>
                  {progressionStatus?.nextStageLabel && <div className="text-sm text-slate-600">Следующий уровень: {progressionStatus.nextStageLabel}</div>}
                </div>
                {progressionStatus?.conditions?.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <div className="text-sm font-semibold">Условия перехода</div>
                    {progressionStatus.conditions.map((c:any) => (
                      <div key={c.key} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                        <span>{c.label}</span>
                        <span className={c.met ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>{c.met ? "✓" : "…"}</span>
                      </div>
                    ))}
                  </div>
                )}
                {progressionStatus?.nextStage && (
                  <button onClick={handleUpgradeStage} disabled={busy || !progressionStatus?.canUpgrade} className="mt-3 rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">
                    Перейти на уровень: {progressionStatus.nextStageLabel}
                  </button>
                )}
                {!progressionStatus?.nextStage && <div className="mt-3 text-sm text-emerald-700 font-semibold">Максимальный уровень достигнут.</div>}

                {progressionStatus?.currentStage === "CHAIN" && (
                  <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3">
                    <div className="text-sm font-semibold text-brand-900">Торговая сеть: филиалы</div>
                    <div className="mt-1 text-sm text-slate-700">
                      Точек: {progressionStatus?.storesCount ?? (game.stores?.length ?? 0)} / {progressionStatus?.maxStores ?? 3}. Стоимость открытия: {formatMoney(progressionStatus?.branchOpenCost ?? "3000000")}.
                    </div>
                    <div className="mt-1 text-xs text-slate-500">Общий баланс компании: {formatMoney(game.balance)} (общий для всех точек).</div>
                    <button
                      onClick={handleOpenBranch}
                      disabled={busy || !progressionStatus?.canOpenBranch}
                      className="mt-3 rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      Открыть филиал за {formatMoney(progressionStatus?.branchOpenCost ?? "3000000")}
                    </button>
                    {!progressionStatus?.canOpenBranch && (
                      <div className="mt-2 text-xs text-slate-600">
                        {(progressionStatus?.storesCount ?? 0) >= (progressionStatus?.maxStores ?? 3)
                          ? "Достигнут лимит точек."
                          : (BigInt(game.balance) < BigInt(progressionStatus?.branchOpenCost ?? "3000000")
                            ? "Недостаточно средств на общем балансе."
                            : "Открытие доступно только при выполнении условий.")}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-sm font-semibold">Открыто сейчас</div>
                    <ul className="mt-1 text-sm text-slate-600 list-disc pl-5">
                      {(progressionStatus?.unlocked ?? []).map((x:string)=><li key={x}>{x}</li>)}
                    </ul>
                  </div>
                  <div>
                    <div className="text-sm font-semibold">Откроется дальше</div>
                    <ul className="mt-1 text-sm text-slate-600 list-disc pl-5">
                      {(progressionStatus?.nextUnlocks ?? []).length ? (progressionStatus.nextUnlocks.map((x:string)=><li key={x}>{x}</li>)) : <li>—</li>}
                    </ul>
                  </div>
                </div>
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Адаптация спроса</h2>
                <p className="text-sm text-slate-500">Анализ последних 3 завершённых игровых дней. Коэффициенты влияют на выбор товаров в следующих симуляциях и визитах.</p>
                <div className="mt-3 flex gap-2">
                  <button onClick={handleAnalyzeDemand} disabled={busy} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50">Проанализировать спрос</button>
                  <button onClick={handleResetDemand} disabled={busy} className="rounded-xl bg-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-300 disabled:opacity-50">Сбросить к 1.0</button>
                </div>
                {demandResult && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
                    <div className="font-semibold">{demandResult.applied ? "Анализ применён" : "Анализ не применён"}</div>
                    <div className="text-slate-600">{demandResult.reason}</div>
                  </div>
                )}
                <div className="mt-3 space-y-2">
                  {(demandCoeffs.length > 0 ? demandCoeffs : inventory.map((i:any)=>({ productId:i.productId, productName:i.product.name, demandCoefficient:1.0 }))).map((c:any) => (
                    <div key={c.productId} className="rounded-xl border border-slate-200 px-3 py-2 text-sm flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">{c.productName}</div>
                        <div className="text-xs text-slate-500">Коэффициент спроса: x{Number(c.demandCoefficient ?? 1).toFixed(2)}</div>
                      </div>
                      <div className={`text-xs font-semibold ${Number(c.demandCoefficient ?? 1) > 1 ? 'text-emerald-700' : Number(c.demandCoefficient ?? 1) < 1 ? 'text-amber-700' : 'text-slate-500'}`}>
                        {Number(c.demandCoefficient ?? 1) > 1 ? 'выше' : Number(c.demandCoefficient ?? 1) < 1 ? 'ниже' : 'норма'}
                      </div>
                    </div>
                  ))}
                </div>
                {demandResult?.items?.length > 0 && (
                  <div className="mt-3">
                    <div className="text-sm font-semibold">Результат последнего анализа</div>
                    <div className="mt-2 space-y-2">
                      {demandResult.items.map((it:any) => (
                        <div key={it.productId} className="rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200">
                          <div className="font-medium text-sm">{it.productName}: {Number(it.previousCoefficient).toFixed(2)} → {Number(it.demandCoefficient).toFixed(2)}</div>
                          <div className="text-slate-600">Продано за окно: {it.soldQtyLastWindow} (ср. {it.avgSoldQty}) {it.ratio !== null ? `• ratio ${it.ratio}` : ''}</div>
                          <div className="text-slate-500">{it.reason}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {demandLogs.length > 0 && (
                  <div className="mt-3">
                    <div className="text-sm font-semibold">Последние изменения</div>
                    <div className="mt-2 space-y-2">
                      {demandLogs.slice(0,5).map((l:any) => (
                        <div key={l.id} className="rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200">
                          <div className="font-medium">{l.product?.name ?? 'Товар'}: {Number(l.previousCoefficient).toFixed(2)} → {Number(l.newCoefficient).toFixed(2)}</div>
                          <div className="text-slate-600">{l.reason}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-panel">
                <h2 className="text-lg font-extrabold">Последние события</h2>
                <div className="mt-3 space-y-2">
                  {visits.slice(0,5).map(v => (
                    <div key={v.id} className="rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200">
                      <div className="font-medium">{v.customer.avatar} {v.customer.name} — {v.product.name} ×{v.requestedQty}</div>
                      <div className="text-xs text-slate-500">{v.status === "WAITING" ? "Ожидает" : v.status === "SERVED" ? "Обслужен" : v.status === "PARTIALLY_SERVED" ? "Частично обслужен" : "Ушёл (нет товара)"} • {formatDate(v.createdAt)}</div>
                    </div>
                  ))}
                  {visits.length === 0 && <div className="text-sm text-slate-500">Пока нет визитов.</div>}
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === "finance" && finance && (
          <div className="grid gap-5 xl:grid-cols-2">
            <section className="rounded-3xl bg-white p-5 shadow-panel">
              <h2 className="text-xl font-extrabold">Финансовая сводка</h2>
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
                  <div key={label} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                    <div className="text-xs text-slate-500">{label}</div>
                    <div className="mt-1 text-lg font-bold">{formatMoney(value as string)}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-3xl bg-white p-5 shadow-panel">
              <h2 className="text-xl font-extrabold">Сверка (ledger)</h2>
              <p className="mt-1 text-sm text-slate-500">{finance.reconciliation.formula}</p>
              <div className="mt-4 space-y-2 text-sm">
                {[
                  ["Начальный баланс", finance.reconciliation.openingBalance, "+"],
                  ["Продажи", finance.reconciliation.ledgerRevenue, "+"],
                  ["Закупки", finance.reconciliation.ledgerPurchases, "-"],
                  ["Операционные расходы", finance.reconciliation.ledgerExpenses, "-"],
                  ["Личные изъятия", finance.reconciliation.ledgerWithdrawals, "-"],
                ].map(([label, value, sign]) => (
                  <div key={label} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span>{sign} {label}</span>
                    <span className="font-semibold">{formatMoney(value as string)}</span>
                  </div>
                ))}
                <div className="border-t border-slate-200 pt-2" />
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
          </div>
        )}

        {tab === "history" && (
          <section className="rounded-3xl bg-white p-5 shadow-panel">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-xl font-extrabold">История операций</h2>
                <p className="text-sm text-slate-500">Всего: {opTotal}. Показаны последние записи с фильтрами.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input className="rounded-xl border border-slate-200 px-3 py-2 text-sm" placeholder="Поиск по описанию" value={opQuery} onChange={e=>setOpQuery(e.target.value)} />
                <select className="rounded-xl border border-slate-200 px-3 py-2 text-sm" value={opType} onChange={e=>setOpType(e.target.value)}>
                  <option value="">Все типы</option>
                  {Object.entries(opTypeLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                </select>
                <button onClick={applyHistoryFilter} className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white">Применить</button>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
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
                    <tr key={op.id} className="border-b border-slate-100">
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{op.gameDay ?? "—"}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-500">{formatDate(op.createdAt)}</td>
                      <td className="py-2 pr-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">{opTypeLabels[op.type] || op.type}</span></td>
                      <td className="py-2 pr-3">{op.description}</td>
                      <td className="py-2 pr-3 font-semibold">{formatMoney(op.amount)}</td>
                      <td className="py-2 pr-3">{formatMoney(op.balanceAfter)}</td>
                      <td className="py-2 pr-3"><button onClick={()=>setSelectedOp(op)} className="text-brand-700 underline">Детали</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center gap-2">
              <button disabled={opPage<=1 || busy} onClick={()=>act(async()=>{ await loadAll(opPage-1, opType, opQuery); })} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm disabled:opacity-50">Назад</button>
              <span className="text-sm text-slate-500">Страница {opPage}</span>
              <button disabled={operations.length < 12 || busy} onClick={()=>act(async()=>{ await loadAll(opPage+1, opType, opQuery); })} className="rounded-lg bg-slate-100 px-3 py-1.5 text-sm disabled:opacity-50">Вперёд</button>
            </div>

            {selectedOp && (
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold">Детали операции</h3>
                  <button onClick={()=>setSelectedOp(null)} className="text-sm text-slate-500 underline">Закрыть</button>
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
        )}
      </div>
    </div>
  );
}


