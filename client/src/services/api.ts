import type { AutomationLog, AutomationRule, CustomerVisit, FinanceSummary, Game, InventoryItem, LedgerConsistencyReport, Operation, Product, SimulationResult } from "../types/game";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    cache: "no-store",
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || "Ошибка запроса";
    const err = new Error(msg) as Error & { code?: string; details?: any; status?: number };
    err.code = data?.error?.code;
    err.details = data?.error?.details;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  getGame: () => request<{ game: Game }>("/api/game"),
  resetGame: (gameId: string, name?: string) => request<{ game: Game }>("/api/game/reset", { method: "POST", body: JSON.stringify({ gameId, name }) }),
  advanceDay: (gameId: string, idempotencyKey?: string) =>
    request<{ game: Game; day: number; idempotent: boolean }>("/api/game/advance-day", {
      method: "POST",
      body: JSON.stringify({ gameId }),
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
    }),

  getProducts: () => request<{ products: Product[] }>("/api/products"),
  updateProductPrice: (id: string, sellingPrice: string) =>
    request<{ product: Product }>(`/api/products/${id}`, { method: "PATCH", body: JSON.stringify({ sellingPrice }) }),

  getInventory: (storeId: string, gameId: string) => request<{ inventory: InventoryItem[] }>(`/api/inventory?storeId=${encodeURIComponent(storeId)}&gameId=${encodeURIComponent(gameId)}`),

  nextCustomer: (storeId: string, gameId: string) => request<{ visit: CustomerVisit }>("/api/customers/next", { method: "POST", body: JSON.stringify({ storeId, gameId }) }),
  getVisits: (storeId: string, gameId: string, limit = 20) => request<{ visits: CustomerVisit[] }>(`/api/customers/visits?storeId=${encodeURIComponent(storeId)}&gameId=${encodeURIComponent(gameId)}&limit=${Math.min(100, Math.max(1, Math.floor(limit)))}`),

  purchase: (body: { gameId: string; storeId: string; items: { productId: string; quantity: number; unitCost?: string }[]; supplier?: string }, idempotencyKey?: string) =>
    request<any>("/api/purchases", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  sell: (body: { gameId: string; storeId: string; productId: string; quantity: number; allowPartial: boolean; customerVisitId?: string }, idempotencyKey?: string) =>
    request<any>("/api/sales", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  addExpense: (body: { gameId: string; storeId: string; category: string; amount: string; description?: string }, idempotencyKey?: string) =>
    request<any>("/api/expenses", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  withdraw: (body: { gameId: string; storeId: string; amount: string; description?: string }, idempotencyKey?: string) =>
    request<any>("/api/withdrawals", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  getOperations: (params: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== "") sp.set(k, String(v)); });
    return request<{ items: Operation[]; total: number; page: number; limit: number; pages: number }>(`/api/operations?${sp.toString()}`);
  },

  getFinance: (gameId: string, storeId?: string) => {
    const sp = new URLSearchParams({ gameId });
    if (storeId) sp.set("storeId", storeId);
    return request<FinanceSummary>(`/api/finance?${sp.toString()}`);
  },
  getFinanceConsistency: (gameId: string, storeId?: string) => {
    const sp = new URLSearchParams({ gameId });
    if (storeId) sp.set("storeId", storeId);
    return request<LedgerConsistencyReport>(`/api/finance/consistency?${sp.toString()}`);
  },
  getOperation: (gameId: string, id: string) => {
    const sp = new URLSearchParams({ gameId });
    return request<{ operation: Operation }>(`/api/operations/${encodeURIComponent(id)}?${sp.toString()}`);
  },

  simulate: (body: { gameId: string; storeId: string; days: number; customersPerDay: number; seed?: string | number }, idempotencyKey: string) =>
    request<{ result: SimulationResult }>("/api/simulation/run", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Idempotency-Key": idempotencyKey },
    }),

  getAutomationRules: (storeId: string, gameId: string) =>
    request<{ rules: AutomationRule[] }>(`/api/automation/rules?storeId=${encodeURIComponent(storeId)}&gameId=${encodeURIComponent(gameId)}`),
  upsertAutomationRule: (body: { gameId: string; storeId: string; productId: string; isEnabled: boolean; minimumStock: number; orderQuantity: number }) =>
    request<{ rule: AutomationRule }>("/api/automation/rules", { method: "PUT", body: JSON.stringify(body) }),
  setAutomationRuleEnabled: (ruleId: string, isEnabled: boolean, gameId: string, storeId: string) =>
    request<{ rule: AutomationRule }>(`/api/automation/rules/${encodeURIComponent(ruleId)}/enabled`, { method: "PATCH", body: JSON.stringify({ isEnabled, gameId, storeId }) }),
  getAutomationLogs: (storeId: string, gameId: string, limit = 20) =>
    request<{ logs: AutomationLog[] }>(`/api/automation/logs?storeId=${encodeURIComponent(storeId)}&gameId=${encodeURIComponent(gameId)}&limit=${limit}`),
  getAutomationSettings: (storeId: string, gameId: string) =>
    request<{ settings: { enabled: boolean; reserveBalanceKopecks: string } }>(`/api/automation/settings?storeId=${encodeURIComponent(storeId)}&gameId=${encodeURIComponent(gameId)}`),
  updateAutomationSettings: (body: { gameId: string; storeId: string; enabled?: boolean; reserveBalance?: string; reserveBalanceKopecks?: string }) =>
    request<{ settings: { enabled: boolean; reserveBalanceKopecks: string } }>("/api/automation/settings", { method: "PUT", body: JSON.stringify({ gameId: body.gameId, storeId: body.storeId, enabled: body.enabled, reserveBalanceKopecks: body.reserveBalanceKopecks ?? body.reserveBalance }) }),

  getDemandCoefficients: (storeId: string, gameId: string) =>
    request<{ storeId: string; gameId: string; coefficients: any[]; logs: any[] }>(`/api/adaptation?storeId=${encodeURIComponent(storeId)}&gameId=${encodeURIComponent(gameId)}`),
  analyzeDemand: (body: { gameId: string; storeId: string }) =>
    request<{ result: any }>("/api/adaptation/analyze", { method: "POST", body: JSON.stringify(body) }),
  resetDemand: (body: { gameId: string; storeId: string }) =>
    request<{ ok: boolean; resetCount: number }>("/api/adaptation/reset", { method: "POST", body: JSON.stringify(body) }),

  getProgression: (gameId: string) =>
    request<{ status: any }>(`/api/progression/status?gameId=${encodeURIComponent(gameId)}`),
  upgradeStage: (gameId: string) =>
    request<any>("/api/progression/upgrade", { method: "POST", body: JSON.stringify({ gameId }) }),
  openBranch: (gameId: string, idempotencyKey: string, name?: string) =>
    request<any>("/api/progression/open-branch", {
      method: "POST",
      body: JSON.stringify({ gameId, name }),
      headers: { "Idempotency-Key": idempotencyKey },
    }),
};