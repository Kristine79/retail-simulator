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
  onSelectProduct: (productId: string) => void;
}

const STAGE_TITLE: Record<string, string> = { KIOSK: "Ларёк", STORE: "Магазин", CHAIN: "Торговая сеть" };

function signType(stage: string, store: Store): string {
  if (store.type === "BRANCH") return "Филиал сети";
  if (stage === "CHAIN") return "Центральный магазин сети";
  if (stage === "STORE") return "Магазин";
  return "Ларёк";
}

function moodFor(visit: CustomerVisit | null, flash: SceneFlash | null): "idle" | "happy" | "sad" | "waiting" {
  if (flash?.kind === "sale") return "happy";
  if (flash?.kind === "unmet") return "sad";
  if (visit?.status === "WAITING") return "waiting";
  return "idle";
}

export function StoreScene({ game, store, inventory, visit, busy, flash, onNextCustomer, onServe, onSelectStore, onSelectProduct }: StoreSceneProps) {
  const stage = (game.currentStage || store.stage || "KIOSK").toUpperCase();
  const isChain = stage === "CHAIN";
  const availableForVisit = visit ? inventory.find((i) => i.productId === visit.productId)?.quantity ?? 0 : 0;
  const mood = moodFor(visit, flash);
  const customerName = visit?.customer?.name || "Покупатель";
  const customerAvatar = visit?.customer?.avatar || "🙂";
  const isWaiting = visit?.status === "WAITING";
  const showNetwork = (game.stores?.length ?? 0) > 1;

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
        <span className="scene-chip"><span className="scene-chip__dot" /> Магазин работает</span>
        <span className="scene-chip scene-chip--muted">{STAGE_TITLE[stage] ?? "Магазин"} · {inventory.length} товаров</span>
      </div>

      {showNetwork && (
        <div className="scene-network" aria-label="Точки торговой сети">
          <span className="scene-network__label">Точки сети</span>
          <div className="scene-network__list">
            {game.stores.map((st) => (
              <button key={st.id} type="button" onClick={() => onSelectStore(st.id)} disabled={busy} aria-pressed={st.id === store.id} className={`network-node ${st.id === store.id ? "is-active" : ""}`}>
                <span aria-hidden="true">{st.type === "BRANCH" ? "🏪" : "🏬"}</span>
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
          <div className="store-interior">
            <div className="interior-wall" aria-hidden="true">
              <div className="interior-window"><span /><span /></div>
              {stage !== "KIOSK" && <div className="interior-poster">СВЕЖИЕ<br/>ТОВАРЫ</div>}
              <div className="interior-clock">{String(game.currentDay).padStart(2, "0")}</div>
            </div>

            <div className="store-shelves" aria-label="Полки с товарами">
              {inventory.map((item) => {
                const qty = item.quantity;
                const state = qty <= 0 ? "out" : qty <= 3 ? "low" : "ok";
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`shelf-slot shelf-slot--${state} shelf-slot--interactive`}
                    onClick={() => onSelectProduct(item.productId)}
                    title={`Открыть в ассортименте: ${item.product.name}`}
                    aria-label={`Открыть товар ${item.product.name} в ассортименте`}
                  >
                    <div className="shelf-item">
                      <span className="shelf-emoji" aria-hidden="true">{productEmoji(item.product.name, item.product.category)}</span>
                      <span className="shelf-name">{item.product.name}</span>
                    </div>
                    <div className="shelf-plank">
                      <span className={`shelf-badge shelf-badge--${state}`}>{qty <= 0 ? "нет в наличии" : `${qty} шт.`}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {stage !== "KIOSK" && (
              <div className="fridge" aria-hidden="true">
                <div className="fridge__top">ХОЛОДИЛЬНИК</div>
                <div className="fridge__glass">
                  <div className="fridge__bottles"><span>🥛</span><span>🥤</span><span>🧃</span></div>
                </div>
              </div>
            )}
          </div>

          <div className="store-counter-wrap">
            <div className="store-counter">
              <div className="store-counter__top" />
              <div className="store-counter__label">КАССА</div>
              <div className="store-counter__items" aria-hidden="true">
                <span className="counter-item">🧾</span>
                <span className="counter-item">💳</span>
                <span className="counter-item counter-item--muted">🛍️</span>
              </div>
              <div className="store-counter__display">{formatMoney(game.balance)}</div>
              <div className="store-counter__front" />
            </div>
          </div>
        </div>
      </div>

      <div className={`scene-customer-area mood-${mood} ${isWaiting ? "is-active" : ""}`} key={visit?.id || "no-visit"}>
        <div className="customer-figure" aria-label="Покупатель">
          <div className={`customer-figure__avatar ${isWaiting ? "is-waiting" : ""} ${flash?.kind === "sale" ? "is-happy" : ""} ${flash?.kind === "unmet" ? "is-sad" : ""}`}>
            <span className="customer-figure__body" aria-hidden="true">{customerAvatar}</span>
            <span className="customer-figure__shadow" aria-hidden="true" />
          </div>
        </div>
      </div>

      {flash && <div className={`scene-flash scene-flash--${flash.kind}`} role="status">{flash.text}</div>}

      <div className="scene-footer">
        <div className="scene-footer__left">
          <div className="store-entrance" aria-hidden="true">
            <div className="store-entrance__sign">ОТКРЫТО</div>
            <div className="store-entrance__door"><span className="store-entrance__knob" /></div>
            <div className="store-entrance__mat">WELCOME</div>
            <div className="store-entrance__plant" aria-hidden="true">🪴</div>
          </div>
        </div>
        <div className="scene-footer__right">
          <div className="scene-status" aria-live="polite">
            <div className="scene-status__title">{isWaiting ? "У прилавка" : "Касса свободна"}</div>
            {isWaiting && visit ? (
              <>
                <div className="scene-status__text"><strong>{customerName}</strong> хочет купить: {visit.product.name} × {visit.requestedQty}</div>
                <div className={`scene-status__stock ${availableForVisit <= 0 ? "is-out" : ""}`}>
                  {availableForVisit > 0 ? `В наличии: ${availableForVisit} шт.` : "Нет в наличии"}
                </div>
              </>
            ) : (
              <div className="scene-status__text">Нажмите «Следующий покупатель», чтобы начать обслуживание.</div>
            )}
          </div>
          <div className="scene-actions" data-tour="cashier">
            <button type="button" onClick={onServe} disabled={busy || !isWaiting} className={`btn-game ${isWaiting ? "btn-game--green" : "btn-game--ghost"}`}>Обслужить</button>
            <button type="button" onClick={onNextCustomer} disabled={busy || isWaiting} className={`btn-game ${!isWaiting ? "btn-game--gold" : "btn-game--ghost"}`}>Следующий покупатель</button>
          </div>
        </div>
      </div>
    </section>
  );
}
