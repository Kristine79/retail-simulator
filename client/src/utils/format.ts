export function formatMoney(kopecks: string | number | bigint): string {
  const value = typeof kopecks === "bigint" ? kopecks : BigInt(String(kopecks));
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  const rub = abs / 100n;
  const kop = (abs % 100n).toString().padStart(2, "0");
  return `${sign}${rub.toLocaleString("ru-RU")}.${kop} ₽`;
}

export function toKopecks(rubles: string): string {
  const normalized = rubles.replace(",", ".").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new Error("Введите сумму в формате 123 или 123.45");
  const [r, k = ""] = normalized.split(".");
  return (BigInt(r) * 100n + BigInt((k + "00").slice(0, 2))).toString();
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("ru-RU");
}

export const opTypeLabels: Record<string, string> = {
  OPENING_BALANCE: "Начальный баланс",
  INITIAL_STOCK: "Начальный остаток",
  PURCHASE: "Закупка",
  SALE: "Продажа",
  OWNER_WITHDRAWAL: "Изъятие владельца",
  OPERATING_EXPENSE: "Операционный расход",
  AUTOMATION_PURCHASE: "Автозакупка",
  UNMET_DEMAND: "Упущенный спрос",
  SYSTEM: "Системная",
};

export const expenseLabels: Record<string, string> = {
  RENT: "Аренда",
  UTILITIES: "Коммунальные",
  SALARY: "Зарплата",
  TAXES: "Налоги",
  MARKETING: "Маркетинг",
  OTHER: "Другое",
};

const stageNames: Record<string, string> = {
  KIOSK: "Ларёк",
  STORE: "Магазин",
  CHAIN: "Торговая сеть",
};

export function localizeOperationDescription(description: string): string {
  if (!description) return description;
  return description.replace(/Переход уровня:\s*([A-Z_]+)\s*->\s*([A-Z_]+)/g, (_m, from: string, to: string) => {
    const fromLabel = stageNames[from] ?? from;
    const toLabel = stageNames[to] ?? to;
    return `Переход уровня: ${fromLabel} → ${toLabel}`;
  });
}

export function amountToneClass(type: string, amount: string | number | bigint): string {
  const value = typeof amount === "bigint" ? amount : BigInt(String(amount || "0"));
  if (value === 0n) return "amount-neutral";
  if (type === "SALE") return "amount-positive";
  if (type === "PURCHASE" || type === "OPERATING_EXPENSE" || type === "OWNER_WITHDRAWAL" || type === "AUTOMATION_PURCHASE") return "amount-negative";
  if (type === "OPENING_BALANCE" || type === "INITIAL_STOCK") return "amount-neutral";
  // Fallback: infer by sign
  return value < 0n ? "amount-negative" : "amount-positive";
}

export function formatSignedMoney(kopecks: string | number | bigint, type: string): string {
  const value = typeof kopecks === "bigint" ? kopecks : BigInt(String(kopecks || "0"));
  const abs = formatMoney(value < 0n ? -value : value);
  if (value === 0n) return formatMoney(0n);
  if (type === "SALE") return `+${abs}`;
  if (type === "PURCHASE" || type === "OPERATING_EXPENSE" || type === "OWNER_WITHDRAWAL" || type === "AUTOMATION_PURCHASE") return `-${abs}`;
  if (value < 0n) return `-${abs}`;
  return `+${abs}`;
}
