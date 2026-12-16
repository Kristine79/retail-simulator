import type { Game } from "../types/game";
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
}

const STAGES = [
  { key: "KIOSK", label: "Ларёк", icon: "🏪" },
  { key: "STORE", label: "Магазин", icon: "🏬" },
  { key: "CHAIN", label: "Сеть", icon: "🏙️" },
];

function stageIndex(stage?: string) {
  const idx = STAGES.findIndex((s) => s.key === stage);
  return idx < 0 ? 0 : idx;
}

export function GrowthPanel({
  game,
  busy,
  progressionStatus,
  onUpgrade,
  onOpenBranch,
  demandCoeffs,
  demandLogs,
  demandResult,
  onAnalyzeDemand,
  onResetDemand,
}: GrowthPanelProps) {
  const currentStage = progressionStatus?.currentStage ?? game.currentStage ?? "KIOSK";
  const currentIdx = stageIndex(currentStage);

  return (
    <div className="panel-stack">
      <div>
        <div className="panel-title">Путь развития</div>
        <p className="panel-desc">Выполняйте условия, чтобы открывать новые возможности и торговые точки.</p>
      </div>

      <div className="stage-track" aria-label="Этапы развития">
        {STAGES.map((s, idx) => (
          <div
            key={s.key}
            className={`stage-node ${idx === currentIdx ? "is-current" : idx < currentIdx ? "is-done" : ""}`}
          >
            <span className="stage-node__icon" aria-hidden="true">
              {s.icon}
            </span>
            <span className="stage-node__label">{s.label}</span>
            {idx < STAGES.length - 1 && <span className="stage-node__link" aria-hidden="true" />}
          </div>
        ))}
      </div>

      <div className="panel-block">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold">Текущий уровень: {progressionStatus?.currentStageLabel ?? "—"}</div>
            {progressionStatus?.nextStageLabel && (
              <div className="text-xs text-[#7b6a54]">Следующий уровень: {progressionStatus.nextStageLabel}</div>
            )}
          </div>
          <span className="points-chip">
            {progressionStatus?.storesCount ?? game.stores?.length ?? 0}/{progressionStatus?.maxStores ?? 3} точек
          </span>
        </div>

        {progressionStatus?.conditions?.length > 0 && (
          <div className="mt-3 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-[#8a765c]">Условия перехода</div>
            {progressionStatus.conditions.map((c: any) => (
              <div
                key={c.key}
                className={`condition-row ${c.met ? "is-met" : ""}`}
              >
                <span className="condition-row__check" aria-hidden="true">
                  {c.met ? "✓" : "•"}
                </span>
                <span>{c.label}</span>
              </div>
            ))}
          </div>
        )}

        {progressionStatus?.nextStage && (
          <button
            type="button"
            onClick={onUpgrade}
            disabled={busy || !progressionStatus?.canUpgrade}
            className={`btn-panel mt-3 w-full ${progressionStatus?.canUpgrade ? "btn-panel--gold" : "btn-panel--teal"}`}
          >
            Перейти на уровень: {progressionStatus.nextStageLabel}
          </button>
        )}
        {!progressionStatus?.nextStage && (
          <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-700">
            Максимальный уровень достигнут.
          </div>
        )}
      </div>

      {progressionStatus?.currentStage === "CHAIN" && (
        <div className="branch-box">
          <div className="flex items-center gap-2 text-sm font-bold text-[#2c4f2a]">
            <span aria-hidden="true">🏬</span> Торговая сеть: филиалы
          </div>
          <div className="mt-1 text-xs text-[#4d3c26]">
            Точек: {progressionStatus?.storesCount ?? game.stores?.length ?? 0} / {progressionStatus?.maxStores ?? 3}. Стоимость открытия:{" "}
            {formatMoney(progressionStatus?.branchOpenCost ?? "3000000")}.
          </div>
          <div className="mt-1 text-[11px] text-[#7b6a54]">
            Общий баланс компании: {formatMoney(game.balance)} (общий для всех точек).
          </div>
          <button
            type="button"
            onClick={onOpenBranch}
            disabled={busy || !progressionStatus?.canOpenBranch}
            className="btn-panel btn-panel--teal mt-3 w-full"
          >
            Открыть филиал за {formatMoney(progressionStatus?.branchOpenCost ?? "3000000")}
          </button>
          {!progressionStatus?.canOpenBranch && (
            <div className="mt-2 text-[11px] text-[#7b6a54]">
              {(progressionStatus?.storesCount ?? 0) >= (progressionStatus?.maxStores ?? 3)
                ? "Достигнут лимит точек."
                : BigInt(game.balance) < BigInt(progressionStatus?.branchOpenCost ?? "3000000")
                  ? "Недостаточно средств на общем балансе."
                  : "Открытие доступно только при выполнении условий."}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="panel-block">
          <div className="text-xs font-bold uppercase tracking-wide text-[#8a765c]">Открыто сейчас</div>
          <ul className="mt-1 list-disc pl-4 text-xs text-[#5d4b34]">
            {(progressionStatus?.unlocked ?? []).map((x: string) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div className="panel-block">
          <div className="text-xs font-bold uppercase tracking-wide text-[#8a765c]">Откроется дальше</div>
          <ul className="mt-1 list-disc pl-4 text-xs text-[#5d4b34]">
            {(progressionStatus?.nextUnlocks ?? []).length ? (
              progressionStatus.nextUnlocks.map((x: string) => <li key={x}>{x}</li>)
            ) : (
              <li>—</li>
            )}
          </ul>
        </div>
      </div>

      <div className="panel-divider" />

      <div>
        <div className="panel-title">Адаптация спроса</div>
        <p className="panel-desc">
          Анализ последних 3 завершённых игровых дней. Коэффициенты влияют на выбор товаров в следующих симуляциях и визитах.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onAnalyzeDemand} disabled={busy} className="btn-panel btn-panel--teal">
            Проанализировать спрос
          </button>
          <button type="button" onClick={onResetDemand} disabled={busy} className="btn-panel btn-panel--ghost">
            Сбросить к 1.0
          </button>
        </div>

        {demandResult && (
          <div className="mt-3 rounded-xl bg-white/70 p-3 text-xs ring-1 ring-[rgba(120,85,35,.14)]">
            <div className="font-bold">{demandResult.applied ? "Анализ применён" : "Анализ не применён"}</div>
            <div className="text-[#6a563b]">{demandResult.reason}</div>
          </div>
        )}

        <div className="mt-3 space-y-1.5">
          {(demandCoeffs.length > 0
            ? demandCoeffs
            : []
          ).map((c: any) => (
            <div key={c.productId} className="flex items-center justify-between gap-2 rounded-xl border border-[rgba(120,85,35,.15)] bg-white/60 px-3 py-2 text-xs">
              <div>
                <div className="font-semibold">{c.productName}</div>
                <div className="text-[#8a765c]">Коэффициент спроса: x{Number(c.demandCoefficient ?? 1).toFixed(2)}</div>
              </div>
              <span
                className={`font-bold ${
                  Number(c.demandCoefficient ?? 1) > 1 ? "text-emerald-700" : Number(c.demandCoefficient ?? 1) < 1 ? "text-amber-700" : "text-[#8a765c]"
                }`}
              >
                {Number(c.demandCoefficient ?? 1) > 1 ? "выше" : Number(c.demandCoefficient ?? 1) < 1 ? "ниже" : "норма"}
              </span>
            </div>
          ))}
          {demandCoeffs.length === 0 && (
            <div className="rounded-xl border border-dashed border-[rgba(120,85,35,.25)] px-3 py-2 text-xs text-[#7b6a54]">
              Пока нет данных анализа — коэффициенты по умолчанию 1.0.
            </div>
          )}
        </div>

        {demandResult?.items?.length > 0 && (
          <div className="mt-3">
            <div className="text-xs font-bold uppercase tracking-wide text-[#8a765c]">Результат последнего анализа</div>
            <div className="mt-2 space-y-2">
              {demandResult.items.map((it: any) => (
                <div key={it.productId} className="rounded-xl bg-white/70 px-3 py-2 text-xs ring-1 ring-[rgba(120,85,35,.12)]">
                  <div className="text-sm font-bold">
                    {it.productName}: {Number(it.previousCoefficient).toFixed(2)} → {Number(it.demandCoefficient).toFixed(2)}
                  </div>
                  <div className="text-[#6a563b]">
                    Продано за окно: {it.soldQtyLastWindow} (ср. {it.avgSoldQty}) {it.ratio !== null ? `• ratio ${it.ratio}` : ""}
                  </div>
                  <div className="text-[#8a765c]">{it.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {demandLogs.length > 0 && (
          <div className="mt-3">
            <div className="text-xs font-bold uppercase tracking-wide text-[#8a765c]">Последние изменения</div>
            <div className="mt-2 space-y-2">
              {demandLogs.slice(0, 5).map((l: any) => (
                <div key={l.id} className="rounded-xl bg-white/70 px-3 py-2 text-xs ring-1 ring-[rgba(120,85,35,.12)]">
                  <div className="font-semibold">
                    {l.product?.name ?? "Товар"}: {Number(l.previousCoefficient).toFixed(2)} → {Number(l.newCoefficient).toFixed(2)}
                  </div>
                  <div className="text-[#6a563b]">{l.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
