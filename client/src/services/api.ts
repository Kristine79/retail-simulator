import type { CustomerVisit, FinanceSummary, Game, InventoryItem, Operation, Product } from "../types/game";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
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

  getInventory: (storeId: string) => request<{ inventory: InventoryItem[] }>(`/api/inventory?storeId=${encodeURIComponent(storeId)}`),

  nextCustomer: (storeId: string) => request<{ visit: CustomerVisit }>("/api/customers/next", { method: "POST", body: JSON.stringify({ storeId }) }),
  getVisits: (storeId: string) => request<{ visits: CustomerVisit[] }>(`/api/customers/visits?storeId=${encodeURIComponent(storeId)}&limit=10`),

  purchase: (body: { storeId: string; items: { productId: string; quantity: number; unitCost?: string }[]; supplier?: string }, idempotencyKey?: string) =>
    request<any>("/api/purchases", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  sell: (body: { storeId: string; productId: string; quantity: number; allowPartial: boolean; customerVisitId?: string }, idempotencyKey?: string) =>
    request<any>("/api/sales", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  addExpense: (body: { storeId: string; category: string; amount: string; description?: string }, idempotencyKey?: string) =>
    request<any>("/api/expenses", { method: "POST", body: JSON.stringify(body), headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} }),

  withdraw: (body: { storeId: string; amount: string; description?: string }, idempotencyKey?: string) =>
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
};
