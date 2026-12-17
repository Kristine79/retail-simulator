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

export function AutomationPanel({
  inventory,
  busy,
  autoDraft,
  setAutoDraft,
  automationRules,
  automationLogs,
  onSave,
}: AutomationPanelProps) {
  const [showTip, setShowTip] = useState(false);
  return (
    <div className="panel-stack">
      <div>
        <div className="panel-title-row">
          <div className="panel-title">Автозаказ</div>
          <button type="button" className="info-dot" aria-label="Подсказка: автозаказ" onClick={() => setShowTip(v=>!v)}>i</button>
        </div>
        {showTip && <div className="tip-inline">Минимальный остаток — порог срабатывания правила. Количество заказа — сколько товара система попробует закупить, если хватает денег.</div>}
        <p className="panel-desc">Когда остаток товара падает до порога, система может автоматически создать закупку. События видно в журнале.</p>
      </div>

      <div className="space-y-2.5">
        {inventory.map((item) => {
          const draft = autoDraft[item.productId] ?? { enabled: false, minimumStock: 2, orderQuantity: 5 };
          const rule = automationRules.find((r) => r.productId === item.productId);
          return (
            <div key={item.id} className={`panel-block ${draft.enabled ? "is-enabled" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{item.product.name}</div>
                  <div className="text-[11px] text-[#8a765c]">
                    Остаток: {item.quantity} шт. {rule ? (rule.isEnabled ? "• правило включено" : "• правило выключено") : "• правило не задано"}
                  </div>
                </div>
                <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#6a563b]">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, enabled: e.target.checked } }))}
                  />
                  Вкл.
                </label>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <label className="text-[10px] font-semibold text-[#8a765c]">
                  Мин. остаток
                  <input
                    type="number"
                    min={0}
                    className="game-input mt-1"
                    value={draft.minimumStock}
                    onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, minimumStock: Number(e.target.value) } }))}
                  />
                </label>
                <label className="text-[10px] font-semibold text-[#8a765c]">
                  Кол-во заказа
                  <input
                    type="number"
                    min={1}
                    className="game-input mt-1"
                    value={draft.orderQuantity}
                    onChange={(e) => setAutoDraft((p) => ({ ...p, [item.productId]: { ...draft, orderQuantity: Number(e.target.value) } }))}
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => onSave(item.productId)}
                    disabled={busy}
                    className="btn-mini btn-mini--dark w-full justify-center py-2"
                  >
                    Сохранить
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {inventory.length === 0 && <div className="text-sm text-[#7b6a54]">Нет товаров для настройки.</div>}
      </div>

      <div>
        <div className="text-sm font-bold">Последние события автозаказа</div>
        <div className="mt-2 space-y-2">
          {automationLogs.slice(0, 8).map((log) => (
            <div key={log.id} className="rounded-xl bg-white/65 px-3 py-2 text-xs ring-1 ring-[rgba(120,85,35,.12)]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{log.rule?.product?.name ?? "Товар"}</span>
                <span
                  className={`font-bold ${
                    log.status === "SUCCESS" ? "text-emerald-700" : log.status === "FAILED" ? "text-rose-700" : "text-slate-500"
                  }`}
                >
                  {log.status}
                </span>
              </div>
              <div className="mt-0.5 text-[#6a563b]">{log.message}</div>
              <div className="mt-0.5 text-[10px] text-[#9b8a72]">{formatDate(log.createdAt)}</div>
            </div>
          ))}
          {automationLogs.length === 0 && <div className="text-sm text-[#7b6a54]">Событий автозаказа пока нет.</div>}
        </div>
      </div>
    </div>
  );
}
