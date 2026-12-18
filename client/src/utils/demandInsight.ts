import type { DemandAnalysisResult, DemandCoefficient, DemandStatus } from "../types/game";

export interface DemandInsight {
  popularName: string | null;
  soldQty: number | null;
  hasSalesInWindow: boolean;
  hasRealSales: boolean;
  hasEnoughDaysForAdaptation: boolean;
  changePct: number | null;
  changePeriodDays: number | null;
  hasCoeffChange: boolean;
  hasAnalysis: boolean;
  trendCoeff?: number;
}

export function computeDemandInsight(input: {
  demandResult: DemandAnalysisResult | null;
  demandCoeffs: DemandCoefficient[];
  demandStatus: DemandStatus | null;
  salesCount: number;
  currentDay: number;
}): DemandInsight {
  const { demandResult, demandCoeffs, demandStatus, salesCount, currentDay } = input;
  const items = demandResult?.items ?? [];
  const coeffs = demandCoeffs
    .map((c) => ({ name: c.productName, coeff: Number(c.demandCoefficient ?? 1) }))
    .filter((c) => Number.isFinite(c.coeff));

  // Real sales fact: prefer store-scoped demand status (from demand endpoint), fallback to finance salesCount.
  // This does NOT rely on AdaptationParameter existence.
  const hasRealSales = demandStatus?.hasSales ?? salesCount > 0;
  const totalSalesCount = demandStatus?.totalSalesCount ?? salesCount;
  void totalSalesCount; // factual store-scoped count; UI may show it, logic only needs hasRealSales
  const completedDays = demandStatus?.completedDays ?? (currentDay ?? 0);
  const completedDaysRequired = demandStatus?.completedDaysRequired ?? 3;
  const hasEnoughDaysForAdaptation = completedDays >= completedDaysRequired;

  // Popular product: only from real sales in the analyzed window (same store data).
  if (items.length > 0) {
    const bySold = [...items].sort(
      (a, b) => (b.soldQtyLastWindow - a.soldQtyLastWindow) || (Number(b.demandCoefficient) - Number(a.demandCoefficient))
    );
    const hasSalesInWindow = bySold.some((it) => (it.soldQtyLastWindow ?? 0) > 0);
    const popular = hasSalesInWindow ? bySold[0] : null;

    // Change: coefficient adaptation delta (real calculated coefficient), not sales growth.
    const changeSource = [...items]
      .sort((a, b) => Math.abs(Number(b.demandCoefficient) - Number(b.previousCoefficient)) - Math.abs(Number(a.demandCoefficient) - Number(a.previousCoefficient)))
      .find((it) => {
        const prev = Number(it.previousCoefficient);
        const next = Number(it.demandCoefficient);
        return Number.isFinite(prev) && Number.isFinite(next) && prev > 0 && Math.abs(next - prev) > 0.0001;
      });

    const prev = changeSource ? Number(changeSource.previousCoefficient) : NaN;
    const next = changeSource ? Number(changeSource.demandCoefficient) : NaN;
    const hasCoeffChange = !!changeSource && Number.isFinite(prev) && Number.isFinite(next) && prev > 0 && Math.abs(next - prev) > 0.0001;
    const changePct = hasCoeffChange ? ((next - prev) / prev) * 100 : null;
    const periodDays = demandResult?.window
      ? Math.max(0, (demandResult.window.toDay - demandResult.window.fromDay + 1))
      : null;

    return {
      popularName: popular?.productName ?? null,
      soldQty: popular?.soldQtyLastWindow ?? null,
      hasSalesInWindow,
      hasRealSales,
      hasEnoughDaysForAdaptation,
      changePct,
      changePeriodDays: hasCoeffChange ? periodDays : null,
      hasCoeffChange,
      hasAnalysis: true,
    };
  }

  // Fallback when there is no analysis result yet: show real high-demand trend from coefficients (no fake %).
  const trending = [...coeffs].sort((a, b) => b.coeff - a.coeff)[0];
  if (trending && trending.coeff > 1.0001) {
    return {
      popularName: trending.name,
      soldQty: null,
      hasSalesInWindow: false,
      hasRealSales,
      hasEnoughDaysForAdaptation,
      changePct: null,
      changePeriodDays: null,
      hasCoeffChange: false,
      hasAnalysis: false,
      trendCoeff: trending.coeff,
    };
  }

  return {
    popularName: null,
    soldQty: null,
    hasSalesInWindow: false,
    hasRealSales,
    hasEnoughDaysForAdaptation,
    changePct: null,
    changePeriodDays: null,
    hasCoeffChange: false,
    hasAnalysis: false,
  };
}
