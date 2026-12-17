import { useState, type Dispatch, type SetStateAction } from "react";
import type { AutomationLog, AutomationRule, InventoryItem } from "../types/game";
import { formatDate } from "../utils/format";

type AutoDraft = Record<string, { enabled: boolean; minimumStock: number; orderQuantity: number }>;

interface AutomationPanelProps {
  inventory: InventoryItem[];
  busy: boolean;
  autoDraft: AutoDraft;
  setAutoDraft: Dispatch<SetStateAction<AutoDraft>>;
  automationRules: AutomationRule[];
  automationLogs: AutomationLog[];
  onSave: (productId: string) => void;
}

export function AutomationPanel({ inventory, busy, autoDraft, setAutoDraft, automationRules, automationLogs, onSave }: AutomationPanelProps) {
  const [showTip, setShowTip] = useState(false);
  return (
    <div className="panel-stack">
      <div>
        <div className="panel-title-row">
          <div className="panel-title">Автозаказ</div>
          <button type="button" className="info-dot" aria-label="Подсказка: автозаказ" onClick={() => setShowTip(v=>!v)}>i</button>
        </div>
        {showTip && <div className="tip-inline">Минимальный остаток — порог срабатывания. Количество заказа — сколько докупить при срабатывании.</div>}
        <p className="panel-desc">Настройте авто-пополнение, чтобы полки не пустели.</p>
      </div>

      <div className="auto-cards">
        {inventory.map((item) => {
          const draft = autoDraft[item.productId] ?? { enabled: false, minimumStock: 2, orderQuantity: 5 };
          const rule = automationRules.find((r) => r.productId === item.productId);
          return (
            <div key={item.id} className={`panel-block game-card ${draft.enabled ? "is-enabled" : ""}`}>
              <div className="auto-card__head">
                <div>
                  <div className="demand-row__name">{item.product.name}</div>
                  <div className="demand-row__meta">Остаток: {item.quantity} шт. {rule ? (rule.isEnabled ? "· правило включено" : "· правило выключено") : "· правило не задано"}</div>
                </div>
                <label className="auto-toggle"><input type="checkbox" checked={draft.enabled} onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, enabled: e.target.checked } }))} /> Вкл.</label>
              </div>
              <div className="auto-grid">
                <label className="field-label">Мин. остаток
                  <input type="number" min={0} className="game-input" value={draft.minimumStock} onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, minimumStock: Number(e.target.value) } }))} />
                </label>
                <label className="field-label">Кол-во заказа
                  <input type="number" min={1} className="game-input" value={draft.orderQuantity} onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, orderQuantity: Number(e.target.value) } }))} />
                </label>
                <div className="auto-save"><button type="button" onClick={() => onSave(item.productId)} disabled={busy} className="btn-game btn-game--ghost btn-full">Сохранить</button></div>
              </div>
            </div>
          );
        })}
        {inventory.length === 0 && <div className="empty-state empty-state--small">Нет товаров для настройки.</div>}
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
