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
