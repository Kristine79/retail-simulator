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

export interface SimulationResult {
  runKey: string;
  gameId: string;
  storeId: string;
  startDay: number;
  endDay: number;
  daysSimulated: number;
  customersPerDay: number;
  seed: string | number | null;
  totalVisits: number;
  servedVisits: number;
  partiallyServedVisits: number;
  unmetVisits: number;
  salesOperations: number;
  unmetDemandOperations: number;
  totalRevenue: Money;
  totalUnmetDemandQty: number;
  finalBalance: Money;
  idempotent: boolean;
}

export interface AutomationRule {
  id: string;
  storeId: string;
  productId: string;
  isEnabled: boolean;
  minimumStock: number;
  orderQuantity: number;
  product?: Product;
  logs?: AutomationLog[];
}

export interface AutomationLog {
  id: string;
  ruleId: string;
  operationId?: string | null;
  status: "SUCCESS" | "FAILED" | "SKIPPED";
  message: string;
  metadata?: any;
  createdAt: string;
  rule?: AutomationRule;
  operation?: Operation | null;
}


export interface DemandCoefficient {
  productId: string;
  productName: string;
  demandCoefficient: number;
  baseCoefficient?: number;
  observationsCount?: number;
  updatedAt?: string | null;
}

export interface AdaptationLogEntry {
  id: string;
  gameId: string;
  storeId: string;
  productId: string;
  previousCoefficient: number;
  newCoefficient: number;
  reason: string;
  metadata?: any;
  createdAt: string;
  product?: { id: string; name: string };
}

export interface DemandAnalysisResult {
  applied: boolean;
  reason: string;
  window: { fromDay: number; toDay: number; completedDaysRequired: number; completedDays: number };
  items: Array<{
    productId: string;
    productName: string;
    demandCoefficient: number;
    previousCoefficient: number;
    soldQtyLastWindow: number;
    avgSoldQty: number;
    ratio: number | null;
    reason: string;
    changed: boolean;
  }>;
}
