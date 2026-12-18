import type { FinanceSummary, Game, SimulationResult } from "../types/game";
import { formatMoney } from "../utils/format";

const expenseOptions = [
  { value: "RENT", label: "Аренда" },
  { value: "UTILITIES", label: "Коммуналка" },
  { value: "SALARY", label: "Зарплата" },
  { value: "TAXES", label: "Налоги" },
  { value: "MARKETING", label: "Маркетинг" },
  { value: "OTHER", label: "Другое" },
];

interface MoneyPanelProps {
  busy: boolean;
  game: Game;
  finance: FinanceSummary | null;
  expenseCategory: string;
  setExpenseCategory: (v: string) => void;
  expenseAmount: string;
  setExpenseAmount: (v: string) => void;
  expenseDesc: string;
  setExpenseDesc: (v: string) => void;
  onExpense: () => void;
  withdrawAmount: string;
  setWithdrawAmount: (v: string) => void;
  onWithdraw: () => void;
  simDays: number;
  setSimDays: (v: number) => void;
  simCustomersPerDay: number;
  setSimCustomersPerDay: (v: number) => void;
  simSeed: string;
  setSimSeed: (v: string) => void;
  simResult: SimulationResult | null;
  onSimulate: () => void;
}

function money(v: string | undefined | null): string {
  return formatMoney(v ?? "0");
}

export function MoneyPanel(props: MoneyPanelProps) {
  const {
    busy, game, finance,
    expenseCategory, setExpenseCategory, expenseAmount, setExpenseAmount, expenseDesc, setExpenseDesc, onExpense,
    withdrawAmount, setWithdrawAmount, onWithdraw,
    simDays, setSimDays, simCustomersPerDay, setSimCustomersPerDay, simSeed, setSimSeed, simResult, onSimulate,
  } = props;

  const balance = BigInt(game.balance ?? "0");
  const operatingExpenses = BigInt(finance?.metrics.operatingExpenses ?? "0");
  const revenue = BigInt(finance?.metrics.revenue ?? "0");
  const netProfit = BigInt(finance?.metrics.netProfit ?? "0");
  // Current economy has no mandatory end-of-day deductions/rent charged automatically.
  const mandatoryEndOfDay = 0n;
  const availableAfterMandatory = balance - mandatoryEndOfDay;
  const hasShortfall = availableAfterMandatory < 0n;
  const shortfall = hasShortfall ? -availableAfterMandatory : 0n;

  return (
    <div className="panel-stack">
      <div className="panel-block game-card">
        <div className="panel-title">Прогноз расходов</div>
        <p className="panel-desc">Краткая оценка по текущей точке. Обязательные автоматические списания в конце дня в текущей экономике не предусмотрены.</p>
        <div className="money-kpis">
          <div className="money-kpi"><span className="money-kpi__label">Текущий баланс</span><strong className="money-kpi__value">{money(game.balance)}</strong></div>
          <div className="money-kpi"><span className="money-kpi__label">Операционные расходы</span><strong className="money-kpi__value">{money(finance?.metrics.operatingExpenses ?? "0")}</strong></div>
          <div className="money-kpi"><span className="money-kpi__label">Аренда / обязательные списания</span><strong className="money-kpi__value">{money("0")}</strong></div>
          <div className="money-kpi"><span className="money-kpi__label">Остаток после обязательных</span><strong className="money-kpi__value">{money(availableAfterMandatory.toString())}</strong></div>
        </div>
        <div className={`money-forecast ${hasShortfall ? "is-bad" : "is-ok"}`}>
          {hasShortfall
            ? `Риск кассового разрыва! Не хватает ${formatMoney(shortfall.toString())}`
            : "Денег на закрытие дня хватает"}
        </div>
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Операции с деньгами</div>
        <p className="panel-desc">Ручные финансовые операции магазина.</p>

        <div className="money-action">
          <div className="money-action__title">Расход магазина</div>
          <div className="form-grid">
            <select className="game-input" value={expenseCategory} onChange={(e) => setExpenseCategory(e.target.value)} disabled={busy} aria-label="Категория расхода">
              {expenseOptions.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
            </select>
            <input className="game-input" value={expenseAmount} onChange={(e) => setExpenseAmount(e.target.value)} placeholder="Сумма, ₽" inputMode="decimal" disabled={busy} />
            <input className="game-input" value={expenseDesc} onChange={(e) => setExpenseDesc(e.target.value)} placeholder="Комментарий (необязательно)" disabled={busy} />
            <button type="button" onClick={onExpense} disabled={busy || !expenseAmount.trim()} className="btn-game btn-game--green btn-full">Добавить расход</button>
          </div>
        </div>

        <div className="money-action money-action--split">
          <div>
            <div className="money-action__title">Личное изъятие</div>
            <p className="panel-desc">Деньги уходят владельцу. Баланс уменьшается, прибыль не меняется.</p>
          </div>
          <div className="inline-form money-withdraw-form">
            <input className="game-input" value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} placeholder="Сумма, ₽" inputMode="decimal" disabled={busy} />
            <button type="button" onClick={onWithdraw} disabled={busy || !withdrawAmount.trim()} className="btn-game btn-game--ghost">Забрать</button>
          </div>
        </div>
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Финансовая сводка</div>
        <div className="money-kpis money-kpis--summary">
          <div className="money-kpi"><span className="money-kpi__label">Выручка</span><strong className="money-kpi__value">{money(finance?.metrics.revenue ?? "0")}</strong></div>
          <div className="money-kpi"><span className="money-kpi__label">Расходы</span><strong className="money-kpi__value">{money(finance?.metrics.operatingExpenses ?? "0")}</strong></div>
          <div className={`money-kpi ${netProfit < 0n ? "is-bad" : "is-good"}`}><span className="money-kpi__label">Прибыль</span><strong className="money-kpi__value">{money(finance?.metrics.netProfit ?? "0")}</strong></div>
          <div className="money-kpi"><span className="money-kpi__label">Баланс</span><strong className="money-kpi__value">{money(game.balance)}</strong></div>
        </div>
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Симуляция дней</div>
        <p className="panel-desc">Прогоняет несколько игровых дней: покупатели, продажи, спрос и автозаказ.</p>
        <div className="sim-grid">
          <label className="field-label">Дни
            <input type="number" min={1} max={30} className="game-input" value={simDays} onChange={(e) => setSimDays(Number(e.target.value))} disabled={busy} />
          </label>
          <label className="field-label">Покупателей в день
            <input type="number" min={1} max={50} className="game-input" value={simCustomersPerDay} onChange={(e) => setSimCustomersPerDay(Number(e.target.value))} disabled={busy} />
          </label>
          <label className="field-label">Seed (необязательно)
            <input className="game-input" value={simSeed} onChange={(e) => setSimSeed(e.target.value)} placeholder="demo-1" disabled={busy} />
          </label>
        </div>
        <button type="button" onClick={onSimulate} disabled={busy} className="btn-game btn-game--gold btn-full">Запустить симуляцию</button>
        {simResult && (
          <div className="result-card">
            <div className="result-card__title">Итог симуляции {simResult.idempotent ? "(повтор по ключу)" : ""}</div>
            <div className="result-grid">
              <div><span>Дни</span><strong>{simResult.startDay} → {simResult.endDay} ({simResult.daysSimulated})</strong></div>
              <div><span>Визитов</span><strong>{simResult.totalVisits}</strong></div>
              <div><span>Продаж (полных)</span><strong>{simResult.servedVisits}</strong></div>
              <div><span>Частичных</span><strong>{simResult.partiallyServedVisits}</strong></div>
              <div><span>Не обслужено</span><strong>{simResult.unmetVisits}</strong></div>
              <div><span>UNMET (шт.)</span><strong>{simResult.totalUnmetDemandQty}</strong></div>
              <div><span>Выручка</span><strong>{formatMoney(simResult.totalRevenue)}</strong></div>
              <div><span>Баланс после</span><strong>{formatMoney(simResult.finalBalance)}</strong></div>
            </div>
          </div>
        )}
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Сверка баланса</div>
        <p className="panel-desc">Быстрая проверка: расчётный баланс по журналу операций должен совпадать с фактическим балансом игры.</p>
        {(() => {
          const r = finance?.reconciliation;
          if (!r) return <div className="text-sm text-[#7b6a54]">Нет данных для сверки.</div>;
          const status = r.status ?? (r.matches ? "balanced" : "mismatch");
          const diff = BigInt(r.difference ?? "0");
          const diffAbs = diff < 0n ? -diff : diff;
          const hasAmountMismatch = diff !== 0n;
          return (
            <div className="space-y-2 text-sm">
              <div className={`rounded-xl px-3 py-2 font-semibold ${status === "balanced" ? "bg-emerald-50 text-emerald-700" : status === "insufficient_data" ? "bg-amber-50 text-amber-800" : "bg-rose-50 text-rose-700"}`}>
                {status === "balanced"
                  ? "Сходится до копейки"
                  : status === "insufficient_data"
                    ? "Недостаточно данных для сверки"
                    : hasAmountMismatch
                      ? `Расхождение: ${diff > 0n ? "+" : "−"}${formatMoney(diffAbs.toString())}`
                      : "Обнаружена ошибка в журнале операций"}
              </div>
              {status === "balanced" && <div className="text-xs text-emerald-700">Расчётный и фактический баланс совпадают.</div>}
              {status === "mismatch" && !hasAmountMismatch && <div className="text-xs text-rose-700">Итоговые суммы совпадают, но проверка журнала выявила ошибку.</div>}
              <div className="flex items-center justify-between gap-3"><span>Расчётный баланс</span><strong>{formatMoney(r.expectedBalance)}</strong></div>
              <div className="flex items-center justify-between gap-3"><span>Фактический баланс</span><strong>{formatMoney(r.actualBalance)}</strong></div>
              <div className="flex items-center justify-between gap-3"><span>Расхождение</span><strong className={diff === 0n ? "text-emerald-700" : "text-rose-700"}>{diff > 0n ? "+" : diff < 0n ? "−" : ""}{formatMoney(diffAbs.toString())}</strong></div>
              <div className="text-xs text-[#8a765c]">Подробности и проверка консистентности — во вкладке «Финансы».</div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
