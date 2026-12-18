import { useEffect, useMemo, useState } from "react";
import type { AutomationRule, CustomerVisit, DemandAnalysisResult, DemandCoefficient, DemandStatus, Game, InventoryItem, Store } from "../types/game";
import { formatMoney } from "../utils/format";
import { productEmoji } from "../utils/productVisuals";
import { computeDemandInsight } from "../utils/demandInsight";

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
  demandCoeffs: DemandCoefficient[];
  demandResult: DemandAnalysisResult | null;
  demandStatus: DemandStatus | null;
  automationRules: AutomationRule[];
  automationEnabled: boolean;
  /** Store-scoped sales count from finance metrics (real saved sales). */
  salesCount: number;
}

const STAGE_TITLE: Record<string, string> = { KIOSK: "Ларёк", STORE: "Магазин", CHAIN: "Торговая сеть" };
const SHELF_PAGE_SIZE = 12;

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

export function StoreScene({ game, store, inventory, visit, busy, flash, onNextCustomer, onServe, onSelectStore, onSelectProduct, demandCoeffs, demandResult, demandStatus, automationRules, automationEnabled, salesCount }: StoreSceneProps) {
  const stage = (game.currentStage || store.stage || "KIOSK").toUpperCase();
  const availableForVisit = visit ? inventory.find((i) => i.productId === visit.productId)?.quantity ?? 0 : 0;
  const mood = moodFor(visit, flash);
  const customerName = visit?.customer?.name || "Покупатель";
  const customerAvatar = visit?.customer?.avatar || "🙂";
  const isWaiting = visit?.status === "WAITING";
  const showNetwork = (game.stores?.length ?? 0) > 1;

  const savedAutoRules = automationRules.length;
  const enabledAutoRules = automationRules.filter((r) => r.isEnabled).length;
  const activeAutoRules = automationEnabled ? enabledAutoRules : 0;

  const demandInsight = useMemo(() => computeDemandInsight({
    demandResult,
    demandCoeffs,
    demandStatus,
    salesCount,
    currentDay: game.currentDay ?? 0,
  }), [demandResult, demandCoeffs, demandStatus, salesCount, game.currentDay]);

  const totalPages = Math.max(1, Math.ceil(inventory.length / SHELF_PAGE_SIZE));
  const [shelfPage, setShelfPage] = useState(0);

  useEffect(() => {
    setShelfPage((p) => Math.min(p, totalPages - 1));
  }, [totalPages, store.id]);

  useEffect(() => {
    if (!visit?.productId) return;
    const idx = inventory.findIndex((i) => i.productId === visit.productId);
    if (idx >= 0) setShelfPage(Math.floor(idx / SHELF_PAGE_SIZE));
  }, [visit?.id, visit?.productId, inventory]);

  const pageItems = useMemo(() => {
    const start = shelfPage * SHELF_PAGE_SIZE;
    return inventory.slice(start, start + SHELF_PAGE_SIZE);
  }, [inventory, shelfPage]);

  const visitItem = visit ? inventory.find((i) => i.productId === visit.productId) : null;
  const visitOutOfStock = isWaiting && !!visit && (!visitItem || visitItem.quantity < visit.requestedQty);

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
        <span className="scene-chip scene-chip--muted">{STAGE_TITLE[stage] ?? "Магазин"} • {inventory.length} товаров</span>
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
          {store.type === "BRANCH" && <span className="store-sign__badge">Филиал</span>}
        </div>

        <div className="store-body">
          <div className="store-interior">
            <div className="interior-wall" aria-hidden="true">
              <div className="interior-window"><span /><span /></div>
              <div className="interior-poster">ОСНОВНОЙ<br/>ЗАЛ</div>
              {stage !== "KIOSK" && <div className="interior-poster interior-poster--fresh">СВЕЖИЕ<br/>ТОВАРЫ</div>}
              <div className="interior-clock">{String(game.currentDay).padStart(2, "0")}</div>
            </div>

            <div className="shelves-head">
              <span className="shelves-head__label">Витрина</span>
              {totalPages > 1 && (
                <div className="shelf-pager" aria-label="Переключение стеллажей">
                  <button type="button" className="shelf-pager__btn" onClick={() => setShelfPage((p) => Math.max(0, p - 1))} disabled={shelfPage === 0} aria-label="Предыдущий стеллаж">◀</button>
                  <span className="shelf-pager__text">Стеллаж {shelfPage + 1} / {totalPages}</span>
                  <button type="button" className="shelf-pager__btn" onClick={() => setShelfPage((p) => Math.min(totalPages - 1, p + 1))} disabled={shelfPage >= totalPages - 1} aria-label="Следующий стеллаж">▶</button>
                </div>
              )}
            </div>

            <div className="store-shelves" aria-label="Полки с товарами">
              {pageItems.map((item) => {
                const qty = item.quantity;
                const state = qty <= 0 ? "out" : qty <= 3 ? "low" : "ok";
                const isWanted = isWaiting && visit?.productId === item.productId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`shelf-slot shelf-slot--${state} shelf-slot--interactive ${isWanted ? "shelf-slot--wanted" : ""}`}
                    onClick={() => onSelectProduct(item.productId)}
                    title={`Открыть в ассортименте: ${item.product.name}`}
                    aria-label={`Открыть товар ${item.product.name} в ассортименте`}
                  >
                    <div className="shelf-item">
                      <span className="shelf-emoji" aria-hidden="true">{productEmoji(item.product.name, item.product.category)}</span>
                      <span className="shelf-name">{item.product.name}</span>
                    </div>
                    <div className="shelf-plank">
                      <span className={`shelf-badge shelf-badge--${state}`}>{qty <= 0 ? "Нет в наличии" : `${qty} шт.`}</span>
                    </div>
                  </button>
                );
              })}
              {Array.from({ length: Math.max(0, SHELF_PAGE_SIZE - pageItems.length) }).map((_, idx) => {
                const slotNumber = shelfPage * SHELF_PAGE_SIZE + pageItems.length + idx + 1;
                const nextStageLabel = stage === "KIOSK" ? "Магазин" : stage === "STORE" ? "Сеть" : "развитие";
                return (
                  <div key={`locked-${shelfPage}-${idx}`} className="shelf-slot shelf-slot--locked" aria-hidden="true">
                    <div className="shelf-item shelf-item--locked">
                      <span className="shelf-emoji shelf-emoji--locked">🔒</span>
                      <span className="shelf-name shelf-name--locked">Слот {slotNumber}</span>
                      <span className="shelf-locked-note">Откроется на этапе «{nextStageLabel}»</span>
                    </div>
                    <div className="shelf-plank shelf-plank--locked" />
                  </div>
                );
              })}
            </div>

            {stage !== "KIOSK" && (
              <div className="fridge" aria-hidden="true">
                <div className="fridge__top">ХОЛОДИЛЬНИК</div>
                <div className="fridge__glass">
                  <div className="fridge__bottles"><span>🥛</span><span>🧃</span><span>🥤</span></div>
                </div>
              </div>
            )}
          </div>

          <div className="store-counter-wrap">
            <div className="activity-board" aria-label="Активность точки">
              <div className="activity-board__frame">
                <div className="activity-board__title">
                  <span className="activity-board__title-icon" aria-hidden="true">📋</span>
                  <span>Активность точки</span>
                </div>
                <div className="activity-board__rows">
                  <div className="activity-board__row">
                    <span className="activity-board__icon" aria-hidden="true">🔥</span>
                    <span className="activity-board__label">Спрос</span>
                    {demandInsight.popularName ? (
                      <span className="activity-board__value" title={`Популярный товар по данным продаж этой точки: ${demandInsight.popularName}`}>
                        {demandInsight.popularName}
                      </span>
                    ) : demandInsight.hasRealSales ? (
                      <span className="activity-board__value" title={`По выбранной точке есть сохранённые продажи (${demandStatus?.totalSalesCount ?? salesCount}). Популярность по окну адаптации пока не рассчитана.`}>
                        Продажи есть
                        <span className="activity-board__sub"> · {demandStatus?.totalSalesCount ?? salesCount}</span>
                      </span>
                    ) : (
                      <span className="activity-board__value is-muted activity-board__value--waiting" title="По выбранной точке продаж пока нет">
                        <span className="activity-board__dot" aria-hidden="true" />
                        Ждём первые продажи
                      </span>
                    )}
                  </div>

                  <div className="activity-board__row">
                    <span className="activity-board__icon" aria-hidden="true">📈</span>
                    <span className="activity-board__label">Изменение</span>
                    {demandInsight.hasCoeffChange && demandInsight.changePct != null ? (
                      <span
                        className={`activity-board__value ${demandInsight.changePct > 0 ? "is-up" : demandInsight.changePct < 0 ? "is-down" : "is-muted"}`}
                        title={`Изменение коэффициента спроса${demandInsight.changePeriodDays ? ` за ${demandInsight.changePeriodDays} дн.` : ""} (адаптация спроса, не прямой рост продаж)`}
                      >
                        {demandInsight.changePct > 0 ? "+" : ""}{demandInsight.changePct.toFixed(0)}%
                        <span className="activity-board__sub">{demandInsight.changePeriodDays ? ` · ${demandInsight.changePeriodDays} дн.` : " · коэф."}</span>
                      </span>
                    ) : demandInsight.hasRealSales && !demandInsight.hasEnoughDaysForAdaptation ? (
                      <span className="activity-board__value is-muted activity-board__value--waiting" title="Продажи есть, но для адаптации нужно минимум 3 завершённых игровых дня">
                        <span className="activity-board__dot" aria-hidden="true" />
                        Нужно ещё завершённых игровых дней
                      </span>
                    ) : (
                      <span className="activity-board__value is-muted activity-board__value--waiting" title={demandInsight.hasRealSales ? "Продажи есть, но изменение коэффициента пока не рассчитано" : "Пока нет данных о динамике"}>
                        <span className="activity-board__dot" aria-hidden="true" />
                        Пока нет динамики
                      </span>
                    )}
                  </div>

                  <div className="activity-board__row">
                    <span className="activity-board__icon" aria-hidden="true">🤖</span>
                    <span className="activity-board__label">Автозаказ</span>
                    {!automationEnabled ? (
                      <span className="activity-board__value is-muted" title={`Глобальный автозаказ приостановлен. Сохранённых правил: ${savedAutoRules}, включённых: ${enabledAutoRules}.`}>
                        Приостановлен
                        <span className="activity-board__sub">{savedAutoRules > 0 ? ` · ${enabledAutoRules} из ${savedAutoRules}` : ""}</span>
                      </span>
                    ) : savedAutoRules === 0 ? (
                      <span className="activity-board__value is-on" title="Автозаказ включён, но правила для товаров ещё не настроены">
                        Включён
                        <span className="activity-board__sub"> · правил нет</span>
                      </span>
                    ) : (
                      <span className="activity-board__value is-on" title={`Автозаказ включён. Действующих правил: ${activeAutoRules} из ${savedAutoRules} сохранённых (включённых: ${enabledAutoRules}).`}>
                        Включён
                        <span className="activity-board__sub"> · {activeAutoRules} из {savedAutoRules} акт.</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="store-counter">
              <div className="store-counter__top" />
              <div className="store-counter__label">КАССА</div>
              <div className="store-counter__items" aria-hidden="true">
                <span className="counter-item">🧾</span>
                <span className="counter-item">💶</span>
                <span className="counter-item counter-item--muted">🛍️</span>
              </div>
              <div className="store-counter__display">{formatMoney(game.balance)}</div>
              <div className="store-counter__front" />
            </div>
          </div>
        </div>
      </div>

      <div className={`scene-customer-area mood-${mood} ${isWaiting ? "is-active" : ""}`} key={visit?.id || "no-visit"}>
        {isWaiting && visit && (
          <div className="speech-bubble speech-bubble--order" aria-live="polite">
            <div className="speech-bubble__title">Хочет купить</div>
            <div className="speech-bubble__name">{customerName}</div>
            <div className={`speech-bubble__order-item ${visitOutOfStock ? "is-missing" : ""}`}>
              <span className="speech-bubble__order-emoji" aria-hidden="true">{productEmoji(visit.product.name, visit.product.category)}</span>
              <span className="speech-bubble__order-name">{visit.product.name}</span>
              <span className="speech-bubble__order-qty">×{visit.requestedQty}</span>
              {visitOutOfStock && <span className="speech-bubble__order-miss">нет в наличии</span>}
            </div>
          </div>
        )}
        {!isWaiting && <div className="speech-bubble speech-bubble--empty"><div className="speech-bubble__text">Свободная касса</div></div>}
        <div className="customer-figure" aria-label="Покупатель">
          {isWaiting && (
            <div className="customer-queue" aria-hidden="true">
              <span className="customer-queue__ghost" />
              <span className="customer-queue__ghost" />
            </div>
          )}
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
              <div className="scene-status__text">Нажми «Следующий покупатель», чтобы начать обслуживание.</div>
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
