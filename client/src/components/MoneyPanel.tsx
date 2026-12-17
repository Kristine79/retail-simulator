import type { SimulationResult } from "../types/game";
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

export function MoneyPanel(props: MoneyPanelProps) {
  const { busy, expenseCategory, setExpenseCategory, expenseAmount, setExpenseAmount, expenseDesc, setExpenseDesc, onExpense, withdrawAmount, setWithdrawAmount, onWithdraw, simDays, setSimDays, simCustomersPerDay, setSimCustomersPerDay, simSeed, setSimSeed, simResult, onSimulate } = props;
  return (
    <div className="panel-stack">
      <div className="panel-block game-card">
        <div className="panel-title">Операционные расходы</div>
        <p className="panel-desc">Регулярные траты магазина. Влияют на прибыль, а не на себестоимость товара.</p>
        <div className="form-grid">
          <select className="game-input" value={expenseCategory} onChange={(e) => setExpenseCategory(e.target.value)}>
            {expenseOptions.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
          </select>
          <input className="game-input" value={expenseAmount} onChange={(e) => setExpenseAmount(e.target.value)} placeholder="Сумма, ₽" />
          <input className="game-input" value={expenseDesc} onChange={(e) => setExpenseDesc(e.target.value)} placeholder="Комментарий (необязательно)" />
          <button type="button" onClick={onExpense} disabled={busy} className="btn-game btn-game--green btn-full">Добавить расход</button>
        </div>
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Личное изъятие</div>
        <p className="panel-desc">Деньги уходят владельцу. Баланс уменьшается, прибыль не меняется.</p>
        <div className="inline-form">
          <input className="game-input" value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} placeholder="Сумма, ₽" />
          <button type="button" onClick={onWithdraw} disabled={busy} className="btn-game btn-game--ghost">Забрать</button>
        </div>
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Симуляция дней</div>
        <p className="panel-desc">Прогоняет несколько игровых дней: покупатели, продажи, спрос и автозаказ.</p>
        <div className="sim-grid">
          <label className="field-label">Дни
            <input type="number" min={1} max={30} className="game-input" value={simDays} onChange={(e) => setSimDays(Number(e.target.value))} />
          </label>
          <label className="field-label">Покупателей в день
            <input type="number" min={1} max={50} className="game-input" value={simCustomersPerDay} onChange={(e) => setSimCustomersPerDay(Number(e.target.value))} />
          </label>
          <label className="field-label">Seed (необязательно)
            <input className="game-input" value={simSeed} onChange={(e) => setSimSeed(e.target.value)} placeholder="demo-1" />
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
    </div>
  );
}
