import type { ErpDatabase } from "./types";

export type DataQualitySeverity = "error" | "warning" | "info";
export interface DataQualityIssue {
  code: string;
  severity: DataQualitySeverity;
  entity: string;
  recordId?: string;
  message: string;
  suggestedAction: string;
}
export interface DataQualityReport {
  checkedAt: string;
  counts: { errors: number; warnings: number; info: number };
  issues: DataQualityIssue[];
}

const finiteNonNegative = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0;
const validDate = (s: unknown): boolean =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00`));

/** Read-only integrity scan. It never edits, repairs, or deletes farm records. */
export function auditFarmData(db: ErpDatabase): DataQualityReport {
  const issues: DataQualityIssue[] = [];
  const add = (issue: DataQualityIssue) => issues.push(issue);
  const uniqueIds = (rows: Array<{ id: string }>, entity: string) => {
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row.id || seen.has(row.id)) add({ code: "DUPLICATE_OR_EMPTY_ID", severity: "error", entity, recordId: row.id, message: `${entity} contains a missing or duplicate record ID.`, suggestedAction: "Export a backup and resolve duplicate IDs before editing these records." });
      seen.add(row.id);
    }
  };
  const checkMoney = (rows: Array<{ id: string; amount?: number; cost?: number; amountReceived?: number; quantity?: number; rate?: number }>, entity: string) => {
    for (const row of rows) {
      for (const key of ["amount", "cost", "amountReceived", "quantity", "rate"] as const) {
        const value = row[key];
        if (value !== undefined && !Number.isFinite(value)) add({ code: "NON_FINITE_VALUE", severity: "error", entity, recordId: row.id, message: `${key} is not a finite number.`, suggestedAction: "Review the record and correct the value using the original source document." });
        else if (typeof value === "number" && value < 0) add({ code: "NEGATIVE_VALUE", severity: "warning", entity, recordId: row.id, message: `${key} is negative.`, suggestedAction: "Confirm whether this is an intentional adjustment or an incorrect entry." });
      }
    }
  };
  const collections: Array<[string, Array<{ id: string }>]> = [
    ["blocks", db.blocks], ["gateValves", db.gateValves], ["crops", db.crops], ["cultivationCycles", db.cultivationCycles],
    ["cropActivities", db.cropActivities], ["cropPhotos", db.cropPhotos ?? []], ["cropSubsidies", db.cropSubsidies ?? []], ["cropIssues", db.cropIssues], ["fertPlan", db.fertPlan], ["expenses", db.expenses],
    ["revenues", db.revenues], ["employees", db.employees], ["attendance", db.attendance], ["advances", db.advances],
    ["employeeLoans", db.employeeLoans], ["loanRepayments", db.loanRepayments], ["settlements", db.settlements],
    ["inventory", db.inventory], ["inventoryMovements", db.inventoryMovements], ["equipment", db.equipment], ["maintenanceLogs", db.maintenanceLogs],
  ];
  for (const [name, rows] of collections) uniqueIds(rows, name);
  checkMoney(db.expenses, "expenses"); checkMoney(db.revenues, "revenues");
  checkMoney(db.homeExpenses, "homeExpenses"); checkMoney(db.cropActivities, "cropActivities"); checkMoney(db.cropSubsidies ?? [], "cropSubsidies");

  const cropIds = new Set(db.crops.map(x => x.id));
  const blockIds = new Set(db.blocks.map(x => x.id));
  const employeeIds = new Set(db.employees.map(x => x.id));
  const valveIds = new Set(db.gateValves.map(x => x.id));
  const loanIds = new Set(db.employeeLoans.map(x => x.id));
  const expenseIds = new Set(db.expenses.map(x => x.id));
  const ref = (ok: boolean, code: string, entity: string, id: string, label: string) => {
    if (!ok) add({ code, severity: "error", entity, recordId: id, message: `${label} refers to a record that does not exist.`, suggestedAction: "Review the relationship; do not delete the source record until its history is understood." });
  };
  for (const v of db.gateValves) ref(blockIds.has(v.blockId), "ORPHAN_VALVE_BLOCK", "gateValves", v.id, "Valve block");
  for (const c of db.crops) {
    if (c.blockId) ref(blockIds.has(c.blockId), "ORPHAN_CROP_BLOCK", "crops", c.id, "Crop block");
    for (const id of c.valveIds ?? []) ref(valveIds.has(id), "ORPHAN_CROP_VALVE", "crops", c.id, "Crop valve");
    if (!finiteNonNegative(c.areaAcres)) add({ code: "INVALID_CROP_AREA", severity: "error", entity: "crops", recordId: c.id, message: "Crop area is missing, negative or invalid.", suggestedAction: "Confirm the measured area and enter it in acres." });
  }
  for (const photo of db.cropPhotos ?? []) {
    ref(cropIds.has(photo.cropId), "ORPHAN_CROP_PHOTO", "cropPhotos", photo.id, "Crop photo");
    if (!validDate(photo.date)) add({ code: "INVALID_CROP_PHOTO_DATE", severity: "error", entity: "cropPhotos", recordId: photo.id, message: "Crop photo date is invalid.", suggestedAction: "Correct the photo date using the field record." });
  }
  for (const subsidy of db.cropSubsidies ?? []) {
    ref(cropIds.has(subsidy.cropId), "ORPHAN_CROP_SUBSIDY", "cropSubsidies", subsidy.id, "Crop subsidy");
    if (!validDate(subsidy.date)) add({ code: "INVALID_SUBSIDY_DATE", severity: "error", entity: "cropSubsidies", recordId: subsidy.id, message: "Subsidy date is invalid.", suggestedAction: "Correct the date from the subsidy approval or receipt." });
    if (subsidy.kind === "input" && (!finiteNonNegative(subsidy.marketCost) || !finiteNonNegative(subsidy.subsidisedCost))) add({ code: "INVALID_SUBSIDY_INPUT_COST", severity: "error", entity: "cropSubsidies", recordId: subsidy.id, message: "Subsidised input market or paid cost is invalid.", suggestedAction: "Enter non-negative market and paid amounts." });
    if (subsidy.kind === "input" && (subsidy.subsidisedCost ?? 0) > (subsidy.marketCost ?? 0)) add({ code: "SUBSIDY_COST_EXCEEDS_MARKET", severity: "error", entity: "cropSubsidies", recordId: subsidy.id, message: "Subsidised input cost exceeds the market cost.", suggestedAction: "Check the market value and amount paid." });
  }
  for (const c of db.cultivationCycles) {
    ref(cropIds.has(c.cropId), "ORPHAN_CYCLE_CROP", "cultivationCycles", c.id, "Cycle crop");
    if (c.blockId) ref(blockIds.has(c.blockId), "ORPHAN_CYCLE_BLOCK", "cultivationCycles", c.id, "Cycle block");
    if (!validDate(c.plantingDate)) add({ code: "INVALID_PLANTING_DATE", severity: "error", entity: "cultivationCycles", recordId: c.id, message: "Planting date is invalid.", suggestedAction: "Correct the date using the farm record." });
  }
  for (const a of db.attendance) {
    ref(employeeIds.has(a.employeeId), "ORPHAN_ATTENDANCE_EMPLOYEE", "attendance", a.id, "Attendance employee");
    if (a.cropId) ref(cropIds.has(a.cropId), "ORPHAN_ATTENDANCE_CROP", "attendance", a.id, "Attendance crop");
    if (!validDate(a.date)) add({ code: "INVALID_ATTENDANCE_DATE", severity: "error", entity: "attendance", recordId: a.id, message: "Attendance date is invalid.", suggestedAction: "Correct the date after checking the attendance register." });
    if (!finiteNonNegative(a.lockedWage)) add({ code: "INVALID_LOCKED_WAGE", severity: "error", entity: "attendance", recordId: a.id, message: "Locked wage is invalid.", suggestedAction: "Review the employee wage and attendance multiplier before correction." });
  }
  for (const s of db.settlements) {
    ref(employeeIds.has(s.employeeId), "ORPHAN_SETTLEMENT_EMPLOYEE", "settlements", s.id, "Settlement employee");
    const paid = s.amountPaid ?? (s.status === "paid" ? s.netAmount : 0);
    if (![s.grossAmount, s.advanceDeducted, s.loanDeducted, s.netAmount, paid].every(finiteNonNegative)) add({ code: "INVALID_SETTLEMENT_AMOUNT", severity: "error", entity: "settlements", recordId: s.id, message: "Settlement contains a missing, negative or invalid amount.", suggestedAction: "Reconcile the settlement against attendance and payment proof." });
    if (paid > s.netAmount + 0.01) add({ code: "OVERPAID_SETTLEMENT", severity: "error", entity: "settlements", recordId: s.id, message: "Amount paid exceeds net settlement amount.", suggestedAction: "Check duplicate payments or incorrect settlement edits." });
    if (s.advanceDeducted + s.loanDeducted + (s.otherDeductions ?? 0) > s.grossAmount + 0.01) add({ code: "DEDUCTIONS_EXCEED_GROSS", severity: "error", entity: "settlements", recordId: s.id, message: "Deductions exceed gross wages.", suggestedAction: "Review deductions and payroll calculation." });
  }
  for (const a of db.advAlloc) {
    ref(db.settlements.some(s => s.id === a.settlementId), "ORPHAN_ADVANCE_ALLOCATION_SETTLEMENT", "advAlloc", a.id, "Advance allocation settlement");
    ref(db.advances.some(x => x.id === a.advanceId), "ORPHAN_ADVANCE_ALLOCATION_ADVANCE", "advAlloc", a.id, "Advance allocation advance");
    if (!finiteNonNegative(a.amountRecovered)) add({ code: "INVALID_ADVANCE_ALLOCATION", severity: "error", entity: "advAlloc", recordId: a.id, message: "Advance recovery amount is invalid.", suggestedAction: "Reconcile the allocation against the settlement and advance." });
  }
  for (const r of db.loanRepayments) {
    ref(loanIds.has(r.loanId), "ORPHAN_LOAN_REPAYMENT", "loanRepayments", r.id, "Loan repayment");
    if (!finiteNonNegative(r.amount)) add({ code: "INVALID_LOAN_REPAYMENT", severity: "error", entity: "loanRepayments", recordId: r.id, message: "Loan repayment amount is invalid.", suggestedAction: "Review the repayment proof and loan statement." });
  }
  for (const m of db.inventoryMovements) {
    ref(db.inventory.some(i => i.id === m.itemId), "ORPHAN_INVENTORY_MOVEMENT", "inventoryMovements", m.id, "Inventory item");
    if (!finiteNonNegative(m.quantity) || !finiteNonNegative(m.unitCost)) add({ code: "INVALID_STOCK_MOVEMENT", severity: "error", entity: "inventoryMovements", recordId: m.id, message: "Stock movement quantity or unit cost is invalid.", suggestedAction: "Verify the source invoice or issue record." });
  }
  for (const m of db.maintenanceLogs) {
    ref(db.equipment.some(e => e.id === m.equipmentId), "ORPHAN_MAINTENANCE_EQUIPMENT", "maintenanceLogs", m.id, "Maintenance equipment");
    if (m.linkedExpenseId) ref(expenseIds.has(m.linkedExpenseId), "ORPHAN_MAINTENANCE_EXPENSE", "maintenanceLogs", m.id, "Maintenance expense");
  }
  for (const i of db.inventory) {
    if (!finiteNonNegative(i.currentStock) || !finiteNonNegative(i.reorderLevel) || !finiteNonNegative(i.unitCost)) add({ code: "INVALID_INVENTORY_MASTER", severity: "error", entity: "inventory", recordId: i.id, message: "Inventory stock, reorder level or unit cost is invalid.", suggestedAction: "Review the item master and movement history." });
  }
  const errors = issues.filter(x => x.severity === "error").length;
  const warnings = issues.filter(x => x.severity === "warning").length;
  const info = issues.filter(x => x.severity === "info").length;
  return { checkedAt: new Date().toISOString(), counts: { errors, warnings, info }, issues };
}
