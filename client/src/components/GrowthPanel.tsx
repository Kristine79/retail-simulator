import type { Game, InventoryItem } from "../types/game";
import { formatMoney } from "../utils/format";

interface GrowthPanelProps {
  game: Game;
  busy: boolean;
  progressionStatus: any;
  onUpgrade: () => void;
  onOpenBranch: () => void;
  demandCoeffs: any[];
  demandLogs: any[];
  demandResult: any | null;
  onAnalyzeDemand: () => void;
  onResetDemand: () => void;
  inventory: InventoryItem[];
}

const STAGES = [
  { key: "KIOSK", label: "Ларёк", icon: "🏪", desc: "Маленькая точка, базовый ассортимент" },
  { key: "STORE", label: "Магазин", icon: "🏬", desc: "Больше места, холодильник, новые товары" },
  { key: "CHAIN", label: "Сеть", icon: "🏙️", desc: "Несколько филиалов и управление сетью" },
];

function stageIndex(stage?: string) { const idx = STAGES.findIndex((s) => s.key === stage); return idx < 0 ? 0 : idx; }

function demandLabel(coeff: number): string {
  if (coeff > 1) return "высокий спрос";
  if (coeff < 1) return "низкий спрос";
  return "норма";
}

function demandPillClass(coeff: number): string {
  if (coeff > 1) return "pill pill--ok";
  if (coeff < 1) return "pill pill--bad";
  return "pill";
}

function priceText(value: string | number | bigint | undefined): string {
  if (value === undefined || value === null) return "—";
  try { return formatMoney(typeof value === "bigint" ? value : BigInt(String(value))); } catch { return "—"; }
}

export function GrowthPanel({ game, busy, progressionStatus, onUpgrade, onOpenBranch, demandCoeffs, demandLogs, demandResult, onAnalyzeDemand, onResetDemand, inventory }: GrowthPanelProps) {
  const currentStage = progressionStatus?.currentStage ?? game.currentStage ?? "KIOSK";
  const currentIdx = stageIndex(currentStage);
  const priceByProductId = new Map(inventory.map((i) => [i.productId, i.product.sellingPrice]));

  return (
    <div className="panel-stack">
      <div>
        <div className="panel-title">Путь развития</div>
        <p className="panel-desc">Развивайте бизнес от маленького ларька до сети магазинов.</p>
      </div>

      <div className="stage-map" aria-label="Этапы развития">
        {STAGES.map((s, idx) => (
          <div key={s.key} className={`stage-card ${idx === currentIdx ? "is-current" : idx < currentIdx ? "is-done" : ""}`}>
            <div className="stage-card__icon" aria-hidden="true">{s.icon}</div>
            <div className="stage-card__body">
              <div className="stage-card__label">{s.label}</div>
              <div className="stage-card__desc">{s.desc}</div>
            </div>
            <div className="stage-card__state">{idx < currentIdx ? "Готово" : idx === currentIdx ? "Сейчас" : "Дальше"}</div>
          </div>
        ))}
      </div>

      <div className="panel-block game-card">
        <div className="panel-title-row" style={{justifyContent:"space-between"}}>
          <div>
            <div className="panel-title">Текущий уровень: {progressionStatus?.currentStageLabel ?? "-"}</div>
            {progressionStatus?.nextStageLabel && <p className="panel-desc">Следующий уровень: {progressionStatus.nextStageLabel}</p>}
          </div>
          <span className="points-chip">{progressionStatus?.storesCount ?? game.stores?.length ?? 0}/{progressionStatus?.maxStores ?? 3} точек</span>
        </div>

        {progressionStatus?.conditions?.length > 0 && (
          <div className="cond-list">
            <div className="field-label" style={{marginTop:10}}>Условия перехода</div>
            {progressionStatus.conditions.map((c: any) => (
              <div key={c.key} className={`cond-row ${c.met ? "is-met" : ""}`}>
                <span className="cond-row__check" aria-hidden="true">{c.met ? "✓" : "•"}</span>
                <span>{c.label}</span>
              </div>
            ))}
          </div>
        )}

        {progressionStatus?.nextStage && (
          <button type="button" onClick={onUpgrade} disabled={busy || !progressionStatus?.canUpgrade} className={`btn-game btn-full ${progressionStatus?.canUpgrade ? "btn-game--green" : "btn-game--ghost"}`}>
            Перейти на уровень: {progressionStatus.nextStageLabel}
          </button>
        )}
        {!progressionStatus?.nextStage && <div className="recon-banner recon-banner--ok" style={{marginTop:10}}>Максимальный уровень достигнут.</div>}
      </div>

      {progressionStatus?.currentStage === "CHAIN" && (
        <div className="panel-block game-card">
          <div className="panel-title">Торговая сеть: филиалы</div>
          <p className="panel-desc">Точек: {progressionStatus?.storesCount ?? game.stores?.length ?? 0} / {progressionStatus?.maxStores ?? 3}. Стоимость открытия: {formatMoney(progressionStatus?.branchOpenCost ?? "200000")}.</p>
          <p className="panel-desc">Общий баланс: {formatMoney(game.balance)}.</p>
          <button type="button" onClick={onOpenBranch} disabled={busy || !progressionStatus?.canOpenBranch} className="btn-game btn-game--green btn-full" style={{marginTop:10}}>
            Открыть филиал за {formatMoney(progressionStatus?.branchOpenCost ?? "200000")}
          </button>
          {!progressionStatus?.canOpenBranch && (
            <p className="panel-desc" style={{marginTop:8}}>
              {(progressionStatus?.storesCount ?? 0) >= (progressionStatus?.maxStores ?? 3) ? "Достигнут лимит точек." : BigInt(game.balance) < BigInt(progressionStatus?.branchOpenCost ?? "200000") ? "Недостаточно средств." : "Открытие пока недоступно."}
            </p>
          )}
        </div>
      )}

      <div className="panel-block game-card">
        <div className="panel-title">Адаптация спроса</div>
        <p className="panel-desc">Анализирует последние 3 дня и меняет коэффициенты спроса для будущих симуляций.</p>
        <div className="inline-form">
          <button type="button" onClick={onAnalyzeDemand} disabled={busy} className="btn-game btn-game--green">Проанализировать спрос</button>
          <button type="button" onClick={onResetDemand} disabled={busy} className="btn-game btn-game--ghost">Сбросить к 1.0</button>
        </div>

        {demandResult && (
          <div className="result-card">
            <div className="result-card__title">{demandResult.applied ? "Анализ применён" : "Анализ не применён"}</div>
            <div className="panel-desc">{demandResult.reason}</div>
          </div>
        )}

        <div className="demand-list">
          {demandCoeffs.map((c: any) => {
            const coeff = Number(c.demandCoefficient ?? 1);
            const salePrice = priceByProductId.get(c.productId);
            return (
              <div key={c.productId} className="demand-row">
                <div>
                  <div className="demand-row__name">{c.productName}</div>
                  <div className="demand-row__meta">
                    Коэффициент: x{coeff.toFixed(2)} · Цена продажи: {priceText(salePrice)}
                  </div>
                </div>
                <span className={demandPillClass(coeff)}>
                  {demandLabel(coeff)}
                </span>
              </div>
            );
          })}
          {demandCoeffs.length === 0 && <div className="empty-state empty-state--small">Коэффициенты по умолчанию 1.0.</div>}
        </div>

        {demandResult?.items?.length > 0 && (
          <div className="result-card">
            <div className="result-card__title">Результат анализа</div>
            <div className="demand-list">
              {demandResult.items.map((it: any) => (
                <div key={it.productId} className="demand-row demand-row--stack">
                  <div className="demand-row__name">{it.productName}: {Number(it.previousCoefficient).toFixed(2)} → {Number(it.demandCoefficient).toFixed(2)}</div>
                  <div className="demand-row__meta">Продано: {it.soldQtyLastWindow} (ср. {it.avgSoldQty}) {it.ratio !== null ? `· ratio ${it.ratio}` : ""}</div>
                  <div className="demand-row__meta">{it.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {demandLogs.length > 0 && (
          <div className="result-card">
            <div className="result-card__title">Последние изменения</div>
            <div className="demand-list">
              {demandLogs.slice(0, 5).map((l: any) => (
                <div key={l.id} className="demand-row demand-row--stack">
                  <div className="demand-row__name">{l.product?.name ?? "Товар"}: {Number(l.previousCoefficient).toFixed(2)} → {Number(l.newCoefficient).toFixed(2)}</div>
                  <div className="demand-row__meta">{l.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
