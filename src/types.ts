export type CropType = "perennial" | "seasonal" | "overhead";
export type CropStatus = "active" | "harvested" | "closed";
export type PayType = "daily" | "monthly";
export type AttendanceCode = "P" | "H" | "A" | "OT" | "DB";
export type SettlementKind = "daily" | "monthly";
export type SettlementStatus = "due" | "partial" | "paid" | "cancelled";
export type FertStatus = "Planned" | "Done" | "Skipped";
export type PaymentMode = "Cash" | "UPI" | "Bank Transfer" | "Cheque";
export type LoanDeductionMode = "manual" | "installment";
export type LoanStatus = "active" | "closed";
export type OperationalStatus = "active" | "maintenance" | "inactive";

export type CropActivityType =
  | "Land preparation"
  | "Planting & gap filling"
  | "Irrigation"
  | "Fertigation"
  | "Fertilizer application"
  | "Pesticide / plant protection"
  | "Intercultural operation"
  | "Labour activity"
  | "Harvesting"
  | "Other cultivation expense";

export interface FarmBlock {
  id: string;
  name: string;
  location: string;
  totalAreaAcres: number;
  soilType: string;
  irrigationDetails: string;
  waterSource: string;
  description: string;
  status: OperationalStatus;
}

export interface GateValve {
  id: string;
  valveNumber: string;
  blockId: string;
  blockNameSnapshot: string;
  areaServedAcres?: number;
  size: string;
  valveType: string;
  waterSource: string;
  irrigationZone: string;
  locationDescription: string;
  status: OperationalStatus;
  notes: string;
}

export interface Crop {
  id: string;
  name: string;
  variety?: string;
  category?: string;
  type: CropType;
  block: string;
  blockId?: string;
  blockIds?: string[];
  valveIds?: string[];
  areaAcres: number;
  durationDays?: number;
  growthStages?: string[];
  startDate: string;
  plannedHarvestDate?: string;
  expectedYield?: number;
  expectedYieldUnit?: string;
  status: CropStatus;
  notes?: string;
  isProtected?: boolean;
}

export interface CultivationCycle {
  id: string;
  cropId: string;
  cropNameSnapshot: string;
  variety: string;
  cycleName: string;
  blockId?: string;
  blockNameSnapshot: string;
  areaAcres: number;
  plantingDate: string;
  plantingDetails: string;
  expectedHarvestDate?: string;
  actualHarvestDate?: string;
  expectedYield?: number;
  actualYield?: number;
  yieldUnit: string;
  currentStage: string;
  status: CropStatus;
  notes: string;
}

export interface CropActivity {
  id: string;
  date: string;
  cycleId: string;
  cycleNameSnapshot: string;
  cropId: string;
  cropNameSnapshot: string;
  blockId?: string;
  blockNameSnapshot: string;
  valveId?: string;
  valveNumberSnapshot?: string;
  activityType: CropActivityType;
  description: string;
  quantity?: number;
  unit?: string;
  cost: number;
  paymentMode: PaymentMode;
  linkedExpenseId?: string;
  notes: string;
}

export interface CropIssue {
  id: string;
  date: string;
  cycleId?: string;
  cropNameSnapshot: string;
  issueType: string;
  severity: "Low" | "Medium" | "High";
  description: string;
  remedy: string;
  cost: number;
  status: "open" | "resolved";
}

export interface FertPlanItem {
  id: string;
  cropId: string;
  cropNameSnapshot: string;
  cycleId?: string;
  plannedDate: string;
  product: string;
  quantity: number;
  unit: string;
  method: string;
  estimatedCost: number;
  status: FertStatus;
  doneDate?: string;
  actualCost?: number;
  linkedExpenseId?: string;
}

export interface MasterItem {
  id: string;
  name: string;
  active: boolean;
}

export interface Expense {
  id: string;
  date: string;
  cropId: string;
  cropNameSnapshot: string;
  cycleId?: string;
  categoryId: string;
  categoryNameSnapshot: string;
  amount: number;
  paymentMode: PaymentMode;
  notes: string;
}

export interface Revenue {
  id: string;
  date: string;
  cropId: string;
  cropNameSnapshot: string;
  cycleId?: string;
  buyerId: string;
  buyerNameSnapshot: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  amountReceived: number;
}

export interface Employee {
  id: string;
  name: string;
  phone: string;
  role: string;
  payType: PayType;
  dailyWage: number;
  monthlySalary: number;
  joiningDate: string;
  lastWorkingDay?: string;
  active: boolean;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeNameSnapshot: string;
  cropId: string;
  cropNameSnapshot: string;
  date: string;
  code: AttendanceCode;
  multiplier: number;
  lockedWage: number;
  settlementId?: string;
}

export interface AdvanceRecord {
  id: string;
  employeeId: string;
  employeeNameSnapshot: string;
  date: string;
  amount: number;
  remainingBalance: number;
  notes: string;
}

export interface AdvanceAllocation {
  id: string;
  settlementId: string;
  advanceId: string;
  amountRecovered: number;
}

export interface EmployeeLoan {
  id: string;
  employeeId: string;
  employeeNameSnapshot: string;
  date: string;
  principalAmount: number;
  remainingBalance: number;
  deductionMode: LoanDeductionMode;
  installmentAmount: number;
  tenureMonths?: number;
  paymentMode: PaymentMode;
  status: LoanStatus;
  notes: string;
}

export interface LoanRepayment {
  id: string;
  loanId: string;
  employeeId: string;
  employeeNameSnapshot: string;
  date: string;
  amount: number;
  source: "payroll" | "direct";
  settlementId?: string;
  periodLabel?: string;
  paymentMode?: PaymentMode;
  balanceAfter: number;
  notes: string;
}

export interface Settlement {
  id: string;
  employeeId: string;
  employeeNameSnapshot: string;
  kind: SettlementKind;
  periodLabel: string;
  fromDate: string;
  toDate: string;
  grossAmount: number;
  advanceDeducted: number;
  loanDeducted: number;
  otherDeductions?: number;
  netAmount: number;
  amountPaid?: number;
  status: SettlementStatus;
  paidDate?: string;
  paidMode?: PaymentMode;
}

export interface BalanceSheetOpening {
  fixedAssets: number;
  otherLiabilities: number;
  loans: number;
  ownerCapital: number;
}

export interface HomeExpense {
  id: string;
  date: string;
  categoryId: string;
  categoryNameSnapshot: string;
  amount: number;
  paymentMode: PaymentMode;
  notes: string;
}

export interface AppSettings {
  businessName: string;
  lastBackupAt?: string;
  schemaVersion: number;
  geminiApiKey?: string;
  geminiModel?: string;
  lastPaymentMode?: PaymentMode;
}
export interface QuickTemplate {
  id: string;
  name: string;
  kind: "expense" | "revenue";
  cropId: string;
  categoryId?: string;
  buyerId?: string;
  defaultAmount: number;
  paymentMode: PaymentMode;
  notes: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: "Fertilizer" | "Seeds" | "Pesticide" | "Fuel" | "Other";
  unit: string;
  currentStock: number;
  reorderLevel: number;
  unitCost: number;
  notes: string;
}

export interface InventoryMovement {
  id: string;
  itemId: string;
  itemNameSnapshot: string;
  date: string;
  type: "purchase" | "usage";
  quantity: number;
  unitCost: number;
  cropId?: string;
  cropNameSnapshot?: string;
  notes: string;
}

export interface CropBudget {
  id: string;
  cropId: string;
  cropNameSnapshot: string;
  inputsBudget: number;
  labourBudget: number;
  machineryBudget: number;
  notes: string;
}

export interface EquipmentItem {
  id: string;
  name: string;
  category: string;
  hoursOrKm: number;
  serviceIntervalHours: number;
  lastServiceDate: string;
  nextServiceDate: string;
  status: OperationalStatus;
  notes: string;
}

export interface MaintenanceLog {
  id: string;
  equipmentId: string;
  equipmentNameSnapshot: string;
  date: string;
  workDone: string;
  cost: number;
  hoursAtService: number;
  paymentMode: PaymentMode;
  linkedExpenseId?: string;
  notes: string;
}


export interface CropPhoto {
  id: string;
  cropId: string;
  date: string;
  dataUrl: string;
  notes: string;
  fileSizeBytes: number;
}

export interface CropSubsidy {
  id: string;
  cropId: string;
  date: string;
  scheme: string;
  kind: "cash" | "input";
  amount: number;
  itemName?: string;
  marketCost?: number;
  subsidisedCost?: number;
  notes: string;
}

export interface ErpDatabase {
  blocks: FarmBlock[];
  gateValves: GateValve[];
  crops: Crop[];
  cropPhotos: CropPhoto[];
  cropSubsidies: CropSubsidy[];
  cultivationCycles: CultivationCycle[];
  cropActivities: CropActivity[];
  cropIssues: CropIssue[];
  fertPlan: FertPlanItem[];
  expCats: MasterItem[];
  buyers: MasterItem[];
  expenses: Expense[];
  revenues: Revenue[];
  employees: Employee[];
  attendance: AttendanceRecord[];
  advances: AdvanceRecord[];
  advAlloc: AdvanceAllocation[];
  employeeLoans: EmployeeLoan[];
  loanRepayments: LoanRepayment[];
  settlements: Settlement[];
  bsOpening: BalanceSheetOpening;
  homeCats: MasterItem[];
  homeExpenses: HomeExpense[];
  quickTemplates: QuickTemplate[];
  inventory: InventoryItem[];
  inventoryMovements: InventoryMovement[];
  cropBudgets: CropBudget[];
  equipment: EquipmentItem[];
  maintenanceLogs: MaintenanceLog[];
  settings: AppSettings;
}
