import {
  AttendanceCode,
  Crop,
  CropActivity,
  CropActivityType,
  CultivationCycle,
  Employee,
  EmployeeLoan,
  ErpDatabase,
  FarmBlock,
  GateValve,
  FertPlanItem,
  HomeExpense,
  LoanDeductionMode,
  LoanRepayment,
  MasterItem,
  PaymentMode,
  Settlement,
} from "./types";

export const SCHEMA_VERSION = 2;

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatIndianNumber(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatINR(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? "-" : "";
  return `${sign}₹${formatIndianNumber(Math.abs(safe), decimals)}`;
}

export function getFinancialYearLabel(dateStr = todayIso()): string {
  const [yStr, mStr] = dateStr.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const startYear = month >= 4 ? year : year - 1;
  return `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function daysUntilDate(targetDateStr?: string): number | null {
  if (!targetDateStr) return null;
  const target = new Date(`${targetDateStr}T00:00:00`).getTime();
  const now = new Date(`${todayIso()}T00:00:00`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

export function attendanceCodeToMultiplier(code: AttendanceCode): number {
  switch (code) {
    case "A":
      return 0;
    case "H":
      return 0.5;
    case "P":
      return 1;
    case "OT":
      return 1.5;
    case "DB":
      return 2;
  }
}

export function createInitialDatabase(businessName = "NSN Farms"): ErpDatabase {
  const generalOverheadId = "crop_overhead_general";
  return {
    blocks: [
      {
        id: "blk_general",
        name: "Main Farm Block",
        location: "Nanjappagoundenpudur / Punjaikalamangalam",
        totalAreaAcres: 12,
        soilType: "Red Loam / Alluvial",
        irrigationDetails: "Jain Drip + Kalingarayan Canal / Open Well",
        waterSource: "Well & Canal",
        description: "Primary farm block",
        status: "active",
      },
    ],
    gateValves: [],
    cultivationCycles: [],
    cropActivities: [],
    cropIssues: [],
    cropPhotos: [],
    cropSubsidies: [],
    crops: [
      {
        id: generalOverheadId,
        name: "General Farm Overhead",
        type: "overhead",
        block: "Farm-wide",
        areaAcres: 0,
        startDate: todayIso(),
        status: "active",
        isProtected: true,
      },
    ],
    fertPlan: [],
    expCats: [
      { id: "cat_fert", name: "Fertilizer", active: true },
      { id: "cat_seed", name: "Seeds & Saplings", active: true },
      { id: "cat_prot", name: "Crop Protection", active: true },
      { id: "cat_fuel", name: "Fuel & Machinery", active: true },
      { id: "cat_irr", name: "Irrigation & Power", active: true },
      { id: "cat_misc", name: "Misc Farm Expense", active: true },
    ],
    buyers: [
      { id: "buyer_local", name: "Local Mandi / Direct Buyer", active: true },
    ],
    expenses: [],
    revenues: [],
    employees: [],
    attendance: [],
    advances: [],
    advAlloc: [],
    employeeLoans: [],
    loanRepayments: [],
    settlements: [],
    bsOpening: {
      fixedAssets: 0,
      otherLiabilities: 0,
      loans: 0,
      ownerCapital: 0,
    },
    homeCats: [
      { id: "hcat_groc", name: "Grocery", active: true },
      { id: "hcat_petrol", name: "Petrol & Diesel", active: true },
      { id: "hcat_util", name: "Utilities & Home", active: true },
      { id: "hcat_travel", name: "Travel & Dining", active: true },
    ],
    homeExpenses: [],
    quickTemplates: [
      {
        id: "qt_diesel",
        name: "Tractor Diesel",
        kind: "expense",
        cropId: "crop_overhead_general",
        categoryId: "cat_fuel",
        defaultAmount: 2500,
        paymentMode: "UPI",
        notes: "Tractor diesel refill",
      },
      {
        id: "qt_fert",
        name: "Drip Fertigation Dose",
        kind: "expense",
        cropId: "crop_overhead_general",
        categoryId: "cat_fert",
        defaultAmount: 3500,
        paymentMode: "UPI",
        notes: "Water-soluble fertilizer dose",
      },
      {
        id: "qt_transport",
        name: "Harvest Loading & Transport",
        kind: "expense",
        cropId: "crop_overhead_general",
        categoryId: "cat_misc",
        defaultAmount: 1800,
        paymentMode: "Cash",
        notes: "Mandi transport & loading charges",
      },
    ],
    inventory: [],
    inventoryMovements: [],
    cropBudgets: [],
    equipment: [],
    maintenanceLogs: [],
    settings: {
      businessName,
      schemaVersion: SCHEMA_VERSION,
      geminiModel: "gemini-3.5-flash-lite",
      lastPaymentMode: "UPI",
    },
  };
}

export function migrateDatabase(raw: Partial<ErpDatabase>): ErpDatabase {
  const base = createInitialDatabase(raw.settings?.businessName || "NSN Farms");
  const normalizedSettlements: Settlement[] = (raw.settlements ?? []).map((s) => {
    const loanDeducted = s.loanDeducted ?? 0;
    const netAmount =
      typeof s.netAmount === "number"
        ? s.netAmount
        : Math.max(0, s.grossAmount - (s.advanceDeducted ?? 0) - loanDeducted);
    return {
      ...s,
      advanceDeducted: s.advanceDeducted ?? 0,
      loanDeducted,
      netAmount,
    };
  });

  const merged: ErpDatabase = {
    ...base,
    ...raw,
    blocks: raw.blocks && raw.blocks.length > 0 ? raw.blocks : base.blocks,
    gateValves: raw.gateValves ?? [],
    cultivationCycles: raw.cultivationCycles ?? [],
    cropActivities: raw.cropActivities ?? [],
    cropIssues: raw.cropIssues ?? [],
    crops: raw.crops && raw.crops.length > 0 ? raw.crops : base.crops,
    cropPhotos: raw.cropPhotos ?? [],
    cropSubsidies: raw.cropSubsidies ?? [],
    fertPlan: raw.fertPlan ?? [],
    expCats: raw.expCats && raw.expCats.length > 0 ? raw.expCats : base.expCats,
    buyers: raw.buyers && raw.buyers.length > 0 ? raw.buyers : base.buyers,
    expenses: raw.expenses ?? [],
    revenues: raw.revenues ?? [],
    employees: raw.employees ?? [],
    attendance: raw.attendance ?? [],
    advances: raw.advances ?? [],
    advAlloc: raw.advAlloc ?? [],
    employeeLoans: raw.employeeLoans ?? [],
    loanRepayments: raw.loanRepayments ?? [],
    settlements: normalizedSettlements,
    bsOpening: { ...base.bsOpening, ...(raw.bsOpening ?? {}) },
    homeCats: raw.homeCats && raw.homeCats.length > 0 ? raw.homeCats : base.homeCats,
    homeExpenses: raw.homeExpenses ?? [],
    quickTemplates: raw.quickTemplates && raw.quickTemplates.length > 0 ? raw.quickTemplates : base.quickTemplates,
    inventory: raw.inventory ?? [],
    inventoryMovements: raw.inventoryMovements ?? [],
    cropBudgets: raw.cropBudgets ?? [],
    equipment: raw.equipment ?? [],
    maintenanceLogs: raw.maintenanceLogs ?? [],
    settings: {
      ...base.settings,
      ...(raw.settings ?? {}),
      schemaVersion: SCHEMA_VERSION,
    },
  };
  if (!merged.crops.some((c) => c.isProtected)) {
    merged.crops.unshift(base.crops[0]);
  }
  return merged;
}


/**
 * Converts the earlier NSN Farms JSON backup shape (transactions/payroll/crops/
 * employees/categories/openingBalances/settings) into the current ERP schema.
 * Historical IDs, dates, descriptions and spellings are retained where supplied.
 */
export function migrateLegacyBackup(raw: Record<string, unknown>): ErpDatabase {
  const rawSettings = (raw.settings && typeof raw.settings === "object"
    ? raw.settings
    : {}) as Record<string, unknown>;
  const businessName = String(rawSettings.farmName ?? rawSettings.businessName ?? "NSN Farms");
  const base = createInitialDatabase(businessName);

  const records = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value)
      ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      : [];
  const str = (value: unknown, fallback = ""): string =>
    value === null || value === undefined ? fallback : String(value);
  const num = (value: unknown): number => {
    const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/[₹,\s]/g, ""));
    return Number.isFinite(n) ? n : 0;
  };
  const validDate = (value: unknown): string => {
    const v = str(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const d = new Date(v);
    return v && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : todayIso();
  };

  const transactionRows = records(raw.transactions);
  const cropRows = records(raw.crops);
  const employeeRows = records(raw.employees);
  const categoryNames = new Set<string>();
  transactionRows.forEach((row) => {
    const category = str(row.category);
    if (category.trim()) categoryNames.add(category);
  });
  records(raw.categories).forEach((row) => {
    const name = str(row.name ?? row.category ?? row).trim();
    if (name) categoryNames.add(name);
  });

  const expCats: MasterItem[] = Array.from(categoryNames).map((name) => ({
    id: `legacy_cat_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    name,
    active: true,
  }));

  const buyersByName = new Map<string, MasterItem>();
  records(raw.buyers).forEach((row) => {
    const name = str(row.name ?? row.buyer ?? row).trim();
    if (!name) return;
    buyersByName.set(name, {
      id: str(row.id, `legacy_buyer_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`),
      name,
      active: row.active !== false && str(row.status, "Active").toLowerCase() !== "inactive",
    });
  });

  const legacyBlocks = new Map<string, FarmBlock>();
  const legacyCrops = new Map<string, Crop>();
  const legacyCycles = new Map<string, CultivationCycle>();
  const cropActivities: CropActivity[] = [];

  for (const row of cropRows) {
    const cropName = str(row.crop ?? row.name, "Unspecified crop").trim() || "Unspecified crop";
    const fieldName = str(row.field ?? row.block, "Legacy field").trim() || "Legacy field";
    const blockKey = fieldName.toLowerCase();
    let block = legacyBlocks.get(blockKey);
    if (!block) {
      block = {
        id: `legacy_block_${blockKey.replace(/[^a-z0-9]+/g, "_")}`,
        name: fieldName,
        location: fieldName,
        totalAreaAcres: Math.max(0, num(row.area)),
        soilType: "",
        irrigationDetails: "",
        waterSource: "",
        description: "Imported from legacy crop activity field label.",
        status: "active",
      };
      legacyBlocks.set(blockKey, block);
    } else {
      block.totalAreaAcres = Math.max(block.totalAreaAcres, num(row.area));
    }

    const cropKey = cropName.toLowerCase();
    let crop = legacyCrops.get(cropKey);
    const date = validDate(row.date);
    if (!crop) {
      crop = {
        id: `legacy_crop_${cropKey.replace(/[^a-z0-9]+/g, "_")}`,
        name: cropName,
        type: "seasonal",
        block: fieldName,
        blockId: block.id,
        blockIds: [block.id],
        valveIds: [],
        areaAcres: Math.max(0, num(row.area)),
        startDate: date,
        status: "active",
        notes: "Crop master created from legacy crop activity history.",
      };
      legacyCrops.set(cropKey, crop);
    } else {
      crop.areaAcres = Math.max(crop.areaAcres, num(row.area));
      crop.startDate = crop.startDate < date ? crop.startDate : date;
      if (!crop.blockIds?.includes(block.id)) crop.blockIds = [...(crop.blockIds ?? []), block.id];
    }

    const cycleKey = `${cropKey}::${blockKey}`;
    let cycle = legacyCycles.get(cycleKey);
    if (!cycle) {
      cycle = {
        id: `legacy_cycle_${cropKey.replace(/[^a-z0-9]+/g, "_")}_${blockKey.replace(/[^a-z0-9]+/g, "_")}`,
        cropId: crop.id,
        cropNameSnapshot: cropName,
        variety: "",
        cycleName: `${cropName} – ${fieldName} (legacy)`,
        blockId: block.id,
        blockNameSnapshot: fieldName,
        areaAcres: Math.max(0, num(row.area)),
        plantingDate: date,
        plantingDetails: "Imported legacy crop activity; planting date not separately verified.",
        yieldUnit: "kg",
        currentStage: "Historical",
        status: "active",
        notes: "Imported from legacy crop activity records.",
      };
      legacyCycles.set(cycleKey, cycle);
    } else {
      cycle.plantingDate = cycle.plantingDate < date ? cycle.plantingDate : date;
      cycle.areaAcres = Math.max(cycle.areaAcres, num(row.area));
    }

    const activityRaw = str(row.activity, "Other").trim();
    const lower = activityRaw.toLowerCase();
    let activityType: CropActivityType = "Other cultivation expense";
    if (lower.includes("sow") || lower.includes("plant")) activityType = "Planting & gap filling";
    else if (lower.includes("irrig")) activityType = "Irrigation";
    else if (lower.includes("spray") || lower.includes("pest")) activityType = "Pesticide / plant protection";
    else if (lower.includes("fertig")) activityType = "Fertigation";
    else if (lower.includes("fertil")) activityType = "Fertilizer application";
    else if (lower.includes("harvest")) activityType = "Harvesting";
    else if (lower.includes("labour") || lower.includes("labor")) activityType = "Labour activity";
    else if (lower.includes("land") || lower.includes("plough") || lower.includes("till")) activityType = "Land preparation";

    cropActivities.push({
      id: str(row.id, uid("legacy_activity")),
      date,
      cycleId: cycle.id,
      cycleNameSnapshot: cycle.cycleName,
      cropId: crop.id,
      cropNameSnapshot: cropName,
      blockId: block.id,
      blockNameSnapshot: fieldName,
      activityType,
      description: activityRaw,
      quantity: num(row.quantity),
      unit: str(row.unit) || undefined,
      cost: 0,
      paymentMode: "Cash",
      notes: str(row.notes),
    });
  }

  const crops = [...base.crops, ...Array.from(legacyCrops.values())];
  const cropIdByName = new Map(crops.map((c) => [c.name.toLowerCase(), c.id]));
  const expenseCategoryByName = new Map(expCats.map((c) => [c.name, c.id]));
  const expenses: ErpDatabase["expenses"] = [];
  const revenues: ErpDatabase["revenues"] = [];

  for (const row of transactionRows) {
    const type = str(row.type, "Expense").toLowerCase();
    const amount = Math.max(0, num(row.amount));
    if (!amount) continue;
    const date = validDate(row.date);
    const categoryNameRaw = str(row.category, "Misc");
    const categoryName = categoryNameRaw.trim() ? categoryNameRaw : "Misc";
    const id = str(row.id, uid("legacy_tx"));
    const description = str(row.description ?? row.notes);
    const party = str(row.party);
    const cropId = cropIdByName.get(categoryName.toLowerCase()) ?? base.crops[0].id;
    if (type.includes("income") || type.includes("revenue") || type.includes("sale")) {
      if (party && !buyersByName.has(party)) {
        buyersByName.set(party, {
          id: `legacy_buyer_${party.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
          name: party,
          active: true,
        });
      }
      const buyer = party ? buyersByName.get(party) : undefined;
      revenues.push({
        id,
        date,
        cropId,
        cropNameSnapshot: crops.find((c) => c.id === cropId)?.name ?? "General Farm Overhead",
        buyerId: buyer?.id ?? "buyer_legacy_unknown",
        buyerNameSnapshot: buyer?.name ?? party ?? "Legacy income",
        quantity: 1,
        unit: "entry",
        rate: amount,
        amount,
        amountReceived: amount,
      });
    } else {
      const catId = expenseCategoryByName.get(categoryName) ?? `legacy_cat_${categoryName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
      if (!expenseCategoryByName.has(categoryName)) {
        expCats.push({ id: catId, name: categoryName, active: true });
        expenseCategoryByName.set(categoryName, catId);
      }
      expenses.push({
        id,
        date,
        cropId: base.crops[0].id,
        cropNameSnapshot: base.crops[0].name,
        categoryId: catId,
        categoryNameSnapshot: categoryName,
        amount,
        paymentMode: "Cash",
        notes: [description, party ? `Party: ${party}` : ""].filter(Boolean).join(" | "),
      });
    }
  }

  const employees: Employee[] = employeeRows.map((row) => {
    const status = str(row.status, "Active").toLowerCase();
    const rate = Math.max(0, num(row.rate ?? row.dailyWage));
    return {
      id: str(row.id, uid("legacy_emp")),
      name: str(row.name, "Unnamed employee"),
      phone: str(row.phone ?? row.mobile),
      role: str(row.role),
      payType: "daily",
      dailyWage: rate,
      monthlySalary: 0,
      joiningDate: validDate(row.joinDate ?? row.joiningDate),
      lastWorkingDay: row.lastWorkingDay ? validDate(row.lastWorkingDay) : undefined,
      active: status !== "inactive" && status !== "left",
    };
  });

  const openingRaw = records(raw.openingBalances)[0] ?? (
    raw.openingBalances && typeof raw.openingBalances === "object" && !Array.isArray(raw.openingBalances)
      ? raw.openingBalances as Record<string, unknown>
      : {}
  );
  const bsOpening = {
    ...base.bsOpening,
    fixedAssets: num(openingRaw.fixedAssets),
    otherLiabilities: num(openingRaw.otherLiabilities),
    loans: num(openingRaw.loans),
    ownerCapital: num(openingRaw.ownerCapital),
  };

  const imported: Partial<ErpDatabase> = {
    ...base,
    blocks: [...base.blocks, ...Array.from(legacyBlocks.values())],
    crops,
    cultivationCycles: Array.from(legacyCycles.values()),
    cropActivities,
    expCats: expCats.length ? expCats : base.expCats,
    buyers: Array.from(buyersByName.values()),
    expenses,
    revenues,
    employees,
    bsOpening,
    settings: {
      ...base.settings,
      businessName,
    },
  };
  return migrateDatabase(imported);
}

export function canDeleteEmployee(db: ErpDatabase, employeeId: string): {
  allowed: boolean;
  reason?: string;
} {
  const hasAtt = db.attendance.some((a) => a.employeeId === employeeId);
  const hasAdv = db.advances.some((a) => a.employeeId === employeeId);
  const hasLoan = db.employeeLoans.some((l) => l.employeeId === employeeId);
  const hasSet = db.settlements.some((s) => s.employeeId === employeeId);
  if (hasAtt || hasAdv || hasLoan || hasSet) {
    return {
      allowed: false,
      reason:
        "Employee has attendance, advance, loan, or settlement history. Delimit (set last working day & mark inactive) instead.",
    };
  }
  return { allowed: true };
}

export function canDeleteCrop(db: ErpDatabase, cropId: string): {
  allowed: boolean;
  reason?: string;
} {
  const crop = db.crops.find((c) => c.id === cropId);
  if (!crop) return { allowed: false, reason: "Crop not found." };
  if (crop.isProtected) {
    return { allowed: false, reason: "Protected General Farm Overhead cannot be deleted." };
  }
  const used =
    db.expenses.some((e) => e.cropId === cropId) ||
    db.revenues.some((r) => r.cropId === cropId) ||
    db.attendance.some((a) => a.cropId === cropId) ||
    db.fertPlan.some((f) => f.cropId === cropId);
  if (used) {
    return {
      allowed: false,
      reason: "Crop is referenced by ledger, attendance, or fertilizer plan entries. Mark Closed/Harvested instead.",
    };
  }
  return { allowed: true };
}

export function canDeleteMasterItem(
  list: MasterItem[],
  id: string,
  referencedIds: Set<string>,
  label: string
): { allowed: boolean; reason?: string } {
  if (!list.some((item) => item.id === id)) {
    return { allowed: false, reason: `${label} not found.` };
  }
  if (referencedIds.has(id)) {
    return {
      allowed: false,
      reason: `${label} is used in existing records. Mark Inactive instead of deleting.`,
    };
  }
  return { allowed: true };
}

/** Suggests scheduled monthly installment deduction across active employee loans (capped at remaining balance). */
export function getScheduledLoanInstallmentDue(db: ErpDatabase, employeeId: string): number {
  return db.employeeLoans
    .filter((l) => l.employeeId === employeeId && l.status === "active" && l.remainingBalance > 0)
    .reduce((sum, l) => {
      if (l.deductionMode === "installment" && l.installmentAmount > 0) {
        return sum + Math.min(l.remainingBalance, l.installmentAmount);
      }
      return sum;
    }, 0);
}

export function getActiveLoanBalance(db: ErpDatabase, employeeId: string): number {
  return db.employeeLoans
    .filter((l) => l.employeeId === employeeId && l.remainingBalance > 0)
    .reduce((sum, l) => sum + l.remainingBalance, 0);
}

export function getActiveAdvanceBalance(db: ErpDatabase, employeeId: string): number {
  return db.advances
    .filter((a) => a.employeeId === employeeId && a.remainingBalance > 0)
    .reduce((sum, a) => sum + a.remainingBalance, 0);
}

/** Create a new employee loan record. */
export function addEmployeeLoan(
  db: ErpDatabase,
  params: {
    employeeId: string;
    date: string;
    principalAmount: number;
    deductionMode: LoanDeductionMode;
    installmentAmount: number;
    tenureMonths?: number;
    paymentMode: PaymentMode;
    notes: string;
  }
): { nextDb: ErpDatabase; error?: string } {
  const emp = db.employees.find((e) => e.id === params.employeeId);
  if (!emp) return { nextDb: db, error: "Employee not found." };
  if (!params.principalAmount || params.principalAmount <= 0) {
    return { nextDb: db, error: "Loan principal amount must be greater than zero." };
  }
  const inst =
    params.deductionMode === "installment"
      ? Math.min(params.principalAmount, Math.max(0, params.installmentAmount))
      : 0;
  if (params.deductionMode === "installment" && inst <= 0) {
    return { nextDb: db, error: "Monthly installment amount must be greater than zero." };
  }

  const loan: EmployeeLoan = {
    id: uid("loan"),
    employeeId: emp.id,
    employeeNameSnapshot: emp.name,
    date: params.date,
    principalAmount: params.principalAmount,
    remainingBalance: params.principalAmount,
    deductionMode: params.deductionMode,
    installmentAmount: inst,
    tenureMonths: params.tenureMonths && params.tenureMonths > 0 ? params.tenureMonths : undefined,
    paymentMode: params.paymentMode,
    status: "active",
    notes: params.notes.trim(),
  };

  return {
    nextDb: {
      ...db,
      employeeLoans: [loan, ...db.employeeLoans],
    },
  };
}

/** Update loan deduction plan (manual vs monthly installment) or notes. */
export function updateEmployeeLoanPlan(
  db: ErpDatabase,
  loanId: string,
  deductionMode: LoanDeductionMode,
  installmentAmount: number,
  notes: string
): ErpDatabase {
  return {
    ...db,
    employeeLoans: db.employeeLoans.map((l) => {
      if (l.id !== loanId) return l;
      const inst =
        deductionMode === "installment"
          ? Math.min(l.remainingBalance > 0 ? l.remainingBalance : l.principalAmount, Math.max(0, installmentAmount))
          : 0;
      return {
        ...l,
        deductionMode,
        installmentAmount: inst,
        notes: notes.trim(),
      };
    }),
  };
}

/** Record a direct cash/bank repayment against a specific employee loan outside payroll. */
export function recordDirectLoanRepayment(
  db: ErpDatabase,
  loanId: string,
  date: string,
  amount: number,
  paymentMode: PaymentMode,
  notes: string
): { nextDb: ErpDatabase; error?: string } {
  const loan = db.employeeLoans.find((l) => l.id === loanId);
  if (!loan) return { nextDb: db, error: "Loan record not found." };
  if (loan.remainingBalance <= 0) return { nextDb: db, error: "Loan is already fully repaid." };
  if (!amount || amount <= 0) return { nextDb: db, error: "Repayment amount must be greater than zero." };

  const applied = Math.min(loan.remainingBalance, amount);
  const balanceAfter = Math.max(0, loan.remainingBalance - applied);

  const repayment: LoanRepayment = {
    id: uid("lrep"),
    loanId: loan.id,
    employeeId: loan.employeeId,
    employeeNameSnapshot: loan.employeeNameSnapshot,
    date,
    amount: applied,
    source: "direct",
    paymentMode,
    balanceAfter,
    notes: notes.trim() || "Direct loan repayment",
  };

  return {
    nextDb: {
      ...db,
      employeeLoans: db.employeeLoans.map((l) =>
        l.id === loanId
          ? {
              ...l,
              remainingBalance: balanceAfter,
              status: balanceAfter === 0 ? "closed" : "active",
            }
          : l
      ),
      loanRepayments: [repayment, ...db.loanRepayments],
    },
  };
}

/** Internal helper: allocate a payroll loan deduction oldest-first across an employee's active loans. */
function allocatePayrollLoanDeduction(
  db: ErpDatabase,
  employeeId: string,
  requestedDeduction: number,
  maxAllowedByNet: number,
  settlementId: string,
  repaymentDate: string,
  periodLabel: string
): {
  actualDeducted: number;
  nextLoans: EmployeeLoan[];
  newRepayments: LoanRepayment[];
} {
  const activeLoans = db.employeeLoans
    .filter((l) => l.employeeId === employeeId && l.remainingBalance > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const totalOpenLoan = activeLoans.reduce((s, l) => s + l.remainingBalance, 0);
  const target = Math.max(0, Math.min(requestedDeduction, maxAllowedByNet, totalOpenLoan));

  let remainingToDeduct = target;
  const newRepayments: LoanRepayment[] = [];

  const nextLoans = db.employeeLoans.map((loan) => {
    if (loan.employeeId !== employeeId || loan.remainingBalance <= 0 || remainingToDeduct <= 0) {
      return loan;
    }
    const take = Math.min(loan.remainingBalance, remainingToDeduct);
    remainingToDeduct -= take;
    const balanceAfter = Math.max(0, loan.remainingBalance - take);

    newRepayments.push({
      id: uid("lrep"),
      loanId: loan.id,
      employeeId: loan.employeeId,
      employeeNameSnapshot: loan.employeeNameSnapshot,
      date: repaymentDate,
      amount: take,
      source: "payroll",
      settlementId,
      periodLabel,
      balanceAfter,
      notes: `Payroll deduction (${periodLabel})`,
    });

    return {
      ...loan,
      remainingBalance: balanceAfter,
      status: balanceAfter === 0 ? ("closed" as const) : ("active" as const),
    };
  });

  return {
    actualDeducted: target,
    nextLoans,
    newRepayments,
  };
}

export interface CropPnlRow {
  crop: Crop;
  revenue: number;
  subsidyBenefit: number;
  directExpenses: number;
  directLabour: number;
  allocatedOverhead: number;
  totalCost: number;
  profit: number;
  roiPct: number | null;
}

export interface DashboardSummary {
  totalRevenue: number;
  revenueReceived: number;
  receivables: number;
  directExpenses: number;
  overheadExpenses: number;
  totalExpenses: number;
  labourCost: number;
  netProfit: number;
  cropRows: CropPnlRow[];
  monthlySeries: { month: string; revenue: number; outflow: number; net: number }[];
  expenseByCategory: { name: string; value: number }[];
}

export function computeDashboard(db: ErpDatabase): DashboardSummary {
  const cropMap = new Map<string, Crop>();
  db.crops.forEach((c) => cropMap.set(c.id, c));

  let totalRevenue = 0;
  let revenueReceived = 0;
  const revByCrop = new Map<string, number>();

  for (const r of db.revenues) {
    totalRevenue += r.amount;
    revenueReceived += r.amountReceived;
    revByCrop.set(r.cropId, (revByCrop.get(r.cropId) ?? 0) + r.amount);
  }

  let directExpenses = 0;
  let overheadExpenses = 0;
  const directExpByCrop = new Map<string, number>();
  const expByCatMap = new Map<string, number>();

  for (const e of db.expenses) {
    expByCatMap.set(e.categoryNameSnapshot, (expByCatMap.get(e.categoryNameSnapshot) ?? 0) + e.amount);
    const crop = cropMap.get(e.cropId);
    if (crop?.type === "overhead" || crop?.isProtected) {
      overheadExpenses += e.amount;
    } else {
      directExpenses += e.amount;
      directExpByCrop.set(e.cropId, (directExpByCrop.get(e.cropId) ?? 0) + e.amount);
    }
  }

  let directLabour = 0;
  let overheadAttendanceLabour = 0;
  const directLabourByCrop = new Map<string, number>();

  for (const a of db.attendance) {
    const crop = cropMap.get(a.cropId);
    if (crop?.type === "overhead" || crop?.isProtected) {
      overheadAttendanceLabour += a.lockedWage;
    } else {
      directLabour += a.lockedWage;
      directLabourByCrop.set(a.cropId, (directLabourByCrop.get(a.cropId) ?? 0) + a.lockedWage);
    }
  }

  const monthlySalaryPool = db.settlements
    .filter((s) => s.kind === "monthly" && s.status !== "cancelled")
    .reduce((acc, s) => acc + s.grossAmount, 0);

  const overheadPool = overheadExpenses + overheadAttendanceLabour + monthlySalaryPool;
  const allocatableCrops = db.crops.filter((c) => c.type !== "overhead" && !c.isProtected);

  const subsidyBenefitByCrop = new Map<string, number>();
  for (const sub of db.cropSubsidies ?? []) {
    const benefit = sub.kind === "cash" ? sub.amount : Math.max(0, (sub.marketCost ?? 0) - (sub.subsidisedCost ?? 0));
    subsidyBenefitByCrop.set(sub.cropId, (subsidyBenefitByCrop.get(sub.cropId) ?? 0) + benefit);
  }
  const totalAllocCropRev = allocatableCrops.reduce(
    (sum, c) => sum + (revByCrop.get(c.id) ?? 0) + (subsidyBenefitByCrop.get(c.id) ?? 0),
    0
  );

  const cropRows: CropPnlRow[] = allocatableCrops.map((crop) => {
    const salesRevenue = revByCrop.get(crop.id) ?? 0;
    const subsidyBenefit = subsidyBenefitByCrop.get(crop.id) ?? 0;
    const rev = salesRevenue + subsidyBenefit;
    const dExp = directExpByCrop.get(crop.id) ?? 0;
    const dLab = directLabourByCrop.get(crop.id) ?? 0;
    const share =
      allocatableCrops.length === 0
        ? 0
        : totalAllocCropRev > 0
        ? rev / totalAllocCropRev
        : 1 / allocatableCrops.length;
    const allocatedOverhead = overheadPool * share;
    const totalCost = dExp + dLab + allocatedOverhead;
    const profit = rev - totalCost;
    const roiPct = totalCost > 0 ? (profit / totalCost) * 100 : null;
    return {
      crop,
      revenue: salesRevenue,
      subsidyBenefit,
      directExpenses: dExp,
      directLabour: dLab,
      allocatedOverhead,
      totalCost,
      profit,
      roiPct,
    };
  });

  const labourCost = directLabour + overheadAttendanceLabour + monthlySalaryPool;
  const totalExpenses = directExpenses + overheadExpenses;
  const netProfit = totalRevenue - totalExpenses - labourCost;
  const receivables = Math.max(0, totalRevenue - revenueReceived);

  const now = new Date();
  const months: { key: string; label: string }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
    months.push({ key, label });
  }

  const paidWagesByMonth = new Map<string, number>();
  for (const s of db.settlements) {
    if (s.status === "paid" && s.paidDate) {
      const mKey = s.paidDate.slice(0, 7);
      paidWagesByMonth.set(mKey, (paidWagesByMonth.get(mKey) ?? 0) + s.netAmount);
    }
  }

  const advancesByMonth = new Map<string, number>();
  for (const adv of db.advances) {
    const mKey = adv.date.slice(0, 7);
    advancesByMonth.set(mKey, (advancesByMonth.get(mKey) ?? 0) + adv.amount);
  }

  const loansDisbursedByMonth = new Map<string, number>();
  for (const ln of db.employeeLoans) {
    const mKey = ln.date.slice(0, 7);
    loansDisbursedByMonth.set(mKey, (loansDisbursedByMonth.get(mKey) ?? 0) + ln.principalAmount);
  }

  const directLoanRepayByMonth = new Map<string, number>();
  for (const rep of db.loanRepayments) {
    if (rep.source === "direct") {
      const mKey = rep.date.slice(0, 7);
      directLoanRepayByMonth.set(mKey, (directLoanRepayByMonth.get(mKey) ?? 0) + rep.amount);
    }
  }

  const monthlySeries = months.map(({ key, label }) => {
    const rev =
      db.revenues
        .filter((r) => r.date.startsWith(key))
        .reduce((acc, r) => acc + r.amountReceived, 0) +
      (directLoanRepayByMonth.get(key) ?? 0);
    const exp = db.expenses
      .filter((e) => e.date.startsWith(key))
      .reduce((acc, e) => acc + e.amount, 0);
    const outflow =
      exp +
      (paidWagesByMonth.get(key) ?? 0) +
      (advancesByMonth.get(key) ?? 0) +
      (loansDisbursedByMonth.get(key) ?? 0);
    return { month: label, revenue: rev, outflow, net: rev - outflow };
  });

  const expenseByCategory = Array.from(expByCatMap.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  return {
    totalRevenue,
    revenueReceived,
    receivables,
    directExpenses,
    overheadExpenses,
    totalExpenses,
    labourCost,
    netProfit,
    cropRows,
    monthlySeries,
    expenseByCategory,
  };
}

export interface BalanceSheetSummary {
  fixedAssets: number;
  cashAndBank: number;
  receivables: number;
  advancesReceivable: number;
  employeeLoansReceivable: number;
  totalAssets: number;
  loans: number;
  otherLiabilities: number;
  wagesPayableUnsettled: number;
  wagesAccruedUnattended: number;
  totalLiabilities: number;
  ownerCapital: number;
  retainedEarnings: number;
  totalEquity: number;
  liabilitiesPlusEquity: number;
  diff: number;
  isBalanced: boolean;
}

export function computeBalanceSheet(db: ErpDatabase): BalanceSheetSummary {
  const fixedAssets = db.bsOpening.fixedAssets;
  const loans = db.bsOpening.loans;
  const otherLiabilities = db.bsOpening.otherLiabilities;
  const ownerCapital = db.bsOpening.ownerCapital;

  const revReceived = db.revenues.reduce((s, r) => s + r.amountReceived, 0);
  const totalRev = db.revenues.reduce((s, r) => s + r.amount, 0);
  const receivables = Math.max(0, totalRev - revReceived);

  const expensesTotal = db.expenses.reduce((s, e) => s + e.amount, 0);
  const wagesPaid = db.settlements
    .filter((s) => s.status === "paid")
    .reduce((s, x) => s + x.netAmount, 0);

  const advancesGiven = db.advances.reduce((s, a) => s + a.amount, 0);
  const advancesReceivable = db.advances.reduce((s, a) => s + a.remainingBalance, 0);

  const employeeLoansGiven = db.employeeLoans.reduce((s, l) => s + l.principalAmount, 0);
  const employeeLoansReceivable = db.employeeLoans.reduce((s, l) => s + l.remainingBalance, 0);
  const directLoanRepaymentsCashIn = db.loanRepayments
    .filter((r) => r.source === "direct")
    .reduce((s, r) => s + r.amount, 0);

  // Cash reflects loan principal disbursed out and direct cash repayments received back;
  // payroll loan deductions reduce net wages paid and reduce employeeLoansReceivable equally.
  const cashAndBank =
    ownerCapital +
    loans +
    otherLiabilities -
    fixedAssets +
    revReceived +
    directLoanRepaymentsCashIn -
    expensesTotal -
    wagesPaid -
    advancesGiven -
    employeeLoansGiven;

  const wagesPayableUnsettled = db.settlements
    .filter((s) => s.status === "due")
    .reduce((s, x) => s + x.netAmount, 0);

  const wagesAccruedUnattended = db.attendance
    .filter((a) => !a.settlementId)
    .reduce((s, a) => s + a.lockedWage, 0);

  const totalAssets =
    fixedAssets + cashAndBank + receivables + advancesReceivable + employeeLoansReceivable;
  const totalLiabilities =
    loans + otherLiabilities + wagesPayableUnsettled + wagesAccruedUnattended;

  const retainedEarnings =
    totalRev - expensesTotal - wagesPaid - wagesPayableUnsettled - wagesAccruedUnattended;
  const totalEquity = ownerCapital + retainedEarnings;
  const liabilitiesPlusEquity = totalLiabilities + totalEquity;
  const diff = totalAssets - liabilitiesPlusEquity;

  return {
    fixedAssets,
    cashAndBank,
    receivables,
    advancesReceivable,
    employeeLoansReceivable,
    totalAssets,
    loans,
    otherLiabilities,
    wagesPayableUnsettled,
    wagesAccruedUnattended,
    totalLiabilities,
    ownerCapital,
    retainedEarnings,
    totalEquity,
    liabilitiesPlusEquity,
    diff,
    isBalanced: Math.abs(diff) < 0.01,
  };
}

/** Daily-wage settlement with FIFO advance recovery AND manual/installment loan deduction. */
export function createDailySettlement(
  db: ErpDatabase,
  employeeId: string,
  fromDate: string,
  toDate: string,
  requestedAdvanceRecovery: number,
  requestedLoanDeduction: number
): { nextDb: ErpDatabase; error?: string } {
  const emp = db.employees.find((e) => e.id === employeeId);
  if (!emp) return { nextDb: db, error: "Employee not found." };

  const eligibleAtt = db.attendance.filter(
    (a) =>
      a.employeeId === employeeId &&
      !a.settlementId &&
      a.date >= fromDate &&
      a.date <= toDate
  );

  if (eligibleAtt.length === 0) {
    return {
      nextDb: db,
      error: "No unsettled attendance entries found in the selected date range.",
    };
  }

  const gross = eligibleAtt.reduce((sum, a) => sum + a.lockedWage, 0);
  const activeAdvances = db.advances
    .filter((adv) => adv.employeeId === employeeId && adv.remainingBalance > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const maxAdvRecoverable = activeAdvances.reduce((s, a) => s + a.remainingBalance, 0);
  const advRecovery = Math.max(0, Math.min(requestedAdvanceRecovery, gross, maxAdvRecoverable));

  let remainingAdvToRecover = advRecovery;
  const newAllocations: { id: string; settlementId: string; advanceId: string; amountRecovered: number }[] = [];
  const nextAdvances = db.advances.map((adv) => {
    if (adv.employeeId !== employeeId || adv.remainingBalance <= 0 || remainingAdvToRecover <= 0) {
      return adv;
    }
    const take = Math.min(adv.remainingBalance, remainingAdvToRecover);
    remainingAdvToRecover -= take;
    newAllocations.push({
      id: uid("alloc"),
      settlementId: "PENDING_ID",
      advanceId: adv.id,
      amountRecovered: take,
    });
    return {
      ...adv,
      remainingBalance: adv.remainingBalance - take,
    };
  });

  const settlementId = uid("set");
  const periodLabel = `${fromDate} to ${toDate}`;
  const remainingPayAfterAdv = Math.max(0, gross - advRecovery);

  const loanAlloc = allocatePayrollLoanDeduction(
    db,
    employeeId,
    requestedLoanDeduction,
    remainingPayAfterAdv,
    settlementId,
    toDate,
    periodLabel
  );

  const finalizedAllocations = newAllocations.map((al) => ({
    ...al,
    settlementId,
  }));

  const settlement: Settlement = {
    id: settlementId,
    employeeId: emp.id,
    employeeNameSnapshot: emp.name,
    kind: "daily",
    periodLabel,
    fromDate,
    toDate,
    grossAmount: gross,
    advanceDeducted: advRecovery,
    loanDeducted: loanAlloc.actualDeducted,
    netAmount: Math.max(0, gross - advRecovery - loanAlloc.actualDeducted),
    status: "due",
  };

  const eligibleIds = new Set(eligibleAtt.map((a) => a.id));
  const nextAttendance = db.attendance.map((a) =>
    eligibleIds.has(a.id) ? { ...a, settlementId } : a
  );

  return {
    nextDb: {
      ...db,
      advances: nextAdvances,
      advAlloc: [...db.advAlloc, ...finalizedAllocations],
      employeeLoans: loanAlloc.nextLoans,
      loanRepayments: [...loanAlloc.newRepayments, ...db.loanRepayments],
      attendance: nextAttendance,
      settlements: [settlement, ...db.settlements],
    },
  };
}

/** Monthly salary settlement with FIFO advance recovery AND manual/installment loan deduction. */
export function createMonthlySettlement(
  db: ErpDatabase,
  employeeId: string,
  monthKey: string,
  grossAmount: number,
  advanceRecovery: number,
  requestedLoanDeduction: number
): { nextDb: ErpDatabase; error?: string } {
  const emp = db.employees.find((e) => e.id === employeeId);
  if (!emp) return { nextDb: db, error: "Employee not found." };
  if (emp.payType !== "monthly") {
    return { nextDb: db, error: "Selected employee is not a monthly salary worker." };
  }
  const duplicate = db.settlements.some(
    (s) => s.employeeId === employeeId && s.kind === "monthly" && s.periodLabel === monthKey && s.status !== "cancelled"
  );
  if (duplicate) {
    return { nextDb: db, error: `Monthly settlement for ${monthKey} already exists.` };
  }

  const activeAdvances = db.advances
    .filter((adv) => adv.employeeId === employeeId && adv.remainingBalance > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const maxRecoverable = activeAdvances.reduce((s, a) => s + a.remainingBalance, 0);
  const recovery = Math.max(0, Math.min(advanceRecovery, grossAmount, maxRecoverable));

  let rem = recovery;
  const settlementId = uid("set");
  const allocs: { id: string; settlementId: string; advanceId: string; amountRecovered: number }[] = [];
  const nextAdvances = db.advances.map((adv) => {
    if (adv.employeeId !== employeeId || adv.remainingBalance <= 0 || rem <= 0) return adv;
    const take = Math.min(adv.remainingBalance, rem);
    rem -= take;
    allocs.push({
      id: uid("alloc"),
      settlementId,
      advanceId: adv.id,
      amountRecovered: take,
    });
    return { ...adv, remainingBalance: adv.remainingBalance - take };
  });

  const remainingAfterAdv = Math.max(0, grossAmount - recovery);
  const loanAlloc = allocatePayrollLoanDeduction(
    db,
    employeeId,
    requestedLoanDeduction,
    remainingAfterAdv,
    settlementId,
    `${monthKey}-28`,
    monthKey
  );

  const settlement: Settlement = {
    id: settlementId,
    employeeId: emp.id,
    employeeNameSnapshot: emp.name,
    kind: "monthly",
    periodLabel: monthKey,
    fromDate: `${monthKey}-01`,
    toDate: `${monthKey}-28`,
    grossAmount,
    advanceDeducted: recovery,
    loanDeducted: loanAlloc.actualDeducted,
    netAmount: Math.max(0, grossAmount - recovery - loanAlloc.actualDeducted),
    status: "due",
  };

  return {
    nextDb: {
      ...db,
      advances: nextAdvances,
      advAlloc: [...db.advAlloc, ...allocs],
      employeeLoans: loanAlloc.nextLoans,
      loanRepayments: [...loanAlloc.newRepayments, ...db.loanRepayments],
      settlements: [settlement, ...db.settlements],
    },
  };
}

export function markSettlementsPaid(
  db: ErpDatabase,
  settlementIds: string[],
  paidDate: string,
  paidMode: PaymentMode
): ErpDatabase {
  const idSet = new Set(settlementIds);
  return {
    ...db,
    settlements: db.settlements.map((s) =>
      idSet.has(s.id) && s.status === "due"
        ? { ...s, status: "paid", paidDate, paidMode }
        : s
    ),
  };
}

export function undoSettlementPayment(db: ErpDatabase, settlementId: string): ErpDatabase {
  return {
    ...db,
    settlements: db.settlements.map((s) =>
      s.id === settlementId && s.status === "paid"
        ? { ...s, status: "due", paidDate: undefined, paidMode: undefined }
        : s
    ),
  };
}

/** Cancelling an unpaid settlement restores attendance, advances, AND loan balances/repayment ledger. */
export function cancelUnpaidSettlement(db: ErpDatabase, settlementId: string): ErpDatabase {
  const target = db.settlements.find((s) => s.id === settlementId);
  if (!target || target.status !== "due") return db;

  const allocsForSettlement = db.advAlloc.filter((a) => a.settlementId === settlementId);
  const restoredByAdv = new Map<string, number>();
  for (const al of allocsForSettlement) {
    restoredByAdv.set(al.advanceId, (restoredByAdv.get(al.advanceId) ?? 0) + al.amountRecovered);
  }

  const loanRepsForSettlement = db.loanRepayments.filter((r) => r.settlementId === settlementId);
  const restoredByLoan = new Map<string, number>();
  for (const lr of loanRepsForSettlement) {
    restoredByLoan.set(lr.loanId, (restoredByLoan.get(lr.loanId) ?? 0) + lr.amount);
  }

  return {
    ...db,
    advances: db.advances.map((adv) =>
      restoredByAdv.has(adv.id)
        ? { ...adv, remainingBalance: adv.remainingBalance + (restoredByAdv.get(adv.id) ?? 0) }
        : adv
    ),
    advAlloc: db.advAlloc.filter((a) => a.settlementId !== settlementId),
    employeeLoans: db.employeeLoans.map((loan) => {
      if (!restoredByLoan.has(loan.id)) return loan;
      const nextBal = loan.remainingBalance + (restoredByLoan.get(loan.id) ?? 0);
      return {
        ...loan,
        remainingBalance: nextBal,
        status: nextBal > 0 ? "active" : "closed",
      };
    }),
    loanRepayments: db.loanRepayments.filter((r) => r.settlementId !== settlementId),
    attendance: db.attendance.map((att) =>
      att.settlementId === settlementId ? { ...att, settlementId: undefined } : att
    ),
    settlements: db.settlements.map((s) =>
      s.id === settlementId ? { ...s, status: "cancelled" } : s
    ),
  };
}

export function markFertilizerDone(
  db: ErpDatabase,
  itemId: string,
  actualCost: number,
  doneDate: string,
  postExpense: boolean,
  paymentMode: PaymentMode = "Cash"
): ErpDatabase {
  const fertCategory =
    db.expCats.find((c) => c.name.toLowerCase().includes("fert")) ?? db.expCats[0];
  let createdExpenseId: string | undefined;
  let nextExpenses = db.expenses;

  const updatedPlan: FertPlanItem[] = db.fertPlan.map((item) => {
    if (item.id !== itemId) return item;
    if (postExpense && fertCategory && actualCost > 0) {
      createdExpenseId = uid("exp");
      nextExpenses = [
        {
          id: createdExpenseId,
          date: doneDate,
          cropId: item.cropId,
          cropNameSnapshot: item.cropNameSnapshot,
          categoryId: fertCategory.id,
          categoryNameSnapshot: fertCategory.name,
          amount: actualCost,
          paymentMode,
          notes: `Fertilizer plan: ${item.product} (${item.quantity} ${item.unit})`,
        },
        ...nextExpenses,
      ];
    }
    return {
      ...item,
      status: "Done",
      doneDate,
      actualCost,
      linkedExpenseId: createdExpenseId,
    };
  });

  return {
    ...db,
    fertPlan: updatedPlan,
    expenses: nextExpenses,
  };
}

export function exportCsvRows(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val ?? "");
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join(
    "\r\n"
  );
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function activeEmployeesForDate(employees: Employee[], dateStr: string): Employee[] {
  return employees.filter((e) => {
    if (!e.active) return false;
    if (e.joiningDate && dateStr < e.joiningDate) return false;
    if (e.lastWorkingDay && dateStr > e.lastWorkingDay) return false;
    return true;
  });
}

export function getHomeExpenseTotal(homeExpenses: HomeExpense[]): number {
  return homeExpenses.reduce((s, h) => s + h.amount, 0);
}


// ============================================================================
// DATA MIGRATION (CSV / JSON AUTO-MAPPING) & SAMPLE TEST DATA GENERATOR
// ============================================================================

export type MigrationDatasetType =
  | "auto"
  | "crops"
  | "employees"
  | "expenses"
  | "revenues"
  | "attendance"
  | "advances"
  | "loans"
  | "home_expenses";

export interface ParsedMigrationPreview {
  detectedType: Exclude<MigrationDatasetType, "auto">;
  headers: string[];
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export function parseRawUploadToRows(rawText: string): {
  headers: string[];
  rows: Record<string, string>[];
  rawJsonObject?: unknown;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { headers: [], rows: [] };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const rows = parsed.map((item) => {
        const flat: Record<string, string> = {};
        if (item && typeof item === "object") {
          for (const [k, v] of Object.entries(item)) {
            flat[k] = v === null || v === undefined ? "" : String(v);
          }
        }
        return flat;
      });
      const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
      return { headers, rows, rawJsonObject: parsed };
    }
    return { headers: Object.keys(parsed), rows: [], rawJsonObject: parsed };
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = splitCsvLine(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? "";
    });
    return obj;
  });
  return { headers, rows };
}

const FIELD_SYNONYMS: Record<string, string[]> = {
  date: ["date", "txdate", "transactiondate", "entrydate", "billdate", "harvestdate", "paiddate", "joiningdate", "startdate"],
  crop: ["crop", "cropname", "plot", "block", "field", "enterprise", "cycle"],
  category: ["category", "expensecategory", "head", "account", "type", "expensetype"],
  buyer: ["buyer", "customer", "party", "trader", "mandi", "merchant", "client"],
  amount: ["amount", "total", "totalamount", "cost", "value", "expense", "price", "principal", "principalamount"],
  received: ["received", "amountreceived", "paid", "collected", "cashreceived"],
  quantity: ["quantity", "qty", "weight", "bags", "count", "volume"],
  unit: ["unit", "uom", "measure"],
  rate: ["rate", "unitprice", "priceperunit", "sellingrate"],
  mode: ["mode", "paymentmode", "method", "via", "channel"],
  notes: ["notes", "note", "remarks", "description", "memo", "narration", "details"],
  employee: ["employee", "worker", "labour", "labor", "staff", "employeename", "workername", "name"],
  phone: ["phone", "mobile", "contact", "phonenumber"],
  role: ["role", "designation", "job", "worktype"],
  payType: ["paytype", "wagetype", "salarytype", "basis"],
  dailyWage: ["dailywage", "wage", "dayrate", "perday"],
  monthlySalary: ["monthlysalary", "salary", "monthsalary", "fixedsalary"],
  area: ["area", "acres", "areaacres", "acreage", "size"],
  harvestDate: ["plannedharvestdate", "harvestdate", "enddate", "expectedharvest"],
  code: ["code", "attendance", "status", "attcode", "present"],
  installment: ["installment", "installmentamount", "emi", "monthlydeduction"],
  deductionMode: ["deductionmode", "repaymentmode", "plan"],
};

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function autoMapHeaders(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const h of headers) {
    const nh = normHeader(h);
    for (const [canonical, aliases] of Object.entries(FIELD_SYNONYMS)) {
      if (aliases.includes(nh) || aliases.some((a) => nh.includes(a) && a.length >= 4)) {
        if (!mapping[canonical]) {
          mapping[canonical] = h;
        }
      }
    }
  }
  return mapping;
}

export function detectDatasetType(headers: string[]): Exclude<MigrationDatasetType, "auto"> {
  const joined = headers.map(normHeader).join(" ");
  if (joined.includes("principal") || joined.includes("installment") || joined.includes("emi")) {
    return "loans";
  }
  if (joined.includes("dailywage") || joined.includes("monthlysalary") || joined.includes("paytype")) {
    return "employees";
  }
  if (joined.includes("attcode") || joined.includes("attendance") || joined.includes("multiplier")) {
    return "attendance";
  }
  if (joined.includes("buyer") || joined.includes("rate") || joined.includes("received")) {
    return "revenues";
  }
  if (joined.includes("acres") || joined.includes("harvestdate") || joined.includes("block")) {
    return "crops";
  }
  if (joined.includes("advance")) {
    return "advances";
  }
  if (joined.includes("home")) {
    return "home_expenses";
  }
  return "expenses";
}

function parseNum(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/[₹,\s]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseIsoDate(val: string | undefined): string {
  if (!val) return todayIso();
  const v = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const dmy = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const dt = new Date(v);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toISOString().slice(0, 10);
  }
  return todayIso();
}

function normalizePayMode(val: string | undefined): PaymentMode {
  const v = (val ?? "").toLowerCase();
  if (v.includes("upi") || v.includes("gpay") || v.includes("phonepe")) return "UPI";
  if (v.includes("bank") || v.includes("neft") || v.includes("imps") || v.includes("rtgs")) return "Bank Transfer";
  if (v.includes("cheque") || v.includes("check")) return "Cheque";
  return "Cash";
}

export function applyMigratedRows(
  db: ErpDatabase,
  datasetType: Exclude<MigrationDatasetType, "auto">,
  rows: Record<string, string>[],
  mapping: Record<string, string>
): { nextDb: ErpDatabase; importedCount: number } {
  let next: ErpDatabase = {
    ...db,
    crops: [...db.crops],
    expCats: [...db.expCats],
    buyers: [...db.buyers],
    expenses: [...db.expenses],
    revenues: [...db.revenues],
    employees: [...db.employees],
    attendance: [...db.attendance],
    advances: [...db.advances],
    employeeLoans: [...db.employeeLoans],
    homeCats: [...db.homeCats],
    homeExpenses: [...db.homeExpenses],
  };

  const getVal = (row: Record<string, string>, canonical: string): string => {
    const col = mapping[canonical];
    return col ? (row[col] ?? "").trim() : "";
  };

  const ensureCrop = (nameRaw: string): Crop => {
    const name = nameRaw || "General Farm Overhead";
    let found = next.crops.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      found = {
        id: uid("crop"),
        name,
        type: "seasonal",
        block: "Imported Block",
        areaAcres: 1,
        startDate: todayIso(),
        status: "active",
      };
      next.crops.push(found);
    }
    return found;
  };

  const ensureExpCat = (nameRaw: string): MasterItem => {
    const name = nameRaw || "Misc Farm Expense";
    let found = next.expCats.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      found = { id: uid("ecat"), name, active: true };
      next.expCats.push(found);
    }
    return found;
  };

  const ensureBuyer = (nameRaw: string): MasterItem => {
    const name = nameRaw || "Local Mandi / Direct Buyer";
    let found = next.buyers.find((b) => b.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      found = { id: uid("buyer"), name, active: true };
      next.buyers.push(found);
    }
    return found;
  };

  const ensureHomeCat = (nameRaw: string): MasterItem => {
    const name = nameRaw || "Grocery";
    let found = next.homeCats.find((h) => h.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      found = { id: uid("hcat"), name, active: true };
      next.homeCats.push(found);
    }
    return found;
  };

  const ensureEmployee = (nameRaw: string, payTypeHint: "daily" | "monthly" = "daily", wageHint = 500): Employee => {
    const name = nameRaw || "Imported Worker";
    let found = next.employees.find((e) => e.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      found = {
        id: uid("emp"),
        name,
        phone: "",
        role: "Field Worker",
        payType: payTypeHint,
        dailyWage: payTypeHint === "daily" ? wageHint : 0,
        monthlySalary: payTypeHint === "monthly" ? wageHint : 0,
        joiningDate: todayIso(),
        active: true,
      };
      next.employees.push(found);
    }
    return found;
  };

  let importedCount = 0;

  for (const row of rows) {
    if (Object.values(row).every((v) => !v.trim())) continue;

    if (datasetType === "crops") {
      const name = getVal(row, "crop") || getVal(row, "employee");
      if (!name) continue;
      const existing = next.crops.find((c) => c.name.toLowerCase() === name.toLowerCase());
      const rawType = getVal(row, "category").toLowerCase();
      const cType = rawType.includes("peren")
        ? "perennial"
        : rawType.includes("over")
        ? "overhead"
        : "seasonal";
      if (!existing) {
        next.crops.push({
          id: uid("crop"),
          name,
          type: cType,
          block: getVal(row, "notes") || "Main Block",
          areaAcres: parseNum(getVal(row, "area")),
          startDate: parseIsoDate(getVal(row, "date")),
          plannedHarvestDate: getVal(row, "harvestDate") ? parseIsoDate(getVal(row, "harvestDate")) : undefined,
          status: "active",
        });
        importedCount++;
      }
    } else if (datasetType === "employees") {
      const name = getVal(row, "employee");
      if (!name) continue;
      const pTypeRaw = getVal(row, "payType").toLowerCase();
      const mSal = parseNum(getVal(row, "monthlySalary"));
      const dWage = parseNum(getVal(row, "dailyWage"));
      const payType = pTypeRaw.includes("month") || (mSal > 0 && dWage === 0) ? "monthly" : "daily";
      if (!next.employees.some((e) => e.name.toLowerCase() === name.toLowerCase())) {
        next.employees.push({
          id: uid("emp"),
          name,
          phone: getVal(row, "phone"),
          role: getVal(row, "role") || "Field Worker",
          payType,
          dailyWage: dWage,
          monthlySalary: mSal,
          joiningDate: parseIsoDate(getVal(row, "date")),
          active: true,
        });
        importedCount++;
      }
    } else if (datasetType === "expenses") {
      const amt = parseNum(getVal(row, "amount"));
      if (amt <= 0) continue;
      const crop = ensureCrop(getVal(row, "crop"));
      const cat = ensureExpCat(getVal(row, "category"));
      next.expenses.unshift({
        id: uid("exp"),
        date: parseIsoDate(getVal(row, "date")),
        cropId: crop.id,
        cropNameSnapshot: crop.name,
        categoryId: cat.id,
        categoryNameSnapshot: cat.name,
        amount: amt,
        paymentMode: normalizePayMode(getVal(row, "mode")),
        notes: getVal(row, "notes"),
      });
      importedCount++;
    } else if (datasetType === "revenues") {
      const qty = parseNum(getVal(row, "quantity")) || 1;
      const rate = parseNum(getVal(row, "rate"));
      const rawAmt = parseNum(getVal(row, "amount"));
      const amount = rawAmt > 0 ? rawAmt : qty * rate;
      if (amount <= 0) continue;
      const effRate = rate > 0 ? rate : amount / qty;
      const recRaw = getVal(row, "received");
      const received = recRaw === "" ? amount : Math.min(amount, Math.max(0, parseNum(recRaw)));
      const crop = ensureCrop(getVal(row, "crop"));
      const buyer = ensureBuyer(getVal(row, "buyer"));
      next.revenues.unshift({
        id: uid("rev"),
        date: parseIsoDate(getVal(row, "date")),
        cropId: crop.id,
        cropNameSnapshot: crop.name,
        buyerId: buyer.id,
        buyerNameSnapshot: buyer.name,
        quantity: qty,
        unit: getVal(row, "unit") || "kg",
        rate: effRate,
        amount,
        amountReceived: received,
      });
      importedCount++;
    } else if (datasetType === "attendance") {
      const empName = getVal(row, "employee");
      if (!empName) continue;
      const emp = ensureEmployee(empName, "daily", parseNum(getVal(row, "dailyWage")) || 500);
      const crop = ensureCrop(getVal(row, "crop"));
      const rawCode = getVal(row, "code").toUpperCase();
      const code: AttendanceCode =
        rawCode === "H" || rawCode === "HALF"
          ? "H"
          : rawCode === "A" || rawCode === "ABSENT"
          ? "A"
          : rawCode === "OT"
          ? "OT"
          : rawCode === "DB"
          ? "DB"
          : "P";
      const mult = attendanceCodeToMultiplier(code);
      const explicitWage = parseNum(getVal(row, "amount"));
      const lockedWage = explicitWage > 0 ? explicitWage : emp.dailyWage * mult;
      next.attendance.unshift({
        id: uid("att"),
        employeeId: emp.id,
        employeeNameSnapshot: emp.name,
        cropId: crop.id,
        cropNameSnapshot: crop.name,
        date: parseIsoDate(getVal(row, "date")),
        code,
        multiplier: mult,
        lockedWage,
      });
      importedCount++;
    } else if (datasetType === "advances") {
      const empName = getVal(row, "employee");
      const amt = parseNum(getVal(row, "amount"));
      if (!empName || amt <= 0) continue;
      const emp = ensureEmployee(empName);
      next.advances.unshift({
        id: uid("adv"),
        employeeId: emp.id,
        employeeNameSnapshot: emp.name,
        date: parseIsoDate(getVal(row, "date")),
        amount: amt,
        remainingBalance: amt,
        notes: getVal(row, "notes"),
      });
      importedCount++;
    } else if (datasetType === "loans") {
      const empName = getVal(row, "employee");
      const principal = parseNum(getVal(row, "amount"));
      if (!empName || principal <= 0) continue;
      const emp = ensureEmployee(empName);
      const inst = parseNum(getVal(row, "installment"));
      const dMode: LoanDeductionMode = inst > 0 ? "installment" : "manual";
      next.employeeLoans.unshift({
        id: uid("loan"),
        employeeId: emp.id,
        employeeNameSnapshot: emp.name,
        date: parseIsoDate(getVal(row, "date")),
        principalAmount: principal,
        remainingBalance: principal,
        deductionMode: dMode,
        installmentAmount: dMode === "installment" ? Math.min(principal, inst) : 0,
        paymentMode: normalizePayMode(getVal(row, "mode")),
        status: "active",
        notes: getVal(row, "notes"),
      });
      importedCount++;
    } else if (datasetType === "home_expenses") {
      const amt = parseNum(getVal(row, "amount"));
      if (amt <= 0) continue;
      const cat = ensureHomeCat(getVal(row, "category"));
      next.homeExpenses.unshift({
        id: uid("hexp"),
        date: parseIsoDate(getVal(row, "date")),
        categoryId: cat.id,
        categoryNameSnapshot: cat.name,
        amount: amt,
        paymentMode: normalizePayMode(getVal(row, "mode")),
        notes: getVal(row, "notes"),
      });
      importedCount++;
    }
  }

  return { nextDb: next, importedCount };
}

/** Generates realistic NSN Farms sample dataset covering every ERP module for full end-to-end testing. */
export function generateSampleTestDatabase(businessName = "NSN Farms"): ErpDatabase {
  const base = createInitialDatabase(businessName);
  const now = new Date();
  const isoOffsetDays = (deltaDays: number) => {
    const d = new Date(now.getTime() + deltaDays * 86400000);
    return d.toISOString().slice(0, 10);
  };

  const sampleBlocks: FarmBlock[] = [
    {
      id: "blk_drip_1_4",
      name: "Drip Zones 1-4 (Coconut)",
      location: "Nanjappagoundenpudur Main",
      totalAreaAcres: 6.5,
      soilType: "Red Loam",
      irrigationDetails: "Jain Drip 24 LPH PC",
      waterSource: "Open Well (10 HP Karvel)",
      description: "Primary 800 coconut palms block",
      status: "active",
    },
    {
      id: "blk_north",
      name: "North Block",
      location: "Nanjappagoundenpudur North",
      totalAreaAcres: 4.0,
      soilType: "Sandy Loam",
      irrigationDetails: "Inline Cylindrical Drip + Canal",
      waterSource: "Kalingarayan Canal & Well",
      description: "Seasonal oilseeds & intercrops",
      status: "active",
    },
    {
      id: "blk_east",
      name: "East Block",
      location: "Punjaikalamangalam Side",
      totalAreaAcres: 1.5,
      soilType: "Alluvial Loam",
      irrigationDetails: "Drip + Furrow Backup",
      waterSource: "Open Well",
      description: "Fodder maize & vegetable plots",
      status: "active",
    },
  ];

  const sampleValves: GateValve[] = [
    {
      id: "gv_01",
      valveNumber: "GV-01",
      blockId: "blk_drip_1_4",
      blockNameSnapshot: "Drip Zones 1-4 (Coconut)",
      areaServedAcres: 3.25,
      size: "3 inch",
      valveType: "Solenoid / Manual Ball",
      waterSource: "Open Well (10 HP Karvel)",
      irrigationZone: "Zone 1 & 2",
      locationDescription: "Main filter manifold west",
      status: "active",
      notes: "Serves west half of coconut grove",
    },
    {
      id: "gv_02",
      valveNumber: "GV-02",
      blockId: "blk_drip_1_4",
      blockNameSnapshot: "Drip Zones 1-4 (Coconut)",
      areaServedAcres: 3.25,
      size: "3 inch",
      valveType: "Solenoid / Manual Ball",
      waterSource: "Open Well (10 HP Karvel)",
      irrigationZone: "Zone 3 & 4",
      locationDescription: "Main filter manifold east",
      status: "active",
      notes: "Serves east half of coconut grove",
    },
    {
      id: "gv_03",
      valveNumber: "GV-03",
      blockId: "blk_north",
      blockNameSnapshot: "North Block",
      areaServedAcres: 2.0,
      size: "2.5 inch",
      valveType: "PVC Gate Valve",
      waterSource: "Kalingarayan Canal & Well",
      irrigationZone: "North A",
      locationDescription: "North bund junction",
      status: "active",
      notes: "Sesame & groundnut sub-main",
    },
    {
      id: "gv_04",
      valveNumber: "GV-04",
      blockId: "blk_north",
      blockNameSnapshot: "North Block",
      areaServedAcres: 2.0,
      size: "2.5 inch",
      valveType: "PVC Gate Valve",
      waterSource: "Kalingarayan Canal & Well",
      irrigationZone: "North B",
      locationDescription: "North-east corner riser",
      status: "active",
      notes: "Secondary sesame line",
    },
    {
      id: "gv_05",
      valveNumber: "GV-05",
      blockId: "blk_east",
      blockNameSnapshot: "East Block",
      areaServedAcres: 1.5,
      size: "2 inch",
      valveType: "PVC Ball Valve",
      waterSource: "Open Well",
      irrigationZone: "East Main",
      locationDescription: "East road crossing outlet",
      status: "active",
      notes: "Maize & silage plot",
    },
  ];

  const cropCoconut: Crop = {
    id: "crop_coco_01",
    name: "Coconut Palms (800 Trees)",
    type: "perennial",
    block: "Drip Zones 1-4 (Coconut)",
    blockId: "blk_drip_1_4",
    blockIds: ["blk_drip_1_4"],
    valveIds: ["gv_01", "gv_02"],
    areaAcres: 6.5,
    startDate: isoOffsetDays(-365),
    status: "active",
  };
  const cropSesame: Crop = {
    id: "crop_sesame_01",
    name: "TMV 3 Sesame",
    type: "seasonal",
    block: "North Block",
    blockId: "blk_north",
    blockIds: ["blk_north"],
    valveIds: ["gv_03", "gv_04"],
    areaAcres: 4.0,
    startDate: isoOffsetDays(-15),
    plannedHarvestDate: isoOffsetDays(70),
    status: "active",
  };
  const cropMaize: Crop = {
    id: "crop_maize_01",
    name: "Dekalb DKC 9141 Maize",
    type: "seasonal",
    block: "East Block",
    blockId: "blk_east",
    blockIds: ["blk_east"],
    valveIds: ["gv_05"],
    areaAcres: 1.5,
    startDate: isoOffsetDays(-45),
    plannedHarvestDate: isoOffsetDays(60),
    status: "active",
  };

  const emp1: Employee = {
    id: "emp_01",
    name: "Murugan K",
    phone: "9842700101",
    role: "Irrigation & Field Lead",
    payType: "daily",
    dailyWage: 650,
    monthlySalary: 0,
    joiningDate: isoOffsetDays(-240),
    active: true,
  };
  const emp2: Employee = {
    id: "emp_02",
    name: "Selvi R",
    phone: "9842700102",
    role: "Field Worker",
    payType: "daily",
    dailyWage: 450,
    monthlySalary: 0,
    joiningDate: isoOffsetDays(-200),
    active: true,
  };
  const emp3: Employee = {
    id: "emp_03",
    name: "Senthil Kumar",
    phone: "9842700103",
    role: "Farm Supervisor & Tractor Operator",
    payType: "monthly",
    dailyWage: 0,
    monthlySalary: 18000,
    joiningDate: isoOffsetDays(-300),
    active: true,
  };

  const buyer1: MasterItem = { id: "buyer_erode", name: "Erode Copra & Grain Traders", active: true };
  const buyer2: MasterItem = { id: "buyer_modak", name: "Modakkurichi Agro Mandi", active: true };

  let seeded: ErpDatabase = {
    ...base,
    blocks: sampleBlocks,
    gateValves: sampleValves,
    crops: [base.crops[0], cropCoconut, cropSesame, cropMaize],
    buyers: [...base.buyers, buyer1, buyer2],
    employees: [emp1, emp2, emp3],
    bsOpening: {
      fixedAssets: 450000,
      loans: 100000,
      otherLiabilities: 15000,
      ownerCapital: 500000,
    },
    fertPlan: [
      {
        id: "fert_01",
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        plannedDate: isoOffsetDays(-10),
        product: "10:26:26 + Neem Cake",
        quantity: 150,
        unit: "kg",
        method: "Drip Fertigation",
        estimatedCost: 7800,
        status: "Done",
        doneDate: isoOffsetDays(-10),
        actualCost: 7800,
        linkedExpenseId: "exp_01",
      },
      {
        id: "fert_02",
        cropId: cropSesame.id,
        cropNameSnapshot: cropSesame.name,
        plannedDate: isoOffsetDays(7),
        product: "Micronutrient Foliar Spray",
        quantity: 10,
        unit: "L",
        method: "Foliar Spray",
        estimatedCost: 3200,
        status: "Planned",
      },
    ],
    expenses: [
      {
        id: "exp_01",
        date: isoOffsetDays(-10),
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        categoryId: "cat_fert",
        categoryNameSnapshot: "Fertilizer",
        amount: 7800,
        paymentMode: "UPI",
        notes: "10:26:26 + Neem drip fertigation",
      },
      {
        id: "exp_02",
        date: isoOffsetDays(-16),
        cropId: cropSesame.id,
        cropNameSnapshot: cropSesame.name,
        categoryId: "cat_seed",
        categoryNameSnapshot: "Seeds & Saplings",
        amount: 4200,
        paymentMode: "Cash",
        notes: "TMV 3 certified sesame seeds",
      },
      {
        id: "exp_03",
        date: isoOffsetDays(-35),
        cropId: cropMaize.id,
        cropNameSnapshot: cropMaize.name,
        categoryId: "cat_seed",
        categoryNameSnapshot: "Seeds & Saplings",
        amount: 6400,
        paymentMode: "UPI",
        notes: "Dekalb DKC 9141 hybrid seed bags",
      },
      {
        id: "exp_04",
        date: isoOffsetDays(-20),
        cropId: base.crops[0].id,
        cropNameSnapshot: base.crops[0].name,
        categoryId: "cat_fuel",
        categoryNameSnapshot: "Fuel & Machinery",
        amount: 5500,
        paymentMode: "UPI",
        notes: "Tractor diesel & rotavator maintenance",
      },
    ],
    revenues: [
      {
        id: "rev_01",
        date: isoOffsetDays(-8),
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        buyerId: buyer1.id,
        buyerNameSnapshot: buyer1.name,
        quantity: 3200,
        unit: "nuts",
        rate: 16,
        amount: 51200,
        amountReceived: 45000,
      },
      {
        id: "rev_02",
        date: isoOffsetDays(-40),
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        buyerId: buyer2.id,
        buyerNameSnapshot: buyer2.name,
        quantity: 2800,
        unit: "nuts",
        rate: 15,
        amount: 42000,
        amountReceived: 42000,
      },
    ],
    attendance: [
      {
        id: "att_01",
        employeeId: emp1.id,
        employeeNameSnapshot: emp1.name,
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        date: isoOffsetDays(-6),
        code: "P",
        multiplier: 1,
        lockedWage: 650,
      },
      {
        id: "att_02",
        employeeId: emp1.id,
        employeeNameSnapshot: emp1.name,
        cropId: cropSesame.id,
        cropNameSnapshot: cropSesame.name,
        date: isoOffsetDays(-5),
        code: "OT",
        multiplier: 1.5,
        lockedWage: 975,
      },
      {
        id: "att_03",
        employeeId: emp2.id,
        employeeNameSnapshot: emp2.name,
        cropId: cropSesame.id,
        cropNameSnapshot: cropSesame.name,
        date: isoOffsetDays(-6),
        code: "P",
        multiplier: 1,
        lockedWage: 450,
      },
      {
        id: "att_04",
        employeeId: emp2.id,
        employeeNameSnapshot: emp2.name,
        cropId: cropMaize.id,
        cropNameSnapshot: cropMaize.name,
        date: isoOffsetDays(-5),
        code: "H",
        multiplier: 0.5,
        lockedWage: 225,
      },
    ],
    advances: [
      {
        id: "adv_01",
        employeeId: emp1.id,
        employeeNameSnapshot: emp1.name,
        date: isoOffsetDays(-12),
        amount: 1500,
        remainingBalance: 1500,
        notes: "Festival advance",
      },
    ],
    employeeLoans: [
      {
        id: "loan_01",
        employeeId: emp3.id,
        employeeNameSnapshot: emp3.name,
        date: isoOffsetDays(-60),
        principalAmount: 20000,
        remainingBalance: 16000,
        deductionMode: "installment",
        installmentAmount: 2000,
        tenureMonths: 10,
        paymentMode: "Bank Transfer",
        status: "active",
        notes: "Medical & family loan (10 monthly installments)",
      },
      {
        id: "loan_02",
        employeeId: emp1.id,
        employeeNameSnapshot: emp1.name,
        date: isoOffsetDays(-25),
        principalAmount: 5000,
        remainingBalance: 5000,
        deductionMode: "manual",
        installmentAmount: 0,
        paymentMode: "Cash",
        status: "active",
        notes: "Two-wheeler repair loan (manual deduction)",
      },
    ],
    loanRepayments: [
      {
        id: "lrep_01",
        loanId: "loan_01",
        employeeId: emp3.id,
        employeeNameSnapshot: emp3.name,
        date: isoOffsetDays(-30),
        amount: 4000,
        source: "direct",
        paymentMode: "UPI",
        balanceAfter: 16000,
        notes: "Initial two installments paid via UPI",
      },
    ],
    inventory: [
      {
        id: "inv_01",
        name: "10:26:26 Complex Fertilizer",
        category: "Fertilizer",
        unit: "kg",
        currentStock: 100,
        reorderLevel: 150,
        unitCost: 32,
        notes: "Low stock alert active for coconut drip fertigation",
      },
      {
        id: "inv_02",
        name: "Neem Cake Powder",
        category: "Fertilizer",
        unit: "kg",
        currentStock: 240,
        reorderLevel: 100,
        unitCost: 22,
        notes: "Basal organic soil amendment",
      },
      {
        id: "inv_03",
        name: "Diesel (Farm Jerry Cans)",
        category: "Fuel",
        unit: "L",
        currentStock: 35,
        reorderLevel: 40,
        unitCost: 94,
        notes: "Tractor & brush cutter reserve",
      },
    ],
    inventoryMovements: [],
    cropBudgets: [
      {
        id: "bud_01",
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        inputsBudget: 18000,
        labourBudget: 15000,
        machineryBudget: 7000,
        notes: "Annual coconut grove operating budget",
      },
      {
        id: "bud_02",
        cropId: cropSesame.id,
        cropNameSnapshot: cropSesame.name,
        inputsBudget: 8000,
        labourBudget: 6000,
        machineryBudget: 3000,
        notes: "TMV 3 sesame seasonal budget",
      },
    ],
    equipment: [
      {
        id: "eq_01",
        name: "Mahindra Oja 3140 4WD Tractor",
        category: "Tractor",
        hoursOrKm: 420,
        serviceIntervalHours: 250,
        lastServiceDate: isoOffsetDays(-60),
        nextServiceDate: isoOffsetDays(15),
        status: "active",
        notes: "Paired with 36-blade Shaktiman rotavator (UTTO oil)",
      },
      {
        id: "eq_02",
        name: "10 HP Karvel 3-Stage Open-Well Pump",
        category: "Irrigation Pump",
        hoursOrKm: 810,
        serviceIntervalHours: 500,
        lastServiceDate: isoOffsetDays(-90),
        nextServiceDate: isoOffsetDays(30),
        status: "active",
        notes: "L&T starter + Varun smart remote controller",
      },
    ],
    maintenanceLogs: [
      {
        id: "mlog_01",
        equipmentId: "eq_01",
        equipmentNameSnapshot: "Mahindra Oja 3140 4WD Tractor",
        date: isoOffsetDays(-60),
        workDone: "Engine oil, filter & UTTO hydraulic oil check",
        cost: 4200,
        hoursAtService: 380,
        paymentMode: "UPI",
        notes: "Routine 250-hr service",
      },
    ],
    homeExpenses: [
      {
        id: "hexp_01",
        date: isoOffsetDays(-4),
        categoryId: "hcat_groc",
        categoryNameSnapshot: "Grocery",
        amount: 3450,
        paymentMode: "UPI",
        notes: "Weekly household provisions (isolated from farm P&L)",
      },
      {
        id: "hexp_02",
        date: isoOffsetDays(-2),
        categoryId: "hcat_petrol",
        categoryNameSnapshot: "Petrol & Diesel",
        amount: 2800,
        paymentMode: "UPI",
        notes: "Personal car fuel",
      },
    ],
  };


  // Expanded synthetic QA fixture: 25 employees, 7 crop records, 8 loans,
  // 78 attendance rows, settled payroll examples and household transactions.
  const extraCrops: Crop[] = [
    {
      id: "crop_groundnut_test", name: "TMV 7 Groundnut", variety: "TMV 7",
      category: "Oilseed", type: "seasonal", block: "North Block", blockId: "blk_north",
      blockIds: ["blk_north"], valveIds: ["gv_03"], areaAcres: 1.0,
      startDate: isoOffsetDays(-22), plannedHarvestDate: isoOffsetDays(78), status: "active",
    },
    {
      id: "crop_tapioca_test", name: "Koleram Tapioca", variety: "Koleram",
      category: "Root crop", type: "seasonal", block: "East Block", blockId: "blk_east",
      blockIds: ["blk_east"], valveIds: ["gv_05"], areaAcres: 0.75,
      startDate: isoOffsetDays(-12), plannedHarvestDate: isoOffsetDays(270), status: "active",
    },
    {
      id: "crop_blackgram_test", name: "VBN 8 Blackgram", variety: "VBN 8",
      category: "Pulse", type: "seasonal", block: "North Block", blockId: "blk_north",
      blockIds: ["blk_north"], valveIds: ["gv_04"], areaAcres: 0.5,
      startDate: isoOffsetDays(-8), plannedHarvestDate: isoOffsetDays(75), status: "active",
    },
  ];
  const allCrops = [base.crops[0], cropCoconut, cropSesame, cropMaize, ...extraCrops];
  const extraEmployees: Employee[] = Array.from({ length: 22 }, (_, index) => ({
    id: `emp_test_${String(index + 4).padStart(2, "0")}`,
    name: `Test Worker ${String(index + 4).padStart(2, "0")}`,
    phone: "",
    role: index % 4 === 0 ? "Irrigation Worker" : index % 3 === 0 ? "Machine Operator" : "Field Worker",
    payType: index % 7 === 0 ? "monthly" : "daily",
    dailyWage: index % 7 === 0 ? 0 : 400 + (index % 5) * 50,
    monthlySalary: index % 7 === 0 ? 14000 + (index % 3) * 1000 : 0,
    joiningDate: isoOffsetDays(-180 - index),
    active: true,
  }));
  const allEmployees = [emp1, emp2, emp3, ...extraEmployees];

  const sampleCycles: CultivationCycle[] = allCrops.slice(1).map((crop, index) => ({
    id: `cycle_test_${index + 1}`,
    cropId: crop.id,
    cropNameSnapshot: crop.name,
    variety: crop.variety ?? "",
    cycleName: `${crop.name} — Test Season`,
    blockId: crop.blockId,
    blockNameSnapshot: crop.block,
    areaAcres: crop.areaAcres,
    plantingDate: crop.startDate,
    plantingDetails: "Synthetic QA planting record",
    expectedHarvestDate: crop.plannedHarvestDate,
    expectedYield: crop.expectedYield,
    yieldUnit: crop.expectedYieldUnit ?? "kg",
    currentStage: index % 2 === 0 ? "Vegetative" : "Establishment",
    status: "active",
    notes: "Synthetic test data; not a real farm record.",
  }));
  const attendanceCodes: AttendanceCode[] = ["P", "H", "OT", "DB", "A"];
  const sampleAttendance: ErpDatabase["attendance"] = Array.from({ length: 78 }, (_, index) => {
    const employee = allEmployees[index % allEmployees.length];
    const crop = allCrops[1 + (index % (allCrops.length - 1))];
    const code = attendanceCodes[index % attendanceCodes.length];
    const multiplier = attendanceCodeToMultiplier(code);
    const dateOffset = Math.floor(index / allEmployees.length) + 1;
    const lockedWage = employee.payType === "monthly"
      ? Math.round((employee.monthlySalary / 26) * multiplier)
      : Math.round(employee.dailyWage * multiplier);
    return {
      id: `att_test_${String(index + 1).padStart(3, "0")}`,
      employeeId: employee.id,
      employeeNameSnapshot: employee.name,
      cropId: crop.id,
      cropNameSnapshot: crop.name,
      date: isoOffsetDays(-dateOffset),
      code,
      multiplier,
      lockedWage,
    };
  });
  const sampleSettlements: Settlement[] = [];
  for (let index = 0; index < 5; index += 1) {
    const attendance = sampleAttendance[index];
    const employee = allEmployees.find((e) => e.id === attendance.employeeId)!;
    const settlementId = `settlement_test_${index + 1}`;
    attendance.settlementId = settlementId;
    sampleSettlements.push({
      id: settlementId,
      employeeId: employee.id,
      employeeNameSnapshot: employee.name,
      kind: "daily",
      periodLabel: attendance.date,
      fromDate: attendance.date,
      toDate: attendance.date,
      grossAmount: attendance.lockedWage,
      advanceDeducted: 0,
      loanDeducted: 0,
      netAmount: attendance.lockedWage,
      amountPaid: attendance.lockedWage,
      status: "paid",
      paidDate: attendance.date,
      paidMode: "UPI",
    });
  }
  const extraLoans: ErpDatabase["employeeLoans"] = Array.from({ length: 6 }, (_, index) => {
    const employee = allEmployees[index + 3];
    const principal = 3000 + index * 1000;
    return {
      id: `loan_test_${index + 3}`,
      employeeId: employee.id,
      employeeNameSnapshot: employee.name,
      date: isoOffsetDays(-45 - index),
      principalAmount: principal,
      remainingBalance: principal - (index % 2 === 0 ? 500 : 0),
      deductionMode: index % 2 === 0 ? "installment" : "manual",
      installmentAmount: index % 2 === 0 ? 500 : 0,
      tenureMonths: index % 2 === 0 ? 6 : undefined,
      paymentMode: "UPI",
      status: "active",
      notes: "Synthetic QA loan record.",
    };
  });

  seeded = {
    ...seeded,
    crops: allCrops,
    employees: allEmployees,
    cultivationCycles: sampleCycles,
    cropActivities: sampleCycles.map((cycle, index) => ({
      id: `activity_test_${index + 1}`,
      date: isoOffsetDays(-index - 1),
      cycleId: cycle.id,
      cycleNameSnapshot: cycle.cycleName,
      cropId: cycle.cropId,
      cropNameSnapshot: cycle.cropNameSnapshot,
      blockId: cycle.blockId,
      blockNameSnapshot: cycle.blockNameSnapshot,
      valveId: allCrops[index + 1].valveIds?.[0],
      valveNumberSnapshot: sampleValves.find((v) => v.id === allCrops[index + 1].valveIds?.[0])?.valveNumber,
      activityType: index % 2 === 0 ? "Irrigation" : "Fertilizer application",
      description: "Synthetic QA field activity",
      quantity: 1,
      unit: "operation",
      cost: 250 + index * 50,
      paymentMode: "UPI",
      notes: "Synthetic test data; not a real farm record.",
    })),
    attendance: sampleAttendance,
    settlements: sampleSettlements.map((settlement, index) =>
      index === 0
        ? { ...settlement, amountPaid: Math.round(settlement.netAmount / 2), status: "partial" as const }
        : settlement
    ),
    employeeLoans: [...seeded.employeeLoans, ...extraLoans],
    cropIssues: [
      {
        id: "issue_test_01",
        date: isoOffsetDays(-2),
        cycleId: sampleCycles[1]?.id,
        cropNameSnapshot: cropSesame.name,
        issueType: "Leaf spot (test)",
        severity: "Medium",
        description: "Synthetic crop scouting issue for QA only.",
        remedy: "Inspect affected plants and follow local agronomy guidance.",
        cost: 0,
        status: "open",
      },
    ],
    inventoryMovements: [
      {
        id: "inv_move_test_01",
        itemId: "inv_01",
        itemNameSnapshot: "10:26:26 Complex Fertilizer",
        date: isoOffsetDays(-3),
        type: "purchase",
        quantity: 50,
        unitCost: 32,
        notes: "Synthetic QA stock purchase.",
      },
      {
        id: "inv_move_test_02",
        itemId: "inv_01",
        itemNameSnapshot: "10:26:26 Complex Fertilizer",
        date: isoOffsetDays(-1),
        type: "usage",
        quantity: 20,
        unitCost: 32,
        cropId: cropCoconut.id,
        cropNameSnapshot: cropCoconut.name,
        notes: "Synthetic QA stock usage.",
      },
    ],
  };

  return seeded;
}


// ============================================================================
// BATCH PERIOD PAYROLL WORKSHEET (ATTENDANCE BREAKDOWN + LOAN/ADV RECOVERY)
// ============================================================================

export interface PeriodPayrollPreviewRow {
  employeeId: string;
  employeeName: string;
  payType: "daily" | "monthly";
  daysPresent: number;
  daysHalf: number;
  daysOvertime: number;
  daysDouble: number;
  daysAbsent: number;
  totalEquivDays: number;
  grossAmount: number;
  openAdvanceBalance: number;
  openLoanBalance: number;
  suggestedLoanDeduction: number;
  attendanceIds: string[];
}

export function buildDailyPayrollPreview(
  db: ErpDatabase,
  fromDate: string,
  toDate: string
): PeriodPayrollPreviewRow[] {
  const byEmp = new Map<string, PeriodPayrollPreviewRow>();

  for (const att of db.attendance) {
    if (att.settlementId) continue;
    if (att.date < fromDate || att.date > toDate) continue;

    let row = byEmp.get(att.employeeId);
    if (!row) {
      const emp = db.employees.find((e) => e.id === att.employeeId);
      const openAdv = getActiveAdvanceBalance(db, att.employeeId);
      const openLoan = getActiveLoanBalance(db, att.employeeId);
      const schedInst = getScheduledLoanInstallmentDue(db, att.employeeId);
      row = {
        employeeId: att.employeeId,
        employeeName: emp?.name ?? att.employeeNameSnapshot,
        payType: emp?.payType ?? "daily",
        daysPresent: 0,
        daysHalf: 0,
        daysOvertime: 0,
        daysDouble: 0,
        daysAbsent: 0,
        totalEquivDays: 0,
        grossAmount: 0,
        openAdvanceBalance: openAdv,
        openLoanBalance: openLoan,
        suggestedLoanDeduction: Math.min(openLoan, schedInst),
        attendanceIds: [],
      };
      byEmp.set(att.employeeId, row);
    }

    if (att.code === "P") row.daysPresent += 1;
    else if (att.code === "H") row.daysHalf += 1;
    else if (att.code === "OT") row.daysOvertime += 1;
    else if (att.code === "DB") row.daysDouble += 1;
    else if (att.code === "A") row.daysAbsent += 1;

    row.totalEquivDays += att.multiplier;
    row.grossAmount += att.lockedWage;
    row.attendanceIds.push(att.id);
  }

  return Array.from(byEmp.values())
    .map((r) => ({
      ...r,
      suggestedLoanDeduction: Math.min(r.suggestedLoanDeduction, r.grossAmount),
    }))
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}

export function generateBatchDailySettlements(
  db: ErpDatabase,
  fromDate: string,
  toDate: string,
  selections: {
    employeeId: string;
    advanceRecovery: number;
    loanDeduction: number;
  }[]
): { nextDb: ErpDatabase; createdCount: number; errors: string[] } {
  let workingDb = db;
  let createdCount = 0;
  const errors: string[] = [];

  for (const sel of selections) {
    const res = createDailySettlement(
      workingDb,
      sel.employeeId,
      fromDate,
      toDate,
      sel.advanceRecovery,
      sel.loanDeduction
    );
    if (res.error) {
      errors.push(`${sel.employeeId}: ${res.error}`);
    } else {
      workingDb = res.nextDb;
      createdCount += 1;
    }
  }

  if (errors.length > 0) {
    return { nextDb: db, createdCount: 0, errors };
  }
  return { nextDb: workingDb, createdCount, errors };
}


// ============================================================================
// BLOCK & GATE VALVE BIDIRECTIONAL CROP LINKAGE HELPERS
// ============================================================================

export function canDeleteBlock(
  db: ErpDatabase,
  blockId: string
): { allowed: boolean; reason?: string } {
  const hasValves = db.gateValves.some((v) => v.blockId === blockId);
  if (hasValves) {
    return {
      allowed: false,
      reason: "Block has linked Gate Valves. Reassign or delete those valves first.",
    };
  }
  const hasCrops = db.crops.some(
    (c) => c.blockId === blockId || (c.blockIds ?? []).includes(blockId)
  );
  if (hasCrops) {
    return {
      allowed: false,
      reason: "Block is linked to one or more crops. Unlink the crops or mark block Inactive instead.",
    };
  }
  return { allowed: true };
}

export function canDeleteGateValve(
  db: ErpDatabase,
  valveId: string
): { allowed: boolean; reason?: string } {
  const usedInCrops = db.crops.some((c) => (c.valveIds ?? []).includes(valveId));
  if (usedInCrops) {
    return {
      allowed: false,
      reason: "Gate Valve is linked to active crops. Unlink it from crops or mark Inactive instead.",
    };
  }
  const usedInAct = db.cropActivities.some((a) => a.valveId === valveId);
  if (usedInAct) {
    return {
      allowed: false,
      reason: "Gate Valve has historical irrigation activity logs. Mark Inactive instead.",
    };
  }
  return { allowed: true };
}

/** Given a crop, returns all applicable FarmBlocks and GateValves. */
export function getCropInfrastructure(
  db: ErpDatabase,
  cropId: string
): { blocks: FarmBlock[]; valves: GateValve[] } {
  const crop = db.crops.find((c) => c.id === cropId);
  if (!crop) return { blocks: [], valves: [] };

  const blockIdSet = new Set<string>(crop.blockIds ?? []);
  if (crop.blockId) blockIdSet.add(crop.blockId);

  // Also match by legacy block text if no explicit blockIds exist
  if (blockIdSet.size === 0 && crop.block) {
    const matched = db.blocks.find(
      (b) => b.name.toLowerCase() === crop.block.toLowerCase()
    );
    if (matched) blockIdSet.add(matched.id);
  }

  const explicitValveIds = new Set<string>(crop.valveIds ?? []);
  // Any explicitly linked valve also implies its parent block
  for (const v of db.gateValves) {
    if (explicitValveIds.has(v.id)) {
      blockIdSet.add(v.blockId);
    }
  }

  const blocks = db.blocks.filter((b) => blockIdSet.has(b.id));
  const valves =
    explicitValveIds.size > 0
      ? db.gateValves.filter((v) => explicitValveIds.has(v.id))
      : db.gateValves.filter((v) => blockIdSet.has(v.blockId));

  return { blocks, valves };
}

/** Given a FarmBlock, returns all applicable GateValves and Crops + planted area. */
export function getBlockCropsAndValves(
  db: ErpDatabase,
  blockId: string
): {
  block?: FarmBlock;
  valves: GateValve[];
  crops: Crop[];
  plantedAcres: number;
} {
  const block = db.blocks.find((b) => b.id === blockId);
  if (!block) return { valves: [], crops: [], plantedAcres: 0 };

  const valves = db.gateValves.filter((v) => v.blockId === blockId);
  const valveIdsInBlock = new Set(valves.map((v) => v.id));

  const crops = db.crops.filter((c) => {
    if (c.isProtected || c.type === "overhead") return false;
    if (c.blockId === blockId) return true;
    if ((c.blockIds ?? []).includes(blockId)) return true;
    if ((c.valveIds ?? []).some((vid) => valveIdsInBlock.has(vid))) return true;
    if (c.block && c.block.toLowerCase() === block.name.toLowerCase()) return true;
    return false;
  });

  const plantedAcres = crops.reduce((s, c) => s + (c.areaAcres || 0), 0);
  return { block, valves, crops, plantedAcres };
}

/** Given a GateValve, returns its parent FarmBlock and all applicable Crops. */
export function getValveCropsAndBlock(
  db: ErpDatabase,
  valveId: string
): {
  valve?: GateValve;
  block?: FarmBlock;
  crops: Crop[];
} {
  const valve = db.gateValves.find((v) => v.id === valveId);
  if (!valve) return { crops: [] };

  const block = db.blocks.find((b) => b.id === valve.blockId);
  const crops = db.crops.filter((c) => {
    if (c.isProtected || c.type === "overhead") return false;
    const vIds = c.valveIds ?? [];
    if (vIds.length > 0) return vIds.includes(valveId);
    // Fallback: if crop has no explicit valveIds, inherit valves of its linked block
    if (c.blockId === valve.blockId || (c.blockIds ?? []).includes(valve.blockId)) {
      return true;
    }
    if (block && c.block && c.block.toLowerCase() === block.name.toLowerCase()) {
      return true;
    }
    return false;
  });

  return { valve, block, crops };
}

// ============================================================================
// ENTERPRISE REPORTING ENGINE (UNIT ECONOMICS, AGING, RECONCILIATION, LAND)
// ============================================================================

export interface CropUnitEconomicsRow {
  crop: Crop;
  revenue: number;
  subsidyBenefit: number;
  directExpenses: number;
  directLabour: number;
  allocatedOverhead: number;
  totalCost: number;
  profit: number;
  marginPct: number | null;
  roiPct: number | null;
  costPerAcre: number | null;
  revenuePerAcre: number | null;
  profitPerAcre: number | null;
  linkedBlocksCount: number;
  linkedValvesCount: number;
}

export interface BuyerAgingRow {
  buyerId: string;
  buyerName: string;
  invoiceCount: number;
  totalBilled: number;
  totalReceived: number;
  pending: number;
  bucket0to30: number;
  bucket31to60: number;
  bucket60Plus: number;
}

export interface CategorySpendRow {
  category: string;
  txCount: number;
  amount: number;
  sharePct: number;
}

export interface PaymentModeRow {
  mode: string;
  outflow: number;
  sharePct: number;
}

export interface PayrollReconciliationRow {
  employee: Employee;
  grossWagesEarned: number;
  advancesIssued: number;
  advancesRecovered: number;
  openAdvance: number;
  loansDisbursed: number;
  loansRepaid: number;
  openLoan: number;
  settlementsPaid: number;
  settlementsDue: number;
  unsettledAttendanceWages: number;
}

export interface BlockUtilizationRow {
  block: FarmBlock;
  valves: GateValve[];
  valveAreaTotal: number;
  crops: Crop[];
  plantedAcres: number;
  utilizationPct: number;
}

export interface EnterpriseReportsBundle {
  totalRevenue: number;
  totalReceived: number;
  collectionRatePct: number;
  totalExpenses: number;
  totalLabour: number;
  netOperatingProfit: number;
  cropEconomics: CropUnitEconomicsRow[];
  buyerAging: BuyerAgingRow[];
  categorySpend: CategorySpendRow[];
  paymentModeSplit: PaymentModeRow[];
  payrollReconciliation: PayrollReconciliationRow[];
  blockUtilization: BlockUtilizationRow[];
}

export function computeEnterpriseReports(
  db: ErpDatabase,
  fromDate = "",
  toDate = "",
  cropIdFilter = ""
): EnterpriseReportsBundle {
  const inRange = (d: string) => {
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const filteredRevs = db.revenues.filter(
    (r) => inRange(r.date) && (!cropIdFilter || r.cropId === cropIdFilter)
  );
  const filteredExps = db.expenses.filter(
    (e) => inRange(e.date) && (!cropIdFilter || e.cropId === cropIdFilter)
  );
  const filteredAtt = db.attendance.filter(
    (a) => inRange(a.date) && (!cropIdFilter || a.cropId === cropIdFilter)
  );
  const filteredMonthlySets = db.settlements.filter(
    (s) => s.kind === "monthly" && s.status !== "cancelled" && inRange(s.fromDate)
  );

  // Build temporary filtered DB view for accurate Crop P&L
  const cropMap = new Map<string, Crop>();
  db.crops.forEach((c) => cropMap.set(c.id, c));

  let totalRevenue = 0;
  let totalReceived = 0;
  const revByCrop = new Map<string, number>();
  for (const r of filteredRevs) {
    totalRevenue += r.amount;
    totalReceived += r.amountReceived;
    revByCrop.set(r.cropId, (revByCrop.get(r.cropId) ?? 0) + r.amount);
  }

  let directExpenses = 0;
  let overheadExpenses = 0;
  const directExpByCrop = new Map<string, number>();
  const catMap = new Map<string, { amount: number; count: number }>();
  const modeMap = new Map<string, number>();

  for (const e of filteredExps) {
    const prevCat = catMap.get(e.categoryNameSnapshot) ?? { amount: 0, count: 0 };
    catMap.set(e.categoryNameSnapshot, { amount: prevCat.amount + e.amount, count: prevCat.count + 1 });
    modeMap.set(e.paymentMode, (modeMap.get(e.paymentMode) ?? 0) + e.amount);

    const crop = cropMap.get(e.cropId);
    if (crop?.type === "overhead" || crop?.isProtected) {
      overheadExpenses += e.amount;
    } else {
      directExpenses += e.amount;
      directExpByCrop.set(e.cropId, (directExpByCrop.get(e.cropId) ?? 0) + e.amount);
    }
  }

  let directLabour = 0;
  let overheadAttLabour = 0;
  const directLabByCrop = new Map<string, number>();
  for (const a of filteredAtt) {
    const crop = cropMap.get(a.cropId);
    if (crop?.type === "overhead" || crop?.isProtected) {
      overheadAttLabour += a.lockedWage;
    } else {
      directLabour += a.lockedWage;
      directLabByCrop.set(a.cropId, (directLabByCrop.get(a.cropId) ?? 0) + a.lockedWage);
    }
  }

  const monthlySalaryPool = cropIdFilter
    ? 0
    : filteredMonthlySets.reduce((acc, s) => acc + s.grossAmount, 0);

  const overheadPool = overheadExpenses + overheadAttLabour + monthlySalaryPool;
  const allocatableCrops = db.crops.filter(
    (c) =>
      c.type !== "overhead" &&
      !c.isProtected &&
      (!cropIdFilter || c.id === cropIdFilter)
  );
  const subsidyByCrop = new Map<string, number>();
  for (const sub of (db.cropSubsidies ?? []).filter(x=>inRange(x.date) && (!cropIdFilter || x.cropId===cropIdFilter))) {
    const benefit = sub.kind === "cash" ? sub.amount : Math.max(0,(sub.marketCost??0)-(sub.subsidisedCost??0));
    subsidyByCrop.set(sub.cropId,(subsidyByCrop.get(sub.cropId)??0)+benefit);
  }
  const totalAllocRev = allocatableCrops.reduce((s, c) => s + (revByCrop.get(c.id) ?? 0) + (subsidyByCrop.get(c.id)??0), 0);

  const cropEconomics: CropUnitEconomicsRow[] = allocatableCrops.map((crop) => {
    const revenue = revByCrop.get(crop.id) ?? 0;
    const subsidyBenefit = subsidyByCrop.get(crop.id) ?? 0;
    const performanceRevenue = revenue + subsidyBenefit;
    const dExp = directExpByCrop.get(crop.id) ?? 0;
    const dLab = directLabByCrop.get(crop.id) ?? 0;
    const share =
      allocatableCrops.length === 0
        ? 0
        : totalAllocRev > 0
        ? performanceRevenue / totalAllocRev
        : 1 / allocatableCrops.length;
    const allocatedOverhead = overheadPool * share;
    const totalCost = dExp + dLab + allocatedOverhead;
    const profit = performanceRevenue - totalCost;
    const roiPct = totalCost > 0 ? (profit / totalCost) * 100 : null;
    const marginPct = performanceRevenue > 0 ? (profit / performanceRevenue) * 100 : null;
    const area = crop.areaAcres > 0 ? crop.areaAcres : null;
    const infra = getCropInfrastructure(db, crop.id);

    return {
      crop,
      revenue,
      subsidyBenefit,
      directExpenses: dExp,
      directLabour: dLab,
      allocatedOverhead,
      totalCost,
      profit,
      marginPct,
      roiPct,
      costPerAcre: area ? totalCost / area : null,
      revenuePerAcre: area ? performanceRevenue / area : null,
      profitPerAcre: area ? profit / area : null,
      linkedBlocksCount: infra.blocks.length,
      linkedValvesCount: infra.valves.length,
    };
  });

  // Buyer Aging Report
  const nowMs = new Date(`${todayIso()}T00:00:00`).getTime();
  const buyerMap = new Map<string, BuyerAgingRow>();
  for (const r of filteredRevs) {
    const pending = Math.max(0, r.amount - r.amountReceived);
    const ageDays = Math.max(
      0,
      Math.floor((nowMs - new Date(`${r.date}T00:00:00`).getTime()) / 86400000)
    );
    let b = buyerMap.get(r.buyerId);
    if (!b) {
      b = {
        buyerId: r.buyerId,
        buyerName: r.buyerNameSnapshot,
        invoiceCount: 0,
        totalBilled: 0,
        totalReceived: 0,
        pending: 0,
        bucket0to30: 0,
        bucket31to60: 0,
        bucket60Plus: 0,
      };
      buyerMap.set(r.buyerId, b);
    }
    b.invoiceCount += 1;
    b.totalBilled += r.amount;
    b.totalReceived += r.amountReceived;
    b.pending += pending;
    if (pending > 0) {
      if (ageDays <= 30) b.bucket0to30 += pending;
      else if (ageDays <= 60) b.bucket31to60 += pending;
      else b.bucket60Plus += pending;
    }
  }
  const buyerAging = Array.from(buyerMap.values()).sort((a, b) => b.pending - a.pending || b.totalBilled - a.totalBilled);

  // Category Spend & Payment Mode Split
  const totalExpenses = directExpenses + overheadExpenses;
  const categorySpend: CategorySpendRow[] = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      txCount: info.count,
      amount: info.amount,
      sharePct: totalExpenses > 0 ? (info.amount / totalExpenses) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const paymentModeSplit: PaymentModeRow[] = Array.from(modeMap.entries())
    .map(([mode, outflow]) => ({
      mode,
      outflow,
      sharePct: totalExpenses > 0 ? (outflow / totalExpenses) * 100 : 0,
    }))
    .sort((a, b) => b.outflow - a.outflow);

  // Employee-wise Payroll, Advances & Loan Reconciliation
  const payrollReconciliation: PayrollReconciliationRow[] = db.employees.map((emp) => {
    const empAtt = db.attendance.filter((a) => a.employeeId === emp.id);
    const empSets = db.settlements.filter((s) => s.employeeId === emp.id && s.status !== "cancelled");
    const unsettledAttendanceWages = empAtt
      .filter((a) => !a.settlementId)
      .reduce((s, a) => s + a.lockedWage, 0);
    const settledGross = empSets.reduce((s, x) => s + x.grossAmount, 0);
    const grossWagesEarned = settledGross + unsettledAttendanceWages;

    const empAdvs = db.advances.filter((a) => a.employeeId === emp.id);
    const advancesIssued = empAdvs.reduce((s, a) => s + a.amount, 0);
    const openAdvance = empAdvs.reduce((s, a) => s + a.remainingBalance, 0);
    const advancesRecovered = Math.max(0, advancesIssued - openAdvance);

    const empLoans = db.employeeLoans.filter((l) => l.employeeId === emp.id);
    const loansDisbursed = empLoans.reduce((s, l) => s + l.principalAmount, 0);
    const openLoan = empLoans.reduce((s, l) => s + l.remainingBalance, 0);
    const loansRepaid = Math.max(0, loansDisbursed - openLoan);

    const settlementsPaid = empSets
      .filter((s) => s.status === "paid")
      .reduce((s, x) => s + x.netAmount, 0);
    const settlementsDue = empSets
      .filter((s) => s.status === "due" || s.status === "partial")
      .reduce((s, x) => s + Math.max(0, x.netAmount - (x.amountPaid ?? 0)), 0);

    return {
      employee: emp,
      grossWagesEarned,
      advancesIssued,
      advancesRecovered,
      openAdvance,
      loansDisbursed,
      loansRepaid,
      openLoan,
      settlementsPaid,
      settlementsDue,
      unsettledAttendanceWages,
    };
  });

  // Block & Gate Valve Utilization Summary
  const blockUtilization: BlockUtilizationRow[] = db.blocks.map((blk) => {
    const info = getBlockCropsAndValves(db, blk.id);
    const valveAreaTotal = info.valves.reduce((s, v) => s + (v.areaServedAcres ?? 0), 0);
    const utilizationPct =
      blk.totalAreaAcres > 0 ? Math.min(100, (info.plantedAcres / blk.totalAreaAcres) * 100) : 0;
    return {
      block: blk,
      valves: info.valves,
      valveAreaTotal,
      crops: info.crops,
      plantedAcres: info.plantedAcres,
      utilizationPct,
    };
  });

  const totalLabour = directLabour + overheadAttLabour + monthlySalaryPool;
  const netOperatingProfit = totalRevenue - totalExpenses - totalLabour;
  const collectionRatePct = totalRevenue > 0 ? (totalReceived / totalRevenue) * 100 : 100;

  return {
    totalRevenue,
    totalReceived,
    collectionRatePct,
    totalExpenses,
    totalLabour,
    netOperatingProfit,
    cropEconomics,
    buyerAging,
    categorySpend,
    paymentModeSplit,
    payrollReconciliation,
    blockUtilization,
  };
}


// ============================================================================
// UNIFIED FARM TASK BOARD (C4), CROP BUDGETS (C2), & WHATSAPP SHARE (C5)
// ============================================================================

export interface UnifiedFarmTask {
  id: string;
  category: "Fertilizer" | "Harvest" | "Payroll" | "Receivable" | "Inventory" | "Equipment";
  title: string;
  subtitle: string;
  dueDate?: string;
  priority: "high" | "medium" | "low";
  targetTab: "crops" | "payroll" | "reports" | "ops";
}

export function computeUnifiedTasks(db: ErpDatabase): UnifiedFarmTask[] {
  const tasks: UnifiedFarmTask[] = [];
  const today = todayIso();

  for (const f of db.fertPlan) {
    if (f.status !== "Planned") continue;
    const days = daysUntilDate(f.plannedDate);
    if (days !== null && days <= 14) {
      tasks.push({
        id: `task_fert_${f.id}`,
        category: "Fertilizer",
        title: `${f.product} — ${f.cropNameSnapshot}`,
        subtitle: `${f.quantity} ${f.unit} (${f.method}) · Est. ${formatINR(f.estimatedCost)}`,
        dueDate: f.plannedDate,
        priority: days <= 2 ? "high" : "medium",
        targetTab: "crops",
      });
    }
  }

  for (const c of db.crops) {
    if (c.status !== "active" || !c.plannedHarvestDate) continue;
    const days = daysUntilDate(c.plannedHarvestDate);
    if (days !== null && days <= 21) {
      tasks.push({
        id: `task_harv_${c.id}`,
        category: "Harvest",
        title: `Planned Harvest: ${c.name}`,
        subtitle: `${c.block} · ${c.areaAcres} ac (${days <= 0 ? "Due now" : `${days}d left`})`,
        dueDate: c.plannedHarvestDate,
        priority: days <= 5 ? "high" : "medium",
        targetTab: "crops",
      });
    }
  }

  for (const s of db.settlements) {
    if (s.status === "due" || s.status === "partial") {
      const rem = Math.max(0, s.netAmount - (s.amountPaid ?? 0));
      tasks.push({
        id: `task_pay_${s.id}`,
        category: "Payroll",
        title: `Pay ${s.employeeNameSnapshot} (${s.periodLabel})`,
        subtitle: `Pending payout: ${formatINR(rem)}`,
        dueDate: s.toDate,
        priority: "high",
        targetTab: "payroll",
      });
    }
  }

  for (const r of db.revenues) {
    const pending = Math.max(0, r.amount - r.amountReceived);
    if (pending > 0) {
      tasks.push({
        id: `task_rec_${r.id}`,
        category: "Receivable",
        title: `Collect ${formatINR(pending)} from ${r.buyerNameSnapshot}`,
        subtitle: `${r.cropNameSnapshot} sale on ${r.date}`,
        dueDate: r.date,
        priority: "medium",
        targetTab: "reports",
      });
    }
  }

  for (const item of db.inventory) {
    if (item.currentStock <= item.reorderLevel) {
      tasks.push({
        id: `task_inv_${item.id}`,
        category: "Inventory",
        title: `Reorder ${item.name}`,
        subtitle: `Stock: ${item.currentStock} ${item.unit} (Reorder level: ${item.reorderLevel} ${item.unit})`,
        priority: "high",
        targetTab: "ops",
      });
    }
  }

  for (const eq of db.equipment) {
    if (eq.status !== "active" || !eq.nextServiceDate) continue;
    const days = daysUntilDate(eq.nextServiceDate);
    if (days !== null && days <= 21) {
      tasks.push({
        id: `task_eq_${eq.id}`,
        category: "Equipment",
        title: `Service Due: ${eq.name}`,
        subtitle: `Current: ${eq.hoursOrKm} hrs · Next service: ${eq.nextServiceDate}`,
        dueDate: eq.nextServiceDate,
        priority: days <= 3 ? "high" : "low",
        targetTab: "ops",
      });
    }
  }

  return tasks.sort((a, b) => {
    const pRank = { high: 0, medium: 1, low: 2 };
    if (pRank[a.priority] !== pRank[b.priority]) return pRank[a.priority] - pRank[b.priority];
    return (a.dueDate ?? today).localeCompare(b.dueDate ?? today);
  });
}

export interface CropBudgetVsActualRow {
  budget: ErpDatabase["cropBudgets"][number];
  totalBudget: number;
  actualSpent: number;
  remaining: number;
  usedPct: number;
  isOverrun: boolean;
}

export function computeCropBudgetsVsActual(db: ErpDatabase): CropBudgetVsActualRow[] {
  const rep = computeEnterpriseReports(db);
  return db.cropBudgets.map((b) => {
    const econ = rep.cropEconomics.find((c) => c.crop.id === b.cropId);
    const totalBudget = b.inputsBudget + b.labourBudget + b.machineryBudget;
    const actualSpent = econ ? econ.directExpenses + econ.directLabour : 0;
    const remaining = totalBudget - actualSpent;
    const usedPct = totalBudget > 0 ? (actualSpent / totalBudget) * 100 : 0;
    return {
      budget: b,
      totalBudget,
      actualSpent,
      remaining,
      usedPct,
      isOverrun: actualSpent > totalBudget,
    };
  });
}

export async function shareToWhatsApp(title: string, text: string): Promise<void> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text });
      return;
    } catch {
      // Fallback to WhatsApp URL
    }
  }
  const encoded = encodeURIComponent(text);
  window.open(`https://wa.me/?text=${encoded}`, "_blank", "noopener,noreferrer");
}
