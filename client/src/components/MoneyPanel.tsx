import type { Dispatch, SetStateAction } from "react";
import type { SimulationResult } from "../types/game";
import { formatMoney } from "../utils/format";

const expenseOptions = [
  { value: "RENT", label: "Аренда" },
  { value: "UTILITIES", label: "Коммунальные" },
  { value: "SALARY", label: "Зарплата" },
  { value: "TAXES", label: "Налоги" },
  { value: "MARKETING", label: "Маркетинг" },
  { value: "OTHER", label: "Другое" },
];

interface MoneyPanelProps {
  busy: boolean;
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

export function MoneyPanel({
  busy,
  expenseCategory,
  setExpenseCategory,
  expenseAmount,
  setExpenseAmount,
  expenseDesc,
  setExpenseDesc,
  onExpense,
  withdrawAmount,
  setWithdrawAmount,
  onWithdraw,
  simDays,
  setSimDays,
  simCustomersPerDay,
  setSimCustomersPerDay,
  simSeed,
  setSimSeed,
  simResult,
  onSimulate,
}: MoneyPanelProps) {
  return (
    <div className="panel-stack">
      <div className="panel-block">
        <div className="panel-title">Операционные расходы</div>
        <p className="panel-desc">Уменьшают баланс и учитываются в чистой прибыли отдельно.</p>
        <div className="mt-3 grid gap-2">
          <select
            className="game-input"
            value={expenseCategory}
            onChange={(e) => setExpenseCategory(e.target.value)}
          >
            {expenseOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            className="game-input"
            value={expenseAmount}
            onChange={(e) => setExpenseAmount(e.target.value)}
            placeholder="Сумма, ₽"
          />
          <input
            className="game-input"
            value={expenseDesc}
            onChange={(e) => setExpenseDesc(e.target.value)}
            placeholder="Комментарий (необязательно)"
          />
          <button type="button" onClick={onExpense} disabled={busy} className="btn-panel btn-panel--rose">
            Добавить расход
          </button>
        </div>
      </div>

      <div className="panel-block">
        <div className="panel-title">Личное изъятие</div>
        <p className="panel-desc">Деньги уходят владельцу. Баланс уменьшается, прибыль не меняется.</p>
        <div className="mt-3 flex gap-2">
          <input
            className="game-input flex-1"
            value={withdrawAmount}
            onChange={(e) => setWithdrawAmount(e.target.value)}
            placeholder="Сумма, ₽"
          />
          <button type="button" onClick={onWithdraw} disabled={busy} className="btn-panel btn-panel--dark">
            Забрать
          </button>
        </div>
      </div>

      <div className="panel-block">
        <div className="panel-title">Симуляция дней</div>
        <p className="panel-desc">
          Прогоняет несколько игровых дней: покупатели приходят, продажи фиксируются, день переключается автоматически.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <label className="text-xs font-semibold text-[#7b6a54]">
            Дней
            <input
              type="number"
              min={1}
              max={30}
              className="game-input mt-1"
              value={simDays}
              onChange={(e) => setSimDays(Number(e.target.value))}
            />
          </label>
          <label className="text-xs font-semibold text-[#7b6a54]">
            Покупателей в день
            <input
              type="number"
              min={1}
              max={50}
              className="game-input mt-1"
              value={simCustomersPerDay}
              onChange={(e) => setSimCustomersPerDay(Number(e.target.value))}
            />
          </label>
          <label className="text-xs font-semibold text-[#7b6a54]">
            Seed (необязательно)
            <input
              className="game-input mt-1"
              value={simSeed}
              onChange={(e) => setSimSeed(e.target.value)}
              placeholder="demo-1"
            />
          </label>
        </div>
        <button type="button" onClick={onSimulate} disabled={busy} className="btn-panel btn-panel--teal mt-3">
          Запустить симуляцию
        </button>
        {simResult && (
          <div className="mt-3 rounded-xl bg-white/70 p-3 text-xs ring-1 ring-[rgba(120,85,35,.14)]">
            <div className="text-sm font-bold">Итог симуляции {simResult.idempotent ? "(повтор по ключу)" : ""}</div>
            <div className="mt-2 grid gap-1 text-[#4d3c26] sm:grid-cols-2">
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
      </div>
    </div>
  );
}
