export type MoneyKopecks = string; // BigInt serialized as string for JSON safety

export type GameStage = 'KIOSK' | 'STORE' | 'CHAIN';
export type OperationType =
  | 'OPENING_BALANCE'
  | 'INITIAL_STOCK'
  | 'PURCHASE'
  | 'SALE'
  | 'OWNER_WITHDRAWAL'
  | 'OPERATING_EXPENSE'
  | 'AUTOMATION_PURCHASE'
  | 'UNMET_DEMAND';

export type ExpenseCategory = 'RENT' | 'UTILITIES' | 'SALARY' | 'TAXES' | 'MARKETING' | 'OTHER';
export type VisitStatus = 'WAITING' | 'SERVED' | 'PARTIALLY_SERVED' | 'LEFT_UNMET';
