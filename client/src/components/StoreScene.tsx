import type { CustomerVisit, Game, InventoryItem, Store } from "../types/game";
import { formatMoney } from "../utils/format";
import { productEmoji } from "../utils/productVisuals";

export interface SceneFlash {
  kind: "sale" | "unmet" | "info";
  text: string;
  id: number;
}

interface StoreSceneProps {
  game: Game;
  store: Store;
  inventory: InventoryItem[];
  visit: CustomerVisit | null;
  busy: boolean;
  flash: SceneFlash | null;
  onNextCustomer: () => void;
  onServe: () => void;
  onSelectStore: (storeId: string) => void;
}

const STAGE_TITLE: Record<string, string> = {
  KIOSK: "Ларёк",
  STORE: "Магазин",
  CHAIN: "Торговая сеть",
};

function signType(stage: string, store: Store): string {
  if (store.type === "BRANCH") return "Филиал сети";
  if (stage === "CHAIN") return "Центральный магазин сети";
  if (stage === "STORE") return "Магазин";
  return "Ларёк";
}

export function StoreScene({
  game,
  store,
  inventory,
  visit,
  busy,
  flash,
  onNextCustomer,
  onServe,
  onSelectStore,
}: StoreSceneProps) {
  const stage = (game.currentStage || store.stage || "KIOSK").toUpperCase();
  const isChain = stage === "CHAIN";
  const availableForVisit = visit
    ? inventory.find((i) => i.productId === visit.productId)?.quantity ?? 0
    : 0;

  return (
    <section className={`scene scene--${stage}`} aria-label={`Игровая сцена: ${store.name}`}>
      <div className="scene-backdrop" aria-hidden="true">
        <div className="scene-sun" />
        <div className="scene-cloud scene-cloud--1" />
        <div className="scene-cloud scene-cloud--2" />
        <div className="scene-lamp" />
        <div className="scene-skyline" />
        <div className="scene-ground" />
      </div>

      <div className="scene-topline">
        <span className="scene-chip">
          <span className="scene-chip__dot" /> Магазин работает
        </span>
        <span className="scene-chip scene-chip--muted">
          {STAGE_TITLE[stage] ?? "Ларёк"} • {inventory.length} товаров
        </span>
      </div>

      {isChain && (
        <div className="scene-network" aria-label="Точки торговой сети">
          <span className="scene-network__label">Точки сети</span>
          <div className="scene-network__list">
            {game.stores.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onSelectStore(st.id)}
                disabled={busy}
                aria-pressed={st.id === store.id}
                className={`network-node ${st.id === store.id ? "is-active" : ""}`}
              >
                <span aria-hidden="true">{st.type === "BRANCH" ? "🏬" : "🏪"}</span>
                <span className="network-node__name">{st.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={`scene-store scene-store--${stage}`}>
        <div className="store-awning" aria-hidden="true" />
        <div className="store-sign">
          <div>
            <div className="store-sign__type">{signType(stage, store)}</div>
            <div className="store-sign__name">{store.name}</div>
          </div>
          {store.type === "BRANCH" && <span className="store-sign__badge">ФИЛИАЛ</span>}
        </div>

        <div className="store-body">
          <div className="store-shelves" aria-label="Полки с товарами">
            {inventory.map((item) => {
              const qty = item.quantity;
              const state = qty <= 0 ? "out" : qty <= 3 ? "low" : "ok";
              return (
                <div key={item.id} className={`shelf-slot shelf-slot--${state}`}>
                  <div className="shelf-item">
                    <span className="shelf-emoji" aria-hidden="true">
                      {productEmoji(item.product.name, item.product.category)}
                    </span>
                    <span className="shelf-name">{item.product.name}</span>
                  </div>
                  <div className="shelf-plank">
                    <span className={`shelf-badge shelf-badge--${state}`}>
                      {qty <= 0 ? "Нет в наличии" : `${qty} шт.`}
                    </span>
                  </div>
                </div>
              );
            })}
            {inventory.length === 0 && (
              <div className="shelf-empty">Полки пусты — закупите товары в панели управления.</div>
            )}
          </div>

          <div className="store-front-row">
            <div className="store-counter">
              <div className="cash-register">
                <div className="cash-register__screen">
                  <span>КАССА</span>
                  <strong>{formatMoney(game.balance)}</strong>
                </div>
                <div className="cash-register__keys" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              </div>
              <div className="counter-front" aria-hidden="true" />
            </div>

            <div className="store-customer">
              {visit ? (
                <div key={visit.id} className="customer-pop">
                  <div className="speech-bubble">
                    <div className="speech-bubble__kicker">Покупатель у прилавка</div>
                    <div className="speech-bubble__want">
                      Хочет: <b>{visit.product.name}</b> × {visit.requestedQty}
                    </div>
                    <div className="speech-bubble__meta">
                      На полке:{" "}
                      <b className={availableForVisit <= 0 ? "is-bad" : availableForVisit < visit.requestedQty ? "is-warn" : "is-good"}>
                        {availableForVisit} шт.
                      </b>{" "}
                      • {formatMoney(visit.product.sellingPrice)} / шт.
                    </div>
                    {availableForVisit < visit.requestedQty && availableForVisit > 0 && (
                      <div className="speech-bubble__warn">
                        Можно обслужить частично: {availableForVisit} из {visit.requestedQty}.
                      </div>
                    )}
                    {availableForVisit <= 0 && (
                      <div className="speech-bubble__danger">
                        Товара нет — покупатель уйдёт, спрос будет зафиксирован.
                      </div>
                    )}
                  </div>
                  <div className="customer-figure">
                    <div className="customer-avatar" aria-hidden="true">
                      {visit.customer.avatar || "🙂"}
                    </div>
                    <div className="customer-name">{visit.customer.name}</div>
                  </div>
                </div>
              ) : (
                <div className="customer-empty">
                  <div className="customer-empty__icon" aria-hidden="true">
                    🛎️
                  </div>
                  <div>
                    <div className="customer-empty__title">У прилавка пока никого</div>
                    <div className="customer-empty__text">
                      Нажмите «Следующий покупатель», чтобы начать обслуживание.
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {flash && (
        <div key={flash.id} className={`scene-flash scene-flash--${flash.kind}`} role="status">
          {flash.text}
        </div>
      )}

      <div className="scene-actionbar">
        <div className="scene-actionbar__info">
          {visit ? (
            <span>
              У прилавка: <b>{visit.customer.name}</b>
            </span>
          ) : (
            <span>Прилавок свободен — позовите покупателя</span>
          )}
        </div>
        <div className="scene-actionbar__buttons">
          {visit && (
            <button type="button" onClick={onServe} disabled={busy} className="btn-game btn-game--primary">
              Обслужить
            </button>
          )}
          <button type="button" onClick={onNextCustomer} disabled={busy} className="btn-game btn-game--gold">
            Следующий покупатель
          </button>
        </div>
      </div>
    </section>
  );
}
