// Money is stored as integer kopecks in BIGINT.
// API/JSON uses string to avoid JS number precision loss for large values.

export function toMoneyString(value: bigint): string {
  return value.toString();
}

export function parseMoneyToKopecks(input: string | number | bigint): bigint {
  if (typeof input === "bigint") return input;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || !Number.isInteger(input)) {
      throw new Error("Money amount must be an integer number of kopecks");
    }
    return BigInt(input);
  }
  const trimmed = input.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error("Money amount must be an integer string in kopecks");
  }
  return BigInt(trimmed);
}

export function formatRub(kopecks: bigint): string {
  const sign = kopecks < 0n ? "-" : "";
  const abs = kopecks < 0n ? -kopecks : kopecks;
  const rub = abs / 100n;
  const kop = abs % 100n;
  return `${sign}${rub}.${kop.toString().padStart(2, "0")}`;
}

export function multiplyMoney(unitKopecks: bigint, quantity: number): bigint {
  if (!Number.isInteger(quantity)) throw new Error("Quantity must be integer");
  return unitKopecks * BigInt(quantity);
}

export function calcWac(
  oldQty: number,
  oldAvgCost: bigint,
  newQty: number,
  newUnitCost: bigint,
): bigint {
  const totalQty = oldQty + newQty;
  if (totalQty <= 0) return 0n;
  const oldTotal = oldAvgCost * BigInt(oldQty);
  const newTotal = newUnitCost * BigInt(newQty);
  const sum = oldTotal + newTotal;
  // Half-up rounding to nearest kopeck
  return (sum + BigInt(totalQty) / 2n) / BigInt(totalQty);
}
