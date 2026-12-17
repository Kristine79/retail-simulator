import { z } from "zod";
import { AppError } from "../middleware/error-handler.js";

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Некорректные данные запроса", result.error.flatten());
  }
  return result.data;
}

const moneyString = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => String(v));
const positiveMoney = z.union([z.string().regex(/^[1-9]\d*$/), z.number().int().positive()]).transform((v) => String(v));

export const createPurchaseSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
  supplier: z.string().min(1).optional(),
  idempotencyKey: z.string().min(1).optional(),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().int().positive(),
    unitCost: moneyString.optional(),
  })).min(1),
});

export const createSaleSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
  customerVisitId: z.string().min(1).optional(),
  allowPartial: z.boolean().optional(),
  idempotencyKey: z.string().min(1).optional(),
});

export const createExpenseSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1).optional(),
  category: z.enum(["RENT", "UTILITIES", "SALARY", "TAXES", "MARKETING", "OTHER"]),
  amount: positiveMoney,
  description: z.string().max(500).optional(),
  idempotencyKey: z.string().min(1).optional(),
});

export const createWithdrawalSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1).optional(),
  amount: positiveMoney,
  description: z.string().max(500).optional(),
  idempotencyKey: z.string().min(1).optional(),
});

export const simulateSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
  days: z.number().int().min(1).max(30),
  customersPerDay: z.number().int().min(1).max(50),
  seed: z.union([z.string().min(1).max(64), z.number().int()]).optional(),
  idempotencyKey: z.string().min(1),
});

export const upsertAutomationRuleSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
  productId: z.string().min(1),
  isEnabled: z.boolean(),
  minimumStock: z.number().int().min(0),
  orderQuantity: z.number().int().positive(),
});

export const setAutomationRuleEnabledSchema = z.object({
  isEnabled: z.boolean(),
});


export const analyzeDemandSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
});

export const resetDemandSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
});


export const upgradeStageSchema = z.object({
  gameId: z.string().min(1),
});


export const openBranchSchema = z.object({
  gameId: z.string().min(1),
  name: z.string().trim().min(1).max(80).optional(),
  idempotencyKey: z.string().trim().min(1).max(200),
});


export const updateProductPriceSchema = z.object({
  sellingPrice: positiveMoney,
});

const isoDatePattern = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= daysInMonth;
}

const isoDateQuerySchema = z.string().trim().min(1).refine(
  (value) => isoDatePattern.test(value) && isValidCalendarDate(value) && !Number.isNaN(Date.parse(value)),
  { message: "Ожидается корректная дата в формате ISO 8601" },
);

const dateRangeQuerySchema = z.object({
  from: isoDateQuerySchema.optional(),
  to: isoDateQuerySchema.optional(),
});

export interface ParsedDateRange {
  from?: Date;
  to?: Date;
}

export function parseDateRange(params: { from?: string; to?: string }): ParsedDateRange {
  const result = dateRangeQuerySchema.safeParse({
    from: params.from?.trim() || undefined,
    to: params.to?.trim() || undefined,
  });
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Некорректные параметры даты", result.error.flatten());
  }
  return {
    ...(result.data.from ? { from: new Date(result.data.from) } : {}),
    ...(result.data.to ? { to: new Date(result.data.to) } : {}),
  };
}
