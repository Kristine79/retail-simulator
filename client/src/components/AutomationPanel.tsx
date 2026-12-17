import { useState, type Dispatch, type SetStateAction } from "react";
import type { AutomationLog, AutomationRule, InventoryItem } from "../types/game";
import { formatDate, formatMoney } from "../utils/format";

type AutoDraft = Record<string, { enabled: boolean; minimumStock: number; orderQuantity: number }>;

export interface AutomationSettings {
  enabled: boolean;
  reserveBalance: string; // kopecks string
}

interface AutomationPanelProps {
  inventory: InventoryItem[];
  busy: boolean;
  autoDraft: AutoDraft;
  setAutoDraft: Dispatch<SetStateAction<AutoDraft>>;
  automationRules: AutomationRule[];
  automationLogs: AutomationLog[];
  settings: AutomationSettings;
  onSave: (productId: string) => void;
  onSaveAll: () => void;
  onApplyPreset: () => void;
  onUpdateSettings: (patch: Partial<AutomationSettings>) => void;
}

function toKopecksInputValue(kopecks: string): string {
  const n = BigInt(kopecks || "0");
  const rub = n / 100n;
  const kop = (n % 100n).toString().padStart(2, "0");
  return kop === "00" ? String(rub) : `${rub}.${kop}`;
}

function parseRubToKopecks(value: string): string | null {
  const normalized = value.replace(/\s/g, "").replace(",", ".").trim();
  if (normalized === "") return "0";
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null;
  const [rub, kop = ""] = normalized.split(".");
  return String(BigInt(rub || "0") * 100n + BigInt((kop + "00").slice(0, 2)));
}

function moneyLabel(kopecks: bigint): string {
  return formatMoney(kopecks.toString());
}

export function AutomationPanel({
  inventory,
  busy,
  autoDraft,
  setAutoDraft,
  automationRules,
  automationLogs,
  settings,
  onSave,
  onSaveAll,
  onApplyPreset,
  onUpdateSettings,
}: AutomationPanelProps) {
  const [reserveInput, setReserveInput] = useState<string>(() => toKopecksInputValue(settings.reserveBalance || "0"));
  const [reserveError, setReserveError] = useState<string | null>(null);
  const [showTip, setShowTip] = useState(false);

  // keep local input in sync when store/settings change
  const settingsKey = settings.reserveBalance;
  const [lastSettingsKey, setLastSettingsKey] = useState(settingsKey);
  if (settingsKey !== lastSettingsKey) {
    setLastSettingsKey(settingsKey);
    setReserveInput(toKopecksInputValue(settings.reserveBalance || "0"));
    setReserveError(null);
  }

  const commitReserve = () => {
    const parsed = parseRubToKopecks(reserveInput);
    if (parsed === null) {
      setReserveError("Введите сумму, например 1000 или 1000.00");
      return;
    }
    setReserveError(null);
    onUpdateSettings({ reserveBalance: parsed });
  };

  return (
    <div className="panel-stack auto-panel">
      <div>
        <div className="panel-title-row">
          <div className="panel-title">Автозаказ</div>
          <button type="button" className="info-dot" aria-label="Подсказка: автозаказ" onClick={() => setShowTip((v) => !v)}>i</button>
        </div>
        {showTip && <div className="tip-inline">Автозаказ срабатывает после продажи, когда остаток товара опускается до порога или ниже. Общий переключатель ставит автозаказ на паузу, но сохраняет настройки товаров.</div>}
        <p className="panel-desc">Настройте автопополнение ассортимента для текущей точки.</p>
      </div>

      <div className="auto-head game-card">
        <div className="auto-head__row">
          <label className="auto-master-toggle">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => onUpdateSettings({ enabled: e.target.checked })}
              disabled={busy}
            />
            <span className="auto-master-toggle__label">Автозаказ активен</span>
          </label>
          <span className={`pill ${settings.enabled ? "pill--ok" : ""}`}>{settings.enabled ? "включён" : "на паузе"}</span>
        </div>

        <div className="auto-head__controls">
          <label className="field-label auto-reserve-field">
            Резерв баланса (₽)
            <input
              className="game-input"
              value={reserveInput}
              onChange={(e) => { setReserveInput(e.target.value); setReserveError(null); }}
              onBlur={commitReserve}
              onKeyDown={(e) => { if (e.key === "Enter") { e.currentTarget.blur(); } }}
              placeholder="0"
              inputMode="decimal"
              disabled={busy}
              aria-label="Резерв баланса в рублях"
            />
          </label>
          <button type="button" className="btn-game btn-game--ghost auto-preset-btn" onClick={onApplyPreset} disabled={busy}>
            Заполнить всё по умолчанию
          </button>
        </div>
        <p className="panel-desc auto-reserve-hint">Автозаказ не сработает, если после закупки на счёте останется меньше этой суммы.</p>
        {reserveError && <div className="form-error">{reserveError}</div>}
      </div>

      <div className="auto-list">
        {inventory.map((item) => {
          const draft = autoDraft[item.productId] ?? { enabled: false, minimumStock: 3, orderQuantity: 10 };
          const rule = automationRules.find((r) => r.productId === item.productId);
          const unitCost = BigInt(item.averageCost || item.product.purchasePrice || "0");
          const qty = Math.max(1, Math.floor(Number(draft.orderQuantity) || 1));
          const minStock = Math.max(0, Math.floor(Number(draft.minimumStock) || 0));
          const totalCost = unitCost * BigInt(qty);
          return (
            <div key={item.id} className={`auto-row ${draft.enabled ? "is-enabled" : ""} ${!settings.enabled ? "is-paused" : ""}`}>
              <div className="auto-row__main">
                <div className="auto-row__title">
                  <span className="auto-row__name" title={item.product.name}>{item.product.name}</span>
                  <span className={`auto-row__stock ${item.quantity <= 0 ? "is-out" : item.quantity <= minStock ? "is-low" : ""}`}>Остаток: {item.quantity} шт.</span>
                </div>
                <label className="auto-toggle auto-toggle--compact">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, enabled: e.target.checked } }))}
                    disabled={busy}
                  />
                  <span>{draft.enabled ? "Вкл." : "Выкл."}</span>
                </label>
              </div>

              <div className="auto-row__rule">
                <label className="auto-inline-field">
                  <span>Если ≤</span>
                  <input
                    type="number"
                    min={0}
                    className="game-input auto-num-input"
                    value={draft.minimumStock}
                    onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, minimumStock: Number(e.target.value) } }))}
                    disabled={busy}
                    aria-label={`Порог остатка для ${item.product.name}`}
                  />
                  <span>шт. → Купить</span>
                </label>
                <label className="auto-inline-field">
                  <input
                    type="number"
                    min={1}
                    className="game-input auto-num-input"
                    value={draft.orderQuantity}
                    onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, orderQuantity: Number(e.target.value) } }))}
                    disabled={busy}
                    aria-label={`Количество закупки для ${item.product.name}`}
                  />
                  <span>шт.</span>
                </label>
                <span className="auto-row__cost" title="Расчётная стоимость закупки">({moneyLabel(totalCost)})</span>
                <button type="button" className="btn-small auto-row__save" onClick={() => onSave(item.productId)} disabled={busy}>
                  Сохранить
                </button>
              </div>
              <div className="auto-row__meta">
                {rule ? (rule.isEnabled ? "Правило сохранено" : "Правило сохранено (выкл.)") : "Правило ещё не сохранено"}
                {!settings.enabled && draft.enabled ? " · на паузе общим переключателем" : ""}
              </div>
            </div>
          );
        })}
        {inventory.length === 0 && <div className="empty-state empty-state--small">Нет товаров для настройки.</div>}
      </div>

      <div className="auto-actions-row">
        <button type="button" className="btn-game btn-game--ghost" onClick={onSaveAll} disabled={busy || inventory.length === 0}>
          Сохранить все правила
        </button>
      </div>

      <div className="panel-block game-card">
        <div className="panel-title">Последние события автозаказа</div>
        <div className="demand-list">
          {automationLogs.slice(0, 8).map((log) => (
            <div key={log.id} className="demand-row demand-row--stack">
              <div className="auto-log__head">
                <span className="demand-row__name">{log.rule?.product?.name ?? "Товар"}</span>
                <span className={`pill ${log.status === "SUCCESS" ? "pill--ok" : log.status === "FAILED" ? "pill--bad" : ""}`}>{log.status}</span>
              </div>
              <div className="demand-row__meta">{log.message}</div>
              <div className="demand-row__meta">{formatDate(log.createdAt)}</div>
            </div>
          ))}
          {automationLogs.length === 0 && <div className="empty-state empty-state--small">Событий автозаказа пока нет.</div>}
        </div>
      </div>
    </div>
  );
}
