export type Money = string; // kopecks as string

export interface Store {
  id: string;
  gameId: string;
  name: string;
  type: string;
  stage: string;
}

export interface Game {
  id: string;
  name: string;
  currentStage: string;
  currentDay: number;
  balance: Money;
  initialBalance: Money;
  stores: Store[];
}

export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  purchasePrice: Money;
  sellingPrice: Money;
  isActive: boolean;
}

export interface InventoryItem {
  id: string;
  storeId: string;
  productId: string;
  quantity: number;
  averageCost: Money;
  product: Product;
}

export interface Customer {
  id: string;
  name: string;
  archetype: string;
  avatar: string;
}

export interface CustomerVisit {
  id: string;
  storeId: string;
  customerId: string;
  productId: string;
  requestedQty: number;
  servedQty: number;
  unmetQty: number;
  status: "WAITING" | "SERVED" | "PARTIALLY_SERVED" | "LEFT_UNMET";
  note: string;
  createdAt: string;
  customer: Customer;
  product: Product;
}

export interface Operation {
  id: string;
  type: string;
  amount: Money;
  balanceBefore: Money;
  balanceAfter: Money;
  description: string;
  metadata?: any;
  gameDay?: number | null;
  createdAt: string;
  store?: { id: string; name: string } | null;
  sale?: any;
  purchase?: any;
  expense?: any;
  ownerWithdrawal?: any;
}

export interface FinanceSummary {
  metrics: {
    revenue: Money;
    cogs: Money;
    grossProfit: Money;
    operatingExpenses: Money;
    netProfit: Money;
    purchasesTotal: Money;
    withdrawalsTotal: Money;
    currentBalance: Money;
    initialBalance: Money;
    salesCount: number;
    purchasesCount: number;
  };
  reconciliation: {
    openingBalance: Money;
    ledgerRevenue: Money;
    ledgerPurchases: Money;
    ledgerExpenses: Money;
    ledgerWithdrawals: Money;
    expectedBalance: Money;
    actualBalance: Money;
    matches: boolean;
    formula: string;
  };
}
