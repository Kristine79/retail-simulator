import { describe, expect, it } from "vitest";
import { calcWac, multiplyMoney, parseMoneyToKopecks, formatRub } from "../src/utils/money.js";

describe("money utils", () => {
  it("parses kopecks from string/number/bigint", () => {
    expect(parseMoneyToKopecks("1500")).toBe(1500n);
    expect(parseMoneyToKopecks(1500)).toBe(1500n);
    expect(parseMoneyToKopecks(1500n)).toBe(1500n);
  });

  it("multiplies money by integer quantity", () => {
    expect(multiplyMoney(2500n, 3)).toBe(7500n);
  });

  it("calculates weighted average cost", () => {
    // old: 10 pcs @ 100, new: 10 pcs @ 200 => avg 150
    expect(calcWac(10, 100n, 10, 200n)).toBe(150n);
  });

  it("formats rubles", () => {
    expect(formatRub(12345n)).toBe("123.45");
    expect(formatRub(-50n)).toBe("-0.50");
  });
});
