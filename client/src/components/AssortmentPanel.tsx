import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { InventoryItem } from "../types/game";
import { formatMoney } from "../utils/format";
import { productEmoji } from "../utils/productVisuals";

interface AssortmentPanelProps {
  inventory: InventoryItem[];
  busy: boolean;
  buyQty: Record<string, number>;
  priceEdit: Record<string, string>;
  setBuyQty: Dispatch<SetStateAction<Record<string, number>>>;
  setPriceEdit: Dispatch<SetStateAction<Record<string, string>>>;
  onPurchase: (productId: string) => void;
  onPriceSave: (productId: string) => void;
  onPurchaseAllMissing?: () => void;
  focusProductId?: string | null;
  onFocusHandled?: () => void;
}

type StockFilter = "all" | "out" | "low";

function moneyShort(kopecks: string | number | bigint): string {
  const value = typeof kopecks === "bigint" ? kopecks : BigInt(String(kopecks));
  const kop = value % 100n;
  const rub = value / 100n;
  if (kop === 0n) return `${rub.toLocaleString("ru-RU")} ₽`;
  return formatMoney(value);
}

function priceValue(item: InventoryItem): string {
  const v = typeof item.product.sellingPrice === "string" ? BigInt(item.product.sellingPrice) : BigInt(String(item.product.sellingPrice));
  const rub = v / 100n;
  const kop = (v % 100n).toString().padStart(2, "0");
  return kop === "00" ? String(rub) : `${rub}.${kop}`;
}

export function AssortmentPanel({ inventory, busy, buyQty, priceEdit, setBuyQty, setPriceEdit, onPurchase, onPriceSave, onPurchaseAllMissing, focusProductId, onFocusHandled }: AssortmentPanelProps) {
  const [showTip, setShowTip] = useState(false);
  const [filter, setFilter] = useState<StockFilter>("all");
  const [flashId, setFlashId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const outCount = inventory.filter((i) => i.quantity <= 0).length;
  const lowCount = inventory.filter((i) => i.quantity > 0 && i.quantity <= 3).length;

  const visible = useMemo(() => {
    if (filter === "out") return inventory.filter((i) => i.quantity <= 0);
    if (filter === "low") return inventory.filter((i) => i.quantity > 0 && i.quantity <= 3);
    return inventory;
  }, [inventory, filter]);

  useEffect(() => {
    if (!focusProductId) return;
    if (filter !== "all") setFilter("all");
    const t = window.setTimeout(() => {
      const row = rowRefs.current[focusProductId];
      row?.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashId(focusProductId);
      const qty = qtyRefs.current[focusProductId];
      qty?.focus();
      qty?.select();
      window.setTimeout(() => setFlashId((cur) => (cur === focusProductId ? null : cur)), 1600);
      onFocusHandled?.();
    }, 60);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusProductId]);

  return (
    <div className="panel-stack">
      <div>
        <div className="panel-title-row">
          <div className="panel-title">Ассортимент и закупка</div>
          <button type="button" className="info-dot" aria-label="Подсказка: закупка" onClick={() => setShowTip(v=>!v)}>i</button>
        </div>
        {showTip && <div className="tip-inline">Закупка увеличивает остаток. Себестоимость влияет на прибыль. Продажная цена задаётся отдельно.</div>}
        <p className="panel-desc">Карточки товаров магазина: следите за остатками, меняйте цену и закупайте вовремя.</p>
      </div>

      <div className="stock-alerts">
        <button type="button" className={`alert-chip alert-chip--danger ${filter === "out" ? "is-active" : ""}`} onClick={() => setFilter((f) => f === "out" ? "all" : "out")} aria-pressed={filter === "out"}>
          Закончились: {outCount}
        </button>
        <button type="button" className={`alert-chip alert-chip--warn ${filter === "low" ? "is-active" : ""}`} onClick={() => setFilter((f) => f === "low" ? "all" : "low")} aria-pressed={filter === "low"}>
          Мало: {lowCount}
        </button>
        {filter !== "all" && (
          <button type="button" className="alert-chip alert-chip--neutral" onClick={() => setFilter("all")}>Показать все</button>
        )}
        {outCount > 0 && onPurchaseAllMissing && (
          <button type="button" className="btn-small btn-small--accent stock-alerts__action" onClick={onPurchaseAllMissing} disabled={busy}>
            Закупить всё недостающее
          </button>
        )}
      </div>

      <div className="product-cards">
        {visible.map((item, idx) => {
          const qty = item.quantity;
          const stockState = qty <= 0 ? "out" : qty <= 3 ? "low" : "ok";
          const purchaseUnit = BigInt(item.averageCost || item.product.purchasePrice);
          const lineQty = Math.max(1, Math.floor(Number(buyQty[item.productId] ?? 5)) || 1);
          const lineCost = purchaseUnit * BigInt(lineQty);
          const sameCost = String(item.averageCost) === String(item.product.purchasePrice);
          const currentPrice = priceEdit[item.productId] ?? priceValue(item);
          return (
            <div
              key={item.id}
              ref={(el) => { rowRefs.current[item.productId] = el; }}
              className={`product-card product-card--${stockState} ${flashId === item.productId ? "product-card--focus" : ""}`}
            >
              <div className="product-card__head">
                <span className="product-card__mini" aria-hidden="true">{productEmoji(item.product.name, item.product.category)}</span>
                <span className="product-card__name" title={item.product.name}>{item.product.name}</span>
                <span className={`stock-pill stock-pill--${stockState}`}>{qty <= 0 ? "нет в наличии" : `${qty} шт.`}</span>
                <span className="product-card__costs" title={sameCost ? `Закуп: ${formatMoney(item.product.purchasePrice)}` : `Закуп: ${formatMoney(item.product.purchasePrice)} · Себест: ${formatMoney(item.averageCost)}`}>
                  Закуп: <b>{moneyShort(item.product.purchasePrice)}</b>
                  {!sameCost && (
                    <>
                      <span className="product-card__costs-sep">|</span>
                      Себест: <b>{moneyShort(item.averageCost)}</b>
                    </>
                  )}
                </span>
              </div>
              <div className="product-card__row">
                <div className="product-card__price-group" data-tour={idx === 0 ? "price-first" : undefined}>
                  <label className="product-card__field">
                    <span className="product-card__field-label">Цена ₽</span>
                    <input
                      className="game-input game-input--sm product-card__input"
                      placeholder="Цена ₽"
                      title="Цена продажи (₽)"
                      aria-label={`Цена продажи: ${item.product.name}`}
                      value={currentPrice}
                      onChange={(e) => setPriceEdit((p) => ({ ...p, [item.productId]: e.target.value }))}
                    />
                  </label>
                  <button type="button" onClick={() => onPriceSave(item.productId)} disabled={busy} className="btn-small product-card__ok" title="Сохранить цену">OK</button>
                </div>
                <span className="product-card__row-sep" aria-hidden="true" />
                <label className="product-card__field">
                  <span className="product-card__field-label">Кол-во</span>
                  <input
                    ref={(el) => { qtyRefs.current[item.productId] = el; }}
                    type="number"
                    min={1}
                    className="game-input game-input--sm product-card__input product-card__input--qty"
                    title="Количество для закупки"
                    aria-label={`Количество закупки: ${item.product.name}`}
                    value={buyQty[item.productId] ?? 5}
                    onChange={(e) => setBuyQty((p) => ({ ...p, [item.productId]: Number(e.target.value) }))}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => onPurchase(item.productId)}
                  disabled={busy}
                  className="btn-small btn-small--accent product-card__buy"
                  data-tour={idx === 0 ? "buy-first" : undefined}
                  title={`Закупить ${lineQty} шт. за ${formatMoney(lineCost.toString())}`}
                >
                  Закупить · {moneyShort(lineCost.toString())}
                </button>
              </div>
            </div>
          );
        })}
        {visible.length === 0 && <div className="empty-state empty-state--small">Нет товаров по выбранному фильтру.</div>}
      </div>
    </div>
  );
}
