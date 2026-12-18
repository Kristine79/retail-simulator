export const ADAPTATION_WINDOW_DAYS = 3;
export const ADAPTATION_MIN_COEFF = 0.8;
export const ADAPTATION_MAX_COEFF = 1.2;

export function clampCoeff(v: number, min = ADAPTATION_MIN_COEFF, max = ADAPTATION_MAX_COEFF) {
  return Math.min(max, Math.max(min, v));
}

export function round2(v: number) {
  return Math.round(v * 100) / 100;
}

export type AdaptationProductInput = {
  productId: string;
  productName: string;
};

export type AdaptationItemResult = {
  productId: string;
  productName: string;
  demandCoefficient: number;
  previousCoefficient: number;
  soldQtyLastWindow: number;
  avgSoldQty: number;
  ratio: number | null;
  reason: string;
  changed: boolean;
};

export type AdaptationAnalysisResult = {
  applied: boolean;
  reason: string;
  window: { fromDay: number; toDay: number; completedDaysRequired: number; completedDays: number };
  items: AdaptationItemResult[];
};

export function computeAdaptationAnalysis(input: {
  products: AdaptationProductInput[];
  soldByProduct: Record<string, number>;
  previousCoefficients: Record<string, number | undefined>;
  completedDays: number;
  windowDays?: number;
}): AdaptationAnalysisResult {
  const windowDays = input.windowDays ?? ADAPTATION_WINDOW_DAYS;
  const completedDays = input.completedDays;
  const windowToDay = completedDays - 1;
  const windowFromDay = completedDays - windowDays;
  const products = input.products;

  if (completedDays < windowDays) {
    return {
      applied: false,
      reason: `Недостаточно данных: завершено дней ${completedDays} из ${windowDays}. Анализ доступен после ${windowDays} завершённых игровых дней.`,
      window: { fromDay: windowFromDay, toDay: windowToDay, completedDaysRequired: windowDays, completedDays },
      items: products.map((p) => {
        const prev = input.previousCoefficients[p.productId] ?? 1.0;
        return {
          productId: p.productId,
          productName: p.productName,
          demandCoefficient: prev,
          previousCoefficient: prev,
          soldQtyLastWindow: 0,
          avgSoldQty: 0,
          ratio: null,
          reason: "Недостаточно данных (мало завершённых дней)",
          changed: false,
        };
      }),
    };
  }

  const soldByProduct = input.soldByProduct;
  const totalSold = products.reduce((sum, p) => sum + (soldByProduct[p.productId] ?? 0), 0);
  if (totalSold === 0) {
    return {
      applied: false,
      reason: `Недостаточно данных: за последние ${windowDays} завершённых дня (дни ${windowFromDay}-${windowToDay}) нет продаж.`,
      window: { fromDay: windowFromDay, toDay: windowToDay, completedDaysRequired: windowDays, completedDays },
      items: products.map((p) => {
        const prev = input.previousCoefficients[p.productId] ?? 1.0;
        return {
          productId: p.productId,
          productName: p.productName,
          demandCoefficient: prev,
          previousCoefficient: prev,
          soldQtyLastWindow: 0,
          avgSoldQty: 0,
          ratio: null,
          reason: "Нет продаж за окно анализа",
          changed: false,
        };
      }),
    };
  }

  const avgSoldQty = totalSold / Math.max(1, products.length);
  const items: AdaptationItemResult[] = products.map((p) => {
    const soldQty = soldByProduct[p.productId] ?? 0;
    const ratio = avgSoldQty > 0 ? soldQty / avgSoldQty : null;

    let newCoefficient = 1.0;
    let reason = "Спрос на обычном уровне";
    if (ratio !== null) {
      if (ratio >= 1.2) {
        newCoefficient = 1.1;
        reason = "Спрос выше обычного (продаж больше среднего)";
      } else if (ratio <= 0.8) {
        newCoefficient = 0.9;
        reason = "Спрос ниже обычного (продаж меньше среднего)";
      } else {
        newCoefficient = 1.0;
        reason = "Спрос около среднего";
      }
      if (soldQty === 0) reason = "Продаж не было за окно анализа";
    }
    newCoefficient = round2(clampCoeff(newCoefficient));

    const previousCoefficient = input.previousCoefficients[p.productId] ?? 1.0;
    const changed = Math.abs(previousCoefficient - newCoefficient) > 0.001;

    return {
      productId: p.productId,
      productName: p.productName,
      demandCoefficient: newCoefficient,
      previousCoefficient,
      soldQtyLastWindow: soldQty,
      avgSoldQty: round2(avgSoldQty),
      ratio: ratio === null ? null : round2(ratio),
      reason,
      changed,
    };
  });

  return {
    applied: true,
    reason: `Анализ выполнен по последним ${windowDays} завершённым дням (дни ${windowFromDay}-${windowToDay}).`,
    window: { fromDay: windowFromDay, toDay: windowToDay, completedDaysRequired: windowDays, completedDays },
    items,
  };
}
