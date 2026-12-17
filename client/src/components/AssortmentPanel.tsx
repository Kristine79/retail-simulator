import { useState, type Dispatch, type SetStateAction } from "react";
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
}

export function AssortmentPanel({
  inventory,
  busy,
  buyQty,
  priceEdit,
  setBuyQty,
  setPriceEdit,
  onPurchase,
  onPriceSave,
}: AssortmentPanelProps) {
  const [showTip, setShowTip] = useState(false);
  const outCount = inventory.filter((i) => i.quantity <= 0).length;
  const lowCount = inventory.filter((i) => i.quantity > 0 && i.quantity <= 3).length;

  return (
    <div className="panel-stack">
      <div>
        <div className="panel-title-row">
          <div className="panel-title">Ассортимент и закупки</div>
          <button type="button" className="info-dot" aria-label="Подсказка: закупка" onClick={() => setShowTip(v=>!v)}>i</button>
        </div>
        {showTip && <div className="tip-inline">Стоимость заказа уменьшает баланс, а остаток товара увеличивается.</div>}
        <p className="panel-desc">Закупайте товары по закупочной цене и меняйте цену продажи. Остатки сразу видны на полках магазина.</p>
      </div>

      {(outCount > 0 || lowCount > 0) && (
        <div className="stock-alerts">
          {outCount > 0 && <span className="alert-chip alert-chip--danger">Закончилось: {outCount}</span>}
          {lowCount > 0 && <span className="alert-chip alert-chip--warn">Заканчивается: {lowCount}</span>}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="game-table">
          <thead>
            <tr>
              <th>Товар</th>
              <th>Цена продажи</th>
              <th>Закупка</th>
            </tr>
          </thead>
          <tbody>
            {inventory.map((item) => {
              const qty = item.quantity;
              return (
                <tr key={item.id} className={qty <= 0 ? "is-out" : qty <= 3 ? "is-low" : ""}>
                  <td>
                    <div className="product-cell">
                      <span className="product-cell__icon" aria-hidden="true">
                        {productEmoji(item.product.name, item.product.category)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold leading-tight">{item.product.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <span className={`stock-pill stock-pill--${qty <= 0 ? "out" : qty <= 3 ? "low" : "ok"}`}>
                            {qty} шт.
                          </span>
                          <span className="text-[10px] text-[#8a765c]">опт {formatMoney(item.product.purchasePrice)}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="flex items-center gap-1">
                      <input
                        aria-label={`Цена продажи ${item.product.name}`}
                        className="game-input price-input"
                        value={priceEdit[item.productId] ?? (Number(item.product.sellingPrice) / 100).toFixed(2)}
                        onChange={(e) => setPriceEdit((p) => ({ ...p, [item.productId]: e.target.value }))}
                      />
                      <button
                        type="button"
                        onClick={() => onPriceSave(item.productId)}
                        disabled={busy}
                        className="btn-mini btn-mini--ok"
                      >
                        OK
                      </button>
                    </div>
                  </td>
                  <td>
                    <div className="flex items-center gap-1">
                      <input
                        aria-label={`Количество закупки ${item.product.name}`}
                        type="number"
                        min={1}
                        className="game-input qty-input"
                        value={buyQty[item.productId] ?? 5}
                        onChange={(e) => setBuyQty((p) => ({ ...p, [item.productId]: Number(e.target.value) }))}
                      />
                      <button
                        type="button"
                        onClick={() => onPurchase(item.productId)}
                        disabled={busy}
                        className="btn-mini btn-mini--buy"
                      >
                        Закупить
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {inventory.length === 0 && <div className="text-sm text-[#7b6a54]">В магазине пока нет товаров.</div>}
      </div>
    </div>
  );
}
