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

type StockFilter = "all" | "in" | "low" | "out";
type SortKey = "name" | "price" | "stock";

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

function stockStateOf(qty: number): "out" | "low" | "ok" {
  if (qty <= 0) return "out";
  if (qty <= 3) return "low";
  return "ok";
}

export function AssortmentPanel({ inventory, busy, buyQty, priceEdit, setBuyQty, setPriceEdit, onPurchase, onPriceSave, onPurchaseAllMissing, focusProductId, onFocusHandled }: AssortmentPanelProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("name");
  const [flashId, setFlashId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of inventory) {
      const c = String(item.product.category || "").trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [inventory]);

  const outCount = inventory.filter((i) => i.quantity <= 0).length;
  const lowCount = inventory.filter((i) => i.quantity > 0 && i.quantity <= 3).length;
  const inCount = inventory.filter((i) => i.quantity > 0).length;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let items = inventory.filter((item) => {
      if (q && !item.product.name.toLowerCase().includes(q)) return false;
      if (category !== "all" && item.product.category !== category) return false;
      if (stockFilter === "out" && item.quantity > 0) return false;
      if (stockFilter === "low" && !(item.quantity > 0 && item.quantity <= 3)) return false;
      if (stockFilter === "in" && item.quantity <= 0) return false;
      return true;
    });
    items = [...items].sort((a, b) => {
      if (sortBy === "price") {
        const pa = BigInt(a.product.sellingPrice || "0");
        const pb = BigInt(b.product.sellingPrice || "0");
        if (pa === pb) return a.product.name.localeCompare(b.product.name, "ru");
        return pa < pb ? -1 : 1;
      }
      if (sortBy === "stock") {
        if (a.quantity !== b.quantity) return a.quantity - b.quantity;
        return a.product.name.localeCompare(b.product.name, "ru");
      }
      return a.product.name.localeCompare(b.product.name, "ru");
    });
    return items;
  }, [inventory, query, category, stockFilter, sortBy]);

  const hasActiveFilters = query.trim() !== "" || category !== "all" || stockFilter !== "all" || sortBy !== "name";

  useEffect(() => {
    if (!focusProductId) return;
    if (query || category !== "all" || stockFilter !== "all") {
      setQuery("");
      setCategory("all");
      setStockFilter("all");
    }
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

  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setStockFilter("all");
    setSortBy("name");
  };

  const setQty = (productId: string, next: number) => {
    const safe = Math.max(1, Math.min(999, Math.floor(Number(next) || 1)));
    setBuyQty((p) => ({ ...p, [productId]: safe }));
  };

  return (
    <div className="panel-stack assortment-panel">
      <div className="assortment-head">
        <div>
          <div className="panel-title">Каталог товаров</div>
          <p className="panel-desc">Поиск, фильтры и быстрые действия по всем товарам точки.</p>
        </div>
        {outCount > 0 && onPurchaseAllMissing && (
          <button type="button" className="btn-small btn-small--accent assortment-restock" onClick={onPurchaseAllMissing} disabled={busy}>
            Закупить отсутствующие
          </button>
        )}
      </div>

      <div className="assortment-toolbar">
        <input
          className="game-input assortment-search"
          placeholder="Поиск по названию"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Поиск товара по названию"
        />
        <div className="assortment-toolbar__row">
          <label className="assortment-filter">
            <span>Категория</span>
            <select className="game-input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Фильтр по категории">
              <option value="all">Все категории</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="assortment-filter">
            <span>Наличие</span>
            <select className="game-input" value={stockFilter} onChange={(e) => setStockFilter(e.target.value as StockFilter)} aria-label="Фильтр по наличию">
              <option value="all">Все товары</option>
              <option value="in">В наличии</option>
              <option value="low">Заканчиваются</option>
              <option value="out">Нет в наличии</option>
            </select>
          </label>
          <label className="assortment-filter">
            <span>Сортировка</span>
            <select className="game-input" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} aria-label="Сортировка товаров">
              <option value="name">По названию</option>
              <option value="price">По цене</option>
              <option value="stock">По остатку</option>
            </select>
          </label>
        </div>
        <div className="assortment-toolbar__meta">
          <span className="assortment-count">Найдено: {visible.length} из {inventory.length}</span>
          <div className="assortment-quick-stats">
            <span className="assortment-stat">В наличии: {inCount}</span>
            <span className="assortment-stat is-warn">Мало: {lowCount}</span>
            <span className="assortment-stat is-danger">Нет: {outCount}</span>
          </div>
          {hasActiveFilters && <button type="button" className="text-link assortment-reset" onClick={resetFilters}>Сбросить</button>}
        </div>
      </div>

      <div className="product-cards assortment-list" aria-label="Список товаров">
        {visible.map((item, idx) => {
          const qty = item.quantity;
          const stockState = stockStateOf(qty);
          const purchaseUnit = BigInt(item.averageCost || item.product.purchasePrice);
          const lineQty = Math.max(1, Math.floor(Number(buyQty[item.productId] ?? 5)) || 1);
          const lineCost = purchaseUnit * BigInt(lineQty);
          const currentPrice = priceEdit[item.productId] ?? priceValue(item);
          return (
            <div
              key={item.id}
              ref={(el) => { rowRefs.current[item.productId] = el; }}
              className={`product-card product-card--${stockState} ${flashId === item.productId ? "product-card--focus" : ""}`}
            >
              <div className="product-card__left">
                <span className="product-card__mini" aria-hidden="true">{productEmoji(item.product.name, item.product.category)}</span>
                <div className="product-card__title-wrap">
                  <div className="product-card__name-row">
                    <span className="product-card__name" title={item.product.name}>{item.product.name}</span>
                    <span className={`stock-pill stock-pill--${stockState}`}>{qty <= 0 ? "Нет" : `${qty} шт.`}</span>
                  </div>
                  <span className="product-card__category">{item.product.category || "Товар"}</span>
                </div>
              </div>

              <div className="product-card__mid">
                <div className="product-card__prices">
                  <span className="product-card__price-tag">Цена: <b>{moneyShort(item.product.sellingPrice)}</b></span>
                  <span className="product-card__price-tag is-muted">Закупка: <b>{moneyShort(item.product.purchasePrice)}</b></span>
                </div>
                <div className="product-card__price-edit" data-tour={idx === 0 ? "price-first" : undefined}>
                  <input
                    className="game-input game-input--sm product-card__input product-card__input--price"
                    placeholder="Цена"
                    title="Цена продажи (₽)"
                    aria-label={`Цена продажи: ${item.product.name}`}
                    value={currentPrice}
                    onChange={(e) => setPriceEdit((p) => ({ ...p, [item.productId]: e.target.value }))}
                  />
                  <button type="button" onClick={() => onPriceSave(item.productId)} disabled={busy} className="btn-small product-card__ok" title="Сохранить цену">ОК</button>
                </div>
              </div>

              <div className="product-card__right">
                <div className="product-card__buy-controls">
                  <input
                    ref={(el) => { qtyRefs.current[item.productId] = el; }}
                    type="number"
                    min={1}
                    max={999}
                    className="game-input game-input--sm product-card__input product-card__input--qty"
                    title="Количество для закупки"
                    aria-label={`Количество закупки: ${item.product.name}`}
                    value={lineQty}
                    onChange={(e) => setQty(item.productId, Number(e.target.value))}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onPurchase(item.productId)}
                  disabled={busy}
                  className="btn-small btn-small--accent product-card__buy"
                  data-tour={idx === 0 ? "buy-first" : undefined}
                  title={`Купить ${lineQty} шт. за ${formatMoney(lineCost.toString())}`}
                >
                  Купить · {moneyShort(lineCost.toString())}
                </button>
              </div>
            </div>
          );
        })}
        {visible.length === 0 && (
          <div className="empty-state empty-state--small assortment-empty">
            Товары не найдены. Измените поиск или фильтры.
            {hasActiveFilters && <button type="button" className="text-link" onClick={resetFilters}>Сбросить фильтры</button>}
          </div>
        )}
      </div>
    </div>
  );
}
