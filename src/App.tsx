import React, { Component, ErrorInfo, ReactNode, useEffect, useMemo, useState } from "react";
import { AppLanguage, LANGUAGE_STORAGE_KEY, t, translateExactPhrase } from "./i18n";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  LayoutDashboard,
  ArrowLeftRight,
  Users,
  HandCoins,
  Sprout,
  FileSpreadsheet,
  Home as HomeIcon,
  Settings,
  IndianRupee,
  TrendingDown,
  Wallet,
  Lock,
  Download,
  Upload,
  Plus,
  Pencil,
  Trash2,
  Printer,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Gauge,
  Copy,
  Share2,
  Camera,
  Sparkles,
  Menu as MenuIcon,
  Gift,
} from "lucide-react";
import {
  AttendanceCode,
  Crop,
  CropType,
  Employee,
  EmployeeLoan,
  ErpDatabase,
  FarmBlock,
  GateValve,
  LoanDeductionMode,
  OperationalStatus,
  PaymentMode,
  PayType,
  Settlement,
} from "./types";
import { QuickEntryModal } from "./QuickEntryModal";
import { auditFarmData } from "./dataQuality";
import { OpsHub } from "./OpsHub";
import { DEFAULT_GEMINI_MODEL, diagnoseCropIssueImage } from "./aiClient";
import {
  buildDailyPayrollPreview,
  shareToWhatsApp,
  generateBatchDailySettlements,
  MigrationDatasetType,
  parseRawUploadToRows,
  PeriodPayrollPreviewRow,
} from "./engine";
import {
  activeEmployeesForDate,
  addEmployeeLoan,
  applyMigratedRows,
  attendanceCodeToMultiplier,
  autoMapHeaders,
  detectDatasetType,
  generateSampleTestDatabase,
  cancelUnpaidSettlement,
  canDeleteBlock,
  canDeleteCrop,
  canDeleteEmployee,
  canDeleteGateValve,
  canDeleteMasterItem,
  computeBalanceSheet,
  computeDashboard,
  computeEnterpriseReports,
  getBlockCropsAndValves,
  getCropInfrastructure,
  getValveCropsAndBlock,
  createDailySettlement,
  createInitialDatabase,
  createMonthlySettlement,
  daysUntilDate,
  exportCsvRows,
  formatINR,
  formatIndianNumber,
  getActiveAdvanceBalance,
  getActiveLoanBalance,
  getFinancialYearLabel,
  getScheduledLoanInstallmentDue,
  markFertilizerDone,
  markSettlementsPaid,
  migrateDatabase,
  migrateLegacyBackup,
  recordDirectLoanRepayment,
  todayIso,
  uid,
  undoSettlementPayment,
  updateEmployeeLoanPlan,
} from "./engine";
import {
  decryptPayload,
  encryptPayload,
  EncryptedEnvelope,
  hasEncryptedVault,
  loadEncryptedVault,
  saveEncryptedVault,
  wipeEncryptedVault,
  listManualBackups,
  saveManualBackupSnapshot,
  ManualBackupSnapshot,
} from "./secureStore";

type TabKey =
  | "dashboard"
  | "menu"
  | "backup"
  | "transactions"
  | "payroll"
  | "loans"
  | "crops"
  | "ops"
  | "reports"
  | "home"
  | "masters";

const AUTO_LOCK_MS = 2 * 60 * 1000;

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || "Unexpected application error." };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("NSN ERP ErrorBoundary:", error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="lock-screen">
          <div className="lock-card">
            <h2 style={{ marginTop: 0, color: "#B91C1C" }}>Application Recovery</h2>
            <p style={{ color: "#475569" }}>{this.state.message}</p>
            <button
              className="btn-primary"
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ErpShell />
    </AppErrorBoundary>
  );
}

function ErpShell() {
  const [language, setLanguage] = useState<AppLanguage>(() => {
    try { return localStorage.getItem(LANGUAGE_STORAGE_KEY) === "ta" ? "ta" : "en"; } catch { return "en"; }
  });
  useEffect(() => {
    try { localStorage.setItem(LANGUAGE_STORAGE_KEY, language); } catch { /* storage may be unavailable */ }
    document.documentElement.lang = language === "ta" ? "ta-IN" : "en-IN";
    const root = document.querySelector(".app-shell");
    if (!root) return;
    const translateNode = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const original = node.textContent ?? "";
        const trimmed = original.trim();
        if (trimmed && trimmed.length < 100) {
          const translated = translateExactPhrase(trimmed, language);
          if (translated !== trimmed) node.textContent = original.replace(trimmed, translated);
        }
      } else if (node instanceof HTMLElement) {
        for (const attr of ["aria-label", "title", "placeholder"]) {
          const value = node.getAttribute(attr);
          if (value) {
            const translated = translateExactPhrase(value, language);
            if (translated !== value) node.setAttribute(attr, translated);
          }
        }
        if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node.isContentEditable) return;
        node.childNodes.forEach(translateNode);
      }
    };
    root.childNodes.forEach(translateNode);
    const observer = new MutationObserver((records) => records.forEach((record) => {
      if (record.type === "characterData" && record.target.parentElement?.closest("input,textarea,[contenteditable=true]")) return;
      record.addedNodes.forEach(translateNode);
      if (record.type === "characterData") translateNode(record.target);
    }));
    observer.observe(root, {subtree:true, childList:true, characterData:true});
    return () => observer.disconnect();
  }, [language]);
  const [hasVault, setHasVault] = useState<boolean | null>(null);
  const [envelope, setEnvelope] = useState<EncryptedEnvelope | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [passphraseHint, setPassphraseHint] = useState("");
  const [authError, setAuthError] = useState("");
  const [showForgotPanel, setShowForgotPanel] = useState(false);
  const [showQuickModal, setShowQuickModal] = useState(false);
  const [attSelectedIds, setAttSelectedIds] = useState<Record<string, boolean>>({});
  const [scoutCropId, setScoutCropId] = useState("");
  const [scoutNotes, setScoutNotes] = useState("");
  const [scoutLoading, setScoutLoading] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [geminiModelInput, setGeminiModelInput] = useState(DEFAULT_GEMINI_MODEL);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [recoveryBackupPassword, setRecoveryBackupPassword] = useState("");
  const [db, setDb] = useState<ErpDatabase | null>(null);
  const [manualBackups, setManualBackups] = useState<ManualBackupSnapshot[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [notice, setNotice] = useState("");

  // Transaction form state
  const [expDate, setExpDate] = useState(todayIso());
  const [expCropId, setExpCropId] = useState("");
  const [expCatId, setExpCatId] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expMode, setExpMode] = useState<PaymentMode>("Cash");
  const [expNotes, setExpNotes] = useState("");

  const [revDate, setRevDate] = useState(todayIso());
  const [revCropId, setRevCropId] = useState("");
  const [revBuyerId, setRevBuyerId] = useState("");
  const [revQty, setRevQty] = useState("");
  const [revUnit, setRevUnit] = useState("kg");
  const [revRate, setRevRate] = useState("");
  const [revReceived, setRevReceived] = useState("");

  const [txSearch, setTxSearch] = useState("");
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [editingRevenueId, setEditingRevenueId] = useState<string | null>(null);
  const [txFrom, setTxFrom] = useState("");
  const [txTo, setTxTo] = useState("");

  // Payroll form state
  const [attDate, setAttDate] = useState(todayIso());
  const [attCropId, setAttCropId] = useState("");
  const [attCodes, setAttCodes] = useState<Record<string, AttendanceCode>>({});

  const [advEmpId, setAdvEmpId] = useState("");
  const [advDate, setAdvDate] = useState(todayIso());
  const [advAmount, setAdvAmount] = useState("");
  const [advNotes, setAdvNotes] = useState("");

  // Daily settlement + integrated loan deduction state
  const [setEmpId, setSetEmpId] = useState("");
  const [setFrom, setSetFrom] = useState(todayIso());
  const [setTo, setSetTo] = useState(todayIso());
  const [setAdvRecovery, setSetAdvRecovery] = useState("0");
  const [setLoanDedType, setSetLoanDedType] = useState<"installment" | "manual">("installment");
  const [setLoanDedAmount, setSetLoanDedAmount] = useState("0");

  // Monthly settlement + integrated loan deduction state
  const [monthlyEmpId, setMonthlyEmpId] = useState("");
  const [monthlyPeriod, setMonthlyPeriod] = useState(todayIso().slice(0, 7));
  const [monthlyGross, setMonthlyGross] = useState("");
  const [monthlyAdvRec, setMonthlyAdvRec] = useState("0");
  const [monthlyLoanDedType, setMonthlyLoanDedType] = useState<"installment" | "manual">("installment");
  const [monthlyLoanDedAmount, setMonthlyLoanDedAmount] = useState("0");

  // Batch period payroll worksheet state
  const [batchFrom, setBatchFrom] = useState(todayIso());
  const [batchTo, setBatchTo] = useState(todayIso());
  const [batchPreview, setBatchPreview] = useState<PeriodPayrollPreviewRow[]>([]);
  const [batchSelected, setBatchSelected] = useState<Record<string, boolean>>({});
  const [batchAdvRec, setBatchAdvRec] = useState<Record<string, string>>({});
  const [batchLoanRec, setBatchLoanRec] = useState<Record<string, string>>({});

  const [selectedSetIds, setSelectedSetIds] = useState<string[]>([]);
  const [payDate, setPayDate] = useState(todayIso());
  const [payMode, setPayMode] = useState<PaymentMode>("UPI");

  // Loans & Advances Module state
  const [loanSubTab, setLoanSubTab] = useState<"loans" | "advances" | "employee_ledger">("loans");
  const [loanEmpId, setLoanEmpId] = useState("");
  const [loanDate, setLoanDate] = useState(todayIso());
  const [loanPrincipal, setLoanPrincipal] = useState("");
  const [loanMode, setLoanMode] = useState<LoanDeductionMode>("installment");
  const [loanInstallment, setLoanInstallment] = useState("");
  const [loanTenure, setLoanTenure] = useState("");
  const [loanPayMode, setLoanPayMode] = useState<PaymentMode>("Bank Transfer");
  const [loanNotes, setLoanNotes] = useState("");
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null);

  // Direct Loan Repayment form state
  const [repayLoanId, setRepayLoanId] = useState("");
  const [repayDate, setRepayDate] = useState(todayIso());
  const [repayAmount, setRepayAmount] = useState("");
  const [repayPayMode, setRepayPayMode] = useState<PaymentMode>("Cash");
  const [repayNotes, setRepayNotes] = useState("");

  // Employee-wise Loan & Advance Statement filter
  const [ledgerEmpId, setLedgerEmpId] = useState("");

  // Crop & Fertilizer state
  const [cropName, setCropName] = useState("");
  const [cropType, setCropType] = useState<CropType>("seasonal");
  const [cropBlock, setCropBlock] = useState("");
  const [cropArea, setCropArea] = useState("");
  const [cropStart, setCropStart] = useState(todayIso());
  const [cropHarvest, setCropHarvest] = useState("");
  const [cropSelectedBlockIds, setCropSelectedBlockIds] = useState<string[]>([]);
  const [cropSelectedValveIds, setCropSelectedValveIds] = useState<string[]>([]);
  const [editingCropId, setEditingCropId] = useState<string | null>(null);
  const [cropDetailId, setCropDetailId] = useState("");
  const [cropPhotoDate, setCropPhotoDate] = useState(todayIso());
  const [cropPhotoNotes, setCropPhotoNotes] = useState("");
  const [cropSubsidyId, setCropSubsidyId] = useState("");
  const [subsidyDate, setSubsidyDate] = useState(todayIso());
  const [subsidyScheme, setSubsidyScheme] = useState("");
  const [subsidyKind, setSubsidyKind] = useState<"cash" | "input">("cash");
  const [subsidyAmount, setSubsidyAmount] = useState("");
  const [subsidyItem, setSubsidyItem] = useState("");
  const [subsidyMarketCost, setSubsidyMarketCost] = useState("");
  const [subsidyPaidCost, setSubsidyPaidCost] = useState("");

  // Bidirectional Crop <-> Block <-> Gate Valve Explorer state
  const [infraLookupMode, setInfraLookupMode] = useState<"crop" | "block" | "valve">("crop");
  const [infraLookupId, setInfraLookupId] = useState("");

  // Block Master form state
  const [blkName, setBlkName] = useState("");
  const [blkLocation, setBlkLocation] = useState("");
  const [blkArea, setBlkArea] = useState("");
  const [blkSoil, setBlkSoil] = useState("Red Loam");
  const [blkWater, setBlkWater] = useState("Open Well");
  const [blkIrrigation, setBlkIrrigation] = useState("Drip Irrigation");
  const [blkStatus, setBlkStatus] = useState<OperationalStatus>("active");
  const [editingBlkId, setEditingBlkId] = useState<string | null>(null);

  // Gate Valve Master form state
  const [gvNumber, setGvNumber] = useState("");
  const [gvBlockId, setGvBlockId] = useState("");
  const [gvAreaServed, setGvAreaServed] = useState("");
  const [gvSize, setGvSize] = useState("2.5 inch");
  const [gvType, setGvType] = useState("Solenoid / Ball Valve");
  const [gvWater, setGvWater] = useState("Open Well");
  const [gvZone, setGvZone] = useState("");
  const [gvStatus, setGvStatus] = useState<OperationalStatus>("active");
  const [gvNotes, setGvNotes] = useState("");
  const [editingGvId, setEditingGvId] = useState<string | null>(null);

  // Enterprise Reports Center state
  const [reportSubTab, setReportSubTab] = useState<
    "unit_economics" | "cash_spend" | "aging" | "payroll_recon" | "balance_land" | "crop_detail" | "block_detail" | "valve_detail" | "activity_detail"
  >("unit_economics");
  const [repFrom, setRepFrom] = useState("");
  const [repTo, setRepTo] = useState("");
  const [repCropFilter, setRepCropFilter] = useState("");

  const [fertCropId, setFertCropId] = useState("");
  const [fertDate, setFertDate] = useState(todayIso());
  const [fertProduct, setFertProduct] = useState("");
  const [fertQty, setFertQty] = useState("");
  const [fertUnit, setFertUnit] = useState("kg");
  const [fertMethod, setFertMethod] = useState("Drip / Soil");
  const [fertEstCost, setFertEstCost] = useState("");

  // Home expense state
  const [homeDate, setHomeDate] = useState(todayIso());
  const [homeCatId, setHomeCatId] = useState("");
  const [homeAmount, setHomeAmount] = useState("");
  const [homeMode, setHomeMode] = useState<PaymentMode>("UPI");
  const [homeNotes, setHomeNotes] = useState("");

  // Masters: Employees & simple masters + Edit/Delete state
  const [empName, setEmpName] = useState("");
  const [empPhone, setEmpPhone] = useState("");
  const [empRole, setEmpRole] = useState("Field Worker");
  const [empPayType, setEmpPayType] = useState<PayType>("daily");
  const [empDailyWage, setEmpDailyWage] = useState("");
  const [empMonthlySal, setEmpMonthlySal] = useState("");
  const [empJoinDate, setEmpJoinDate] = useState(todayIso());
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);

  const [newExpCatName, setNewExpCatName] = useState("");
  const [editingExpCatId, setEditingExpCatId] = useState<string | null>(null);

  const [newBuyerName, setNewBuyerName] = useState("");
  const [editingBuyerId, setEditingBuyerId] = useState<string | null>(null);

  const [newHomeCatName, setNewHomeCatName] = useState("");
  const [editingHomeCatId, setEditingHomeCatId] = useState<string | null>(null);

  const [businessNameInput, setBusinessNameInput] = useState("");
  const [backupPassword, setBackupPassword] = useState("");

  // Data Migration (CSV / JSON auto-mapper) state
  const [migDatasetType, setMigDatasetType] = useState<MigrationDatasetType>("auto");
  const [migDetectedType, setMigDetectedType] = useState<Exclude<MigrationDatasetType, "auto">>("expenses");
  const [migHeaders, setMigHeaders] = useState<string[]>([]);
  const [migRows, setMigRows] = useState<Record<string, string>[]>([]);
  const [migMapping, setMigMapping] = useState<Record<string, string>>({});
  const [migFileName, setMigFileName] = useState("");

  useEffect(() => {
    (async () => {
      const exists = await hasEncryptedVault();
      const env = await loadEncryptedVault();
      setHasVault(exists);
      setEnvelope(env);
    })();
  }, []);

  useEffect(() => {
    if (!db) return;
    if (!expCropId && db.crops[0]) setExpCropId(db.crops[0].id);
    if (!expCatId && db.expCats[0]) setExpCatId(db.expCats[0].id);
    if (!revCropId) {
      const firstCrop = db.crops.find((c) => c.type !== "overhead") ?? db.crops[0];
      if (firstCrop) setRevCropId(firstCrop.id);
    }
    if (!revBuyerId && db.buyers[0]) setRevBuyerId(db.buyers[0].id);
    if (!attCropId) {
      const firstCrop = db.crops.find((c) => c.type !== "overhead") ?? db.crops[0];
      if (firstCrop) setAttCropId(firstCrop.id);
    }
    if (!fertCropId) {
      const firstCrop = db.crops.find((c) => c.type !== "overhead") ?? db.crops[0];
      if (firstCrop) setFertCropId(firstCrop.id);
    }
    if (!homeCatId && db.homeCats[0]) setHomeCatId(db.homeCats[0].id);
    if (!ledgerEmpId && db.employees[0]) setLedgerEmpId(db.employees[0].id);
    if (!gvBlockId && db.blocks[0]) setGvBlockId(db.blocks[0].id);
    if (!scoutCropId && db.crops[0]) setScoutCropId(db.crops[0].id);
    if (!cropDetailId && db.crops.find(c=>!c.isProtected)) setCropDetailId(db.crops.find(c=>!c.isProtected)!.id);
    setGeminiKeyInput(db.settings.geminiApiKey ?? "");
    setGeminiModelInput(db.settings.geminiModel ?? DEFAULT_GEMINI_MODEL);
    setBusinessNameInput(db.settings.businessName);
  }, [db]);

  // Auto-calculate scheduled monthly installment when employee or mode changes in Daily Settlement
  useEffect(() => {
    if (!db || !setEmpId) {
      setSetLoanDedAmount("0");
      return;
    }
    if (setLoanDedType === "installment") {
      const scheduled = getScheduledLoanInstallmentDue(db, setEmpId);
      setSetLoanDedAmount(String(scheduled));
    }
  }, [db, setEmpId, setLoanDedType]);

  // Auto-calculate scheduled monthly installment when employee or mode changes in Monthly Settlement
  useEffect(() => {
    if (!db || !monthlyEmpId) {
      setMonthlyLoanDedAmount("0");
      return;
    }
    if (monthlyLoanDedType === "installment") {
      const scheduled = getScheduledLoanInstallmentDue(db, monthlyEmpId);
      setMonthlyLoanDedAmount(String(scheduled));
    }
  }, [db, monthlyEmpId, monthlyLoanDedType]);

  useEffect(() => {
    if (!db || !activeKey) return;
    let cancelled = false;
    (async () => {
      try {
        const envNext = await encryptPayload(JSON.stringify(db), activeKey, undefined, envelope?.hint);
        if (!cancelled) {
          await saveEncryptedVault(envNext);
          setEnvelope(envNext);
          setHasVault(true);
        }
      } catch (err) {
        console.error("Failed to save vault:", err);
        if (!cancelled) setNotice("Warning: the latest changes could not be saved to this device. Export a backup and free browser storage before continuing.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, activeKey]);

  useEffect(() => {
    if (!db) return;
    let hiddenAt: number | null = null;
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
      } else if (document.visibilityState === "visible" && hiddenAt !== null) {
        if (Date.now() - hiddenAt >= AUTO_LOCK_MS) {
          lockVault();
        }
        hiddenAt = null;
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [db]);

  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    listManualBackups()
      .then((items) => { if (!cancelled) setManualBackups(items); })
      .catch((err) => console.error("Could not load manual backups:", err));
    return () => { cancelled = true; };
  }, [db !== null]);

  async function restoreManualBackup(snapshot: ManualBackupSnapshot): Promise<void> {
    if (!activeKey) return;
    try {
      const plain = await decryptPayload(snapshot.envelope, activeKey);
      const restored = migrateDatabase(JSON.parse(plain) as Partial<ErpDatabase>);
      const confirmed = window.confirm(
        `Restore manual backup "${snapshot.label}" from ${new Date(snapshot.createdAt).toLocaleString()}? Current data will be replaced.`
      );
      if (!confirmed) return;
      setDb(restored);
      setNotice(`Restored manual backup "${snapshot.label}".`);
    } catch {
      setNotice("Could not restore this manual backup. The current vault was not changed.");
    }
  }

  function lockVault(): void {
    setDb(null);
    setActiveKey("");
    setPassphrase("");
    setConfirmPassphrase("");
    setAuthError("");
    setShowForgotPanel(false);
    setResetConfirmText("");
  }

  async function handleCreateVault(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setAuthError("");
    if (passphrase.length < 8) {
      setAuthError("Passphrase must be at least 8 characters.");
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setAuthError("Passphrases do not match.");
      return;
    }
    const fresh = createInitialDatabase("NSN Farms");
    const envNext = await encryptPayload(
      JSON.stringify(fresh),
      passphrase,
      undefined,
      passphraseHint.trim() || undefined
    );
    await saveEncryptedVault(envNext);
    setEnvelope(envNext);
    setHasVault(true);
    setActiveKey(passphrase);
    setDb(fresh);
    setPassphrase("");
    setConfirmPassphrase("");
    setPassphraseHint("");
  }

  async function handleForgotResetVault(): Promise<void> {
    setAuthError("");
    if (resetConfirmText.trim().toUpperCase() !== "RESET") {
      setAuthError('Type RESET in the box below to confirm wiping the locked vault.');
      return;
    }
    await wipeEncryptedVault();
    setEnvelope(null);
    setHasVault(false);
    setShowForgotPanel(false);
    setResetConfirmText("");
    setPassphrase("");
    setConfirmPassphrase("");
    setAuthError("");
  }

  async function handleResetAndRestoreBackup(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    setAuthError("");
    if (passphrase.length < 8) {
      setAuthError("Enter a new passphrase (min. 8 characters) above before selecting a backup file.");
      e.target.value = "";
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setAuthError("New passphrase and confirmation do not match.");
      e.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      let rawDb: Partial<ErpDatabase>;
      if (parsed.encryptedBackup && parsed.envelope) {
        if (recoveryBackupPassword.trim().length < 8) {
          setAuthError("This backup is encrypted. Enter its backup password (min. 8 chars) first.");
          e.target.value = "";
          return;
        }
        const plainJson = await decryptPayload(parsed.envelope, recoveryBackupPassword.trim());
        rawDb = JSON.parse(plainJson);
      } else {
        rawDb = parsed;
      }
      const migrated = (rawDb as Record<string, unknown>).transactions
        ? migrateLegacyBackup(rawDb as Record<string, unknown>)
        : migrateDatabase(rawDb);
      const envNext = await encryptPayload(
        JSON.stringify(migrated),
        passphrase,
        undefined,
        passphraseHint.trim() || undefined
      );
      await saveEncryptedVault(envNext);
      setEnvelope(envNext);
      setHasVault(true);
      setActiveKey(passphrase);
      setDb(migrated);
      setShowForgotPanel(false);
      setPassphrase("");
      setConfirmPassphrase("");
      setPassphraseHint("");
      setRecoveryBackupPassword("");
      setNotice("Vault reset with new passphrase and backup restored cleanly.");
    } catch {
      setAuthError("Could not restore backup file. Check the JSON file or backup password.");
    }
    e.target.value = "";
  }

  async function handleUnlockVault(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setAuthError("");
    if (!envelope) return;
    try {
      const jsonText = await decryptPayload(envelope, passphrase);
      const parsed = migrateDatabase(JSON.parse(jsonText) as Partial<ErpDatabase>);
      setActiveKey(passphrase);
      setDb(parsed);
      setPassphrase("");
    } catch {
      setAuthError("Incorrect passphrase. Decryption failed.");
    }
  }

  const dashboard = useMemo(() => (db ? computeDashboard(db) : null), [db]);
  const balanceSheet = useMemo(() => (db ? computeBalanceSheet(db) : null), [db]);
  const dataQualityReport = useMemo(() => (db ? auditFarmData(db) : null), [db]);
  const enterpriseReports = useMemo(
    () => (db ? computeEnterpriseReports(db, repFrom, repTo, repCropFilter) : null),
    [db, repFrom, repTo, repCropFilter]
  );

  if (hasVault === null) {
    return <div className="lock-screen"><div className="lock-card">Loading vault...</div></div>;
  }

  if (!db) {
    return (
      <div className="lock-screen">
        <div className="lock-card">
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#1B4332" }}>
            <Lock size={22} />
            <h2 style={{ margin: 0 }}>
              {hasVault ? "NSN Farms ERP Unlock" : "Create Encrypted Vault"}
            </h2>
          </div>
          <p style={{ fontSize: "0.86rem", color: "#64748b" }}>
            All data is encrypted locally on this device (AES-256-GCM, PBKDF2 250,000 iterations).
            No data leaves your device.
          </p>
          {!hasVault ? (
            <form onSubmit={handleCreateVault} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="field">
                <label>Create Passphrase (min. 8 characters)</label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Confirm Passphrase</label>
                <input
                  type="password"
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Passphrase Hint (optional — shown if you forget)</label>
                <input
                  type="text"
                  value={passphraseHint}
                  onChange={(e) => setPassphraseHint(e.target.value)}
                  placeholder="e.g. Farm name + birth year"
                />
              </div>
              {authError && <div className="pill pill-warn">{authError}</div>}
              <button type="submit" className="btn-primary">Create & Open ERP</button>
            </form>
          ) : !showForgotPanel ? (
            <form onSubmit={handleUnlockVault} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="field">
                <label>Enter Passphrase</label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  required
                />
              </div>
              {envelope?.hint && (
                <div style={{ fontSize: "0.8rem", color: "#475569" }}>
                  <strong>Hint:</strong> {envelope.hint}
                </div>
              )}
              {authError && <div className="pill pill-warn">{authError}</div>}
              <button type="submit" className="btn-primary">Unlock</button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowForgotPanel(true);
                  setAuthError("");
                  setPassphrase("");
                  setConfirmPassphrase("");
                }}
              >
                Forgot Passphrase?
              </button>
            </form>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="pill pill-warn" style={{ borderRadius: 10, padding: "10px 12px", lineHeight: 1.4 }}>
                Because this app uses local AES-256-GCM encryption with no server, a forgotten passphrase cannot be recovered. You can reset the vault and optionally restore a saved JSON backup.
              </div>
              {envelope?.hint && (
                <div style={{ fontSize: "0.82rem", color: "#334155" }}>
                  <strong>Saved Hint:</strong> {envelope.hint}
                </div>
              )}

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: 8, color: "#163829" }}>
                  Option 1: Reset with New Passphrase & Restore Backup JSON
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <input
                    type="password"
                    placeholder="New Passphrase (min. 8 characters)"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                  />
                  <input
                    type="password"
                    placeholder="Confirm New Passphrase"
                    value={confirmPassphrase}
                    onChange={(e) => setConfirmPassphrase(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="New Passphrase Hint (optional)"
                    value={passphraseHint}
                    onChange={(e) => setPassphraseHint(e.target.value)}
                  />
                  <input
                    type="password"
                    placeholder="Backup file password (leave blank if plain JSON)"
                    value={recoveryBackupPassword}
                    onChange={(e) => setRecoveryBackupPassword(e.target.value)}
                  />
                  <label className="btn-primary" style={{ margin: 0 }}>
                    <Upload size={15} /> Reset & Restore Backup JSON
                    <input type="file" accept=".json,application/json" hidden onChange={handleResetAndRestoreBackup} />
                  </label>
                </div>
              </div>

              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: 8, color: "#c24135" }}>
                  Option 2: Wipe Locked Vault & Start Fresh
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <input
                    type="text"
                    placeholder='Type RESET to confirm erasing local vault'
                    value={resetConfirmText}
                    onChange={(e) => setResetConfirmText(e.target.value)}
                  />
                  <button type="button" className="btn-danger" onClick={handleForgotResetVault}>
                    Wipe Locked Vault & Create New Passphrase
                  </button>
                </div>
              </div>

              {authError && <div className="pill pill-warn">{authError}</div>}

              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowForgotPanel(false);
                  setAuthError("");
                  setResetConfirmText("");
                }}
              >
                Back to Unlock
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const daysSinceBackup = db.settings.lastBackupAt
    ? Math.floor((Date.now() - new Date(db.settings.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24))
    : null;
  const needsBackupReminder = daysSinceBackup === null || daysSinceBackup >= 7;

  // --- Transactions ---
  function addExpense(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const amt = Number(expAmount);
    if (!amt || amt <= 0) return;
    const crop = db.crops.find((c) => c.id === expCropId) ?? db.crops[0];
    const cat = db.expCats.find((c) => c.id === expCatId) ?? db.expCats[0];
    const expenseRecord = { id: editingExpenseId ?? uid("exp"), date: expDate, cropId: crop.id, cropNameSnapshot: crop.name, categoryId: cat?.id ?? "cat_misc", categoryNameSnapshot: cat?.name ?? "Misc", amount: amt, paymentMode: expMode, notes: expNotes.trim() };
    setDb({ ...db, expenses: editingExpenseId ? db.expenses.map(x => x.id === editingExpenseId ? expenseRecord : x) : [expenseRecord, ...db.expenses] });
    setExpAmount(""); setExpNotes(""); setEditingExpenseId(null);
    setNotice(editingExpenseId ? "Expense updated." : "Farm expense recorded.");
  }

  function deleteExpense(id: string): void {
    if (!db) return;
    setDb({ ...db, expenses: db.expenses.filter((x) => x.id !== id) });
  }

  function addRevenue(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const qty = Number(revQty);
    const rate = Number(revRate);
    if (!qty || qty <= 0 || !rate || rate <= 0) return;
    const amount = qty * rate;
    const received = revReceived === "" ? amount : Math.max(0, Math.min(amount, Number(revReceived)));
    const crop = db.crops.find((c) => c.id === revCropId) ?? db.crops[0];
    const buyer = db.buyers.find((b) => b.id === revBuyerId) ?? db.buyers[0];
    const revenueRecord = { id: editingRevenueId ?? uid("rev"), date: revDate, cropId: crop.id, cropNameSnapshot: crop.name, buyerId: buyer?.id ?? "buyer_local", buyerNameSnapshot: buyer?.name ?? "Buyer", quantity: qty, unit: revUnit, rate, amount, amountReceived: received };
    setDb({ ...db, revenues: editingRevenueId ? db.revenues.map(x => x.id === editingRevenueId ? revenueRecord : x) : [revenueRecord, ...db.revenues] });
    setRevQty(""); setRevRate(""); setRevReceived(""); setEditingRevenueId(null);
    setNotice(editingRevenueId ? "Revenue transaction updated." : "Harvest revenue recorded.");
  }

  function deleteRevenue(id: string): void {
    if (!db) return;
    setDb({ ...db, revenues: db.revenues.filter((x) => x.id !== id) });
  }

  // --- Payroll & Integrated Loans/Advances ---
  function cycleAttendanceCode(empId: string, current: AttendanceCode): void {
    const order: AttendanceCode[] = ["P", "H", "OT", "DB", "A"];
    const next = order[(order.indexOf(current) + 1) % order.length];
    setAttCodes({ ...attCodes, [empId]: next });
  }

  function handleCopyYesterdayCrew(): void {
    if (!db) return;
    const d = new Date(`${attDate}T00:00:00`);
    d.setDate(d.getDate() - 1);
    const yest = d.toISOString().slice(0, 10);
    const yestRecs = db.attendance.filter((a) => a.date === yest);
    if (yestRecs.length === 0) {
      setNotice(`No attendance entries found on ${yest} to copy.`);
      return;
    }
    const nextSel: Record<string, boolean> = {};
    const nextCodes: Record<string, AttendanceCode> = { ...attCodes };
    for (const r of yestRecs) {
      nextSel[r.employeeId] = true;
      nextCodes[r.employeeId] = r.code;
    }
    setAttSelectedIds(nextSel);
    setAttCodes(nextCodes);
    setNotice(`Copied ${yestRecs.length} workers from ${yest}. Tap Save Attendance to confirm.`);
  }

  async function handleScoutPhotoUpload(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file || !db) return;
    setScoutLoading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read photo."));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(",")[1] ?? "";
      const crop = db.crops.find((c) => c.id === scoutCropId) ?? db.crops[0];
      const diag = await diagnoseCropIssueImage(
        db.settings.geminiApiKey ?? "",
        db.settings.geminiModel ?? DEFAULT_GEMINI_MODEL,
        base64,
        file.type || "image/jpeg",
        crop?.name ?? "Crop",
        scoutNotes
      );
      setDb({
        ...db,
        cropIssues: [
          {
            id: uid("iss"),
            date: todayIso(),
            cropNameSnapshot: crop?.name ?? "Crop",
            issueType: diag.issueType,
            severity: diag.severity,
            description: diag.description,
            remedy: diag.remedy,
            cost: 0,
            status: "open",
          },
          ...db.cropIssues,
        ],
      });
      setScoutNotes("");
      setNotice(`AI Diagnosis logged: ${diag.issueType} (${diag.severity} severity).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Crop scouting AI failed.");
    } finally {
      setScoutLoading(false);
      e.target.value = "";
    }
  }

  function saveBatchAttendance(): void {
    if (!db) return;
    const crop = db.crops.find((c) => c.id === attCropId) ?? db.crops[0];
    const allDaily = activeEmployeesForDate(db.employees, attDate).filter(
      (e) => e.payType === "daily"
    );
    const hasExplicitSelection = Object.keys(attSelectedIds).length > 0;
    const activeDaily = hasExplicitSelection
      ? allDaily.filter((e) => Boolean(attSelectedIds[e.id]))
      : allDaily;
    if (activeDaily.length === 0) {
      setNotice("No workers selected. Select at least one worker before saving attendance.");
      return;
    }
    const updatedAtt = [...db.attendance];

    for (const emp of activeDaily) {
      const existingIdx = updatedAtt.findIndex(
        (a) => a.employeeId === emp.id && a.date === attDate
      );
      if (existingIdx >= 0 && updatedAtt[existingIdx].settlementId) {
        continue;
      }
      const code = attCodes[emp.id] ?? "P";
      const mult = attendanceCodeToMultiplier(code);
      const lockedWage = emp.dailyWage * mult;
      const record = {
        id: existingIdx >= 0 ? updatedAtt[existingIdx].id : uid("att"),
        employeeId: emp.id,
        employeeNameSnapshot: emp.name,
        cropId: crop.id,
        cropNameSnapshot: crop.name,
        date: attDate,
        code,
        multiplier: mult,
        lockedWage,
      };
      if (existingIdx >= 0) updatedAtt[existingIdx] = record;
      else updatedAtt.unshift(record);
    }

    setDb({ ...db, attendance: updatedAtt });
    setNotice(`Batch attendance saved for ${attDate}.`);
  }

  function addAdvance(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const amt = Number(advAmount);
    const emp = db.employees.find((x) => x.id === advEmpId);
    if (!emp || !amt || amt <= 0) return;
    setDb({
      ...db,
      advances: [
        {
          id: uid("adv"),
          employeeId: emp.id,
          employeeNameSnapshot: emp.name,
          date: advDate,
          amount: amt,
          remainingBalance: amt,
          notes: advNotes.trim(),
        },
        ...db.advances,
      ],
    });
    setAdvAmount("");
    setAdvNotes("");
    setNotice(`Advance of ${formatINR(amt)} recorded for ${emp.name}.`);
  }

  function handleCreateDailySettlement(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const loanDed = Number(setLoanDedAmount) || 0;
    const res = createDailySettlement(
      db,
      setEmpId,
      setFrom,
      setTo,
      Number(setAdvRecovery) || 0,
      loanDed
    );
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setDb(res.nextDb);
    setNotice(
      "Daily settlement generated; attendance locked, advances recovered FIFO, and loan repayment recorded."
    );
  }

  function handleCreateMonthlySettlement(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const emp = db.employees.find((x) => x.id === monthlyEmpId);
    const gross = monthlyGross ? Number(monthlyGross) : emp?.monthlySalary ?? 0;
    const loanDed = Number(monthlyLoanDedAmount) || 0;
    const res = createMonthlySettlement(
      db,
      monthlyEmpId,
      monthlyPeriod,
      gross,
      Number(monthlyAdvRec) || 0,
      loanDed
    );
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setDb(res.nextDb);
    setMonthlyGross("");
    setMonthlyAdvRec("0");
    setNotice("Monthly salary settlement created and loan repayment updated.");
  }

  function handleBuildBatchPreview(): void {
    if (!db) return;
    const rows = buildDailyPayrollPreview(db, batchFrom, batchTo);
    setBatchPreview(rows);

    const nextSel: Record<string, boolean> = {};
    const nextAdv: Record<string, string> = {};
    const nextLoan: Record<string, string> = {};
    for (const r of rows) {
      nextSel[r.employeeId] = true;
      nextAdv[r.employeeId] = "0";
      nextLoan[r.employeeId] = String(r.suggestedLoanDeduction);
    }
    setBatchSelected(nextSel);
    setBatchAdvRec(nextAdv);
    setBatchLoanRec(nextLoan);

    if (rows.length === 0) {
      setNotice(`No unsettled attendance found between ${batchFrom} and ${batchTo}.`);
    } else {
      setNotice(`Loaded ${rows.length} employees with unsettled attendance for ${batchFrom} to ${batchTo}.`);
    }
  }

  function handleRunBatchSettlements(): void {
    if (!db) return;
    const selections = batchPreview
      .filter((r) => batchSelected[r.employeeId])
      .map((r) => ({
        employeeId: r.employeeId,
        advanceRecovery: Number(batchAdvRec[r.employeeId]) || 0,
        loanDeduction: Number(batchLoanRec[r.employeeId]) || 0,
      }));

    if (selections.length === 0) {
      setNotice("Select at least one employee to generate settlements.");
      return;
    }

    const res = generateBatchDailySettlements(db, batchFrom, batchTo, selections);
    if (res.errors.length > 0) {
      setNotice(`Batch not committed. No settlements were saved. Please correct: ${res.errors.join("; ")}`);
      return;
    }
    setDb(res.nextDb);
    setBatchPreview([]);
    setNotice(
      `Generated ${res.createdCount} wage settlements (${batchFrom} to ${batchTo}). Attendance locked and loan/advance balances updated.`
    );
  }

  function generatePayslipPdf(s: Settlement): void {
    if (!db) return;
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFontSize(16);
    doc.text(db.settings.businessName, 14, 18);
    doc.setFontSize(11);
    doc.text("Wage Settlement / Payslip Receipt", 14, 25);
    autoTable(doc, {
      startY: 32,
      head: [["Field", "Details"]],
      body: [
        ["Settlement ID", s.id],
        ["Employee", s.employeeNameSnapshot],
        ["Pay Kind", s.kind.toUpperCase()],
        ["Period", s.periodLabel],
        ["Gross Wages", formatINR(s.grossAmount)],
        ["Advance Recovered", formatINR(s.advanceDeducted)],
        ["Loan Deduction", formatINR(s.loanDeducted ?? 0)],
        ["Net Payable", formatINR(s.netAmount)],
        ["Remaining Loan Balance", formatINR(getActiveLoanBalance(db, s.employeeId))],
        ["Status", s.status.toUpperCase()],
        ["Paid Date / Mode", s.status === "paid" ? `${s.paidDate ?? ""} (${s.paidMode ?? ""})` : "Pending"],
      ],
    });
    doc.save(`payslip_${s.employeeNameSnapshot.replace(/\s+/g, "_")}_${s.periodLabel}.pdf`);
  }

  // --- Loans Module Handlers ---
  function handleSaveLoan(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    if (editingLoanId) {
      setDb(
        updateEmployeeLoanPlan(
          db,
          editingLoanId,
          loanMode,
          Number(loanInstallment) || 0,
          loanNotes
        )
      );
      setEditingLoanId(null);
      setLoanNotes("");
      setLoanInstallment("");
      setNotice("Employee loan deduction settings updated.");
      return;
    }

    const res = addEmployeeLoan(db, {
      employeeId: loanEmpId,
      date: loanDate,
      principalAmount: Number(loanPrincipal) || 0,
      deductionMode: loanMode,
      installmentAmount: Number(loanInstallment) || 0,
      tenureMonths: Number(loanTenure) || undefined,
      paymentMode: loanPayMode,
      notes: loanNotes,
    });
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setDb(res.nextDb);
    setLoanPrincipal("");
    setLoanInstallment("");
    setLoanTenure("");
    setLoanNotes("");
    setNotice("Employee loan disbursed and recorded.");
  }

  function startEditLoan(loan: EmployeeLoan): void {
    setEditingLoanId(loan.id);
    setLoanEmpId(loan.employeeId);
    setLoanMode(loan.deductionMode);
    setLoanInstallment(String(loan.installmentAmount || ""));
    setLoanNotes(loan.notes);
  }

  function handleDirectRepayment(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const res = recordDirectLoanRepayment(
      db,
      repayLoanId,
      repayDate,
      Number(repayAmount) || 0,
      repayPayMode,
      repayNotes
    );
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setDb(res.nextDb);
    setRepayAmount("");
    setRepayNotes("");
    setNotice("Direct loan repayment recorded and balance updated.");
  }

  function exportEmployeeLoanStatementPdf(empId: string): void {
    if (!db) return;
    const emp = db.employees.find((e) => e.id === empId);
    if (!emp) return;
    const empLoans = db.employeeLoans.filter((l) => l.employeeId === empId);
    const empReps = db.loanRepayments.filter((r) => r.employeeId === empId);
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFontSize(16);
    doc.text(`${db.settings.businessName} — Employee Loan & Repayment Ledger`, 14, 16);
    doc.setFontSize(11);
    doc.text(
      `Employee: ${emp.name} (${emp.role}) | Outstanding Loan: ${formatINR(
        getActiveLoanBalance(db, empId)
      )} | Open Advance: ${formatINR(getActiveAdvanceBalance(db, empId))}`,
      14,
      23
    );

    autoTable(doc, {
      startY: 29,
      head: [["Loan ID", "Date", "Principal", "Mode", "Monthly Inst.", "Remaining", "Status"]],
      body: empLoans.map((l) => [
        l.id,
        l.date,
        formatINR(l.principalAmount),
        l.deductionMode.toUpperCase(),
        l.deductionMode === "installment" ? formatINR(l.installmentAmount) : "Manual",
        formatINR(l.remainingBalance),
        l.status.toUpperCase(),
      ]),
    });

    autoTable(doc, {
      startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8,
      head: [["Date", "Loan ID", "Source", "Period / Mode", "Repaid", "Balance After", "Notes"]],
      body: empReps.map((r) => [
        r.date,
        r.loanId,
        r.source.toUpperCase(),
        r.source === "payroll" ? r.periodLabel ?? "Payroll" : r.paymentMode ?? "Direct",
        formatINR(r.amount),
        formatINR(r.balanceAfter),
        r.notes,
      ]),
    });

    doc.save(`loan_ledger_${emp.name.replace(/\s+/g, "_")}_${todayIso()}.pdf`);
  }

  // --- Blocks & Gate Valves ---
  function saveBlock(e: React.FormEvent): void {
    e.preventDefault();
    if (!db || !blkName.trim()) return;
    const area = Number(blkArea) || 0;
    const trimmedName = blkName.trim();
    if (editingBlkId) {
      setDb({
        ...db,
        blocks: db.blocks.map((b) =>
          b.id === editingBlkId
            ? {
                ...b,
                name: trimmedName,
                location: blkLocation.trim(),
                totalAreaAcres: area,
                soilType: blkSoil.trim(),
                waterSource: blkWater.trim(),
                irrigationDetails: blkIrrigation.trim(),
                status: blkStatus,
              }
            : b
        ),
        gateValves: db.gateValves.map((v) =>
          v.blockId === editingBlkId ? { ...v, blockNameSnapshot: trimmedName } : v
        ),
      });
      setEditingBlkId(null);
      setNotice("Farm block updated.");
    } else {
      const created: FarmBlock = {
        id: uid("blk"),
        name: trimmedName,
        location: blkLocation.trim() || "NSN Farms",
        totalAreaAcres: area,
        soilType: blkSoil.trim() || "Red Loam",
        waterSource: blkWater.trim() || "Open Well",
        irrigationDetails: blkIrrigation.trim() || "Drip Irrigation",
        description: "",
        status: blkStatus,
      };
      setDb({ ...db, blocks: [...db.blocks, created] });
      setNotice("Farm block added.");
    }
    setBlkName("");
    setBlkLocation("");
    setBlkArea("");
  }

  function startEditBlock(b: FarmBlock): void {
    setEditingBlkId(b.id);
    setBlkName(b.name);
    setBlkLocation(b.location);
    setBlkArea(String(b.totalAreaAcres));
    setBlkSoil(b.soilType);
    setBlkWater(b.waterSource);
    setBlkIrrigation(b.irrigationDetails);
    setBlkStatus(b.status);
  }

  function handleDeleteBlock(blockId: string): void {
    if (!db) return;
    const check = canDeleteBlock(db, blockId);
    if (!check.allowed) {
      setNotice(check.reason ?? "Cannot delete block.");
      return;
    }
    setDb({ ...db, blocks: db.blocks.filter((b) => b.id !== blockId) });
    setNotice("Farm block deleted.");
  }

  function saveGateValve(e: React.FormEvent): void {
    e.preventDefault();
    if (!db || !gvNumber.trim()) return;
    const blk = db.blocks.find((b) => b.id === gvBlockId) ?? db.blocks[0];
    if (!blk) {
      setNotice("Please create at least one Farm Block before adding a Gate Valve.");
      return;
    }
    const areaServed = Number(gvAreaServed) || 0;
    if (editingGvId) {
      setDb({
        ...db,
        gateValves: db.gateValves.map((v) =>
          v.id === editingGvId
            ? {
                ...v,
                valveNumber: gvNumber.trim(),
                blockId: blk.id,
                blockNameSnapshot: blk.name,
                areaServedAcres: areaServed,
                size: gvSize.trim(),
                valveType: gvType.trim(),
                waterSource: gvWater.trim(),
                irrigationZone: gvZone.trim(),
                status: gvStatus,
                notes: gvNotes.trim(),
              }
            : v
        ),
      });
      setEditingGvId(null);
      setNotice("Gate valve updated.");
    } else {
      const created: GateValve = {
        id: uid("gv"),
        valveNumber: gvNumber.trim(),
        blockId: blk.id,
        blockNameSnapshot: blk.name,
        areaServedAcres: areaServed,
        size: gvSize.trim() || "2.5 inch",
        valveType: gvType.trim() || "Solenoid / Ball Valve",
        waterSource: gvWater.trim() || blk.waterSource,
        irrigationZone: gvZone.trim() || blk.name,
        locationDescription: "",
        status: gvStatus,
        notes: gvNotes.trim(),
      };
      setDb({ ...db, gateValves: [...db.gateValves, created] });
      setNotice("Gate valve added.");
    }
    setGvNumber("");
    setGvAreaServed("");
    setGvZone("");
    setGvNotes("");
  }

  function startEditGateValve(v: GateValve): void {
    setEditingGvId(v.id);
    setGvNumber(v.valveNumber);
    setGvBlockId(v.blockId);
    setGvAreaServed(String(v.areaServedAcres ?? ""));
    setGvSize(v.size);
    setGvType(v.valveType);
    setGvWater(v.waterSource);
    setGvZone(v.irrigationZone);
    setGvStatus(v.status);
    setGvNotes(v.notes);
  }

  function handleDeleteGateValve(valveId: string): void {
    if (!db) return;
    const check = canDeleteGateValve(db, valveId);
    if (!check.allowed) {
      setNotice(check.reason ?? "Cannot delete gate valve.");
      return;
    }
    setDb({ ...db, gateValves: db.gateValves.filter((v) => v.id !== valveId) });
    setNotice("Gate valve deleted.");
  }

  // --- Crops & Fertilizer ---
  function saveCrop(e: React.FormEvent): void {
    e.preventDefault();
    if (!db || !cropName.trim()) return;
    const area = Number(cropArea) || 0;
    const selectedBlockNames = db.blocks
      .filter((b) => cropSelectedBlockIds.includes(b.id))
      .map((b) => b.name);
    const derivedBlockLabel =
      selectedBlockNames.length > 0
        ? selectedBlockNames.join(", ")
        : cropBlock.trim() || "Main Block";

    if (editingCropId) {
      const target = db.crops.find((c) => c.id === editingCropId);
      if (!target) return;
      const updatedName = cropName.trim();
      setDb({
        ...db,
        crops: db.crops.map((c) =>
          c.id === editingCropId
            ? {
                ...c,
                name: updatedName,
                type: c.isProtected ? "overhead" : cropType,
                block: derivedBlockLabel,
                blockId: cropSelectedBlockIds[0],
                blockIds: cropSelectedBlockIds,
                valveIds: cropSelectedValveIds,
                areaAcres: area,
                startDate: cropStart,
                plannedHarvestDate: cropHarvest || undefined,
              }
            : c
        ),
        expenses: db.expenses.map((ex) =>
          ex.cropId === editingCropId ? { ...ex, cropNameSnapshot: updatedName } : ex
        ),
        revenues: db.revenues.map((rv) =>
          rv.cropId === editingCropId ? { ...rv, cropNameSnapshot: updatedName } : rv
        ),
        attendance: db.attendance.map((at) =>
          at.cropId === editingCropId ? { ...at, cropNameSnapshot: updatedName } : at
        ),
        fertPlan: db.fertPlan.map((fp) =>
          fp.cropId === editingCropId ? { ...fp, cropNameSnapshot: updatedName } : fp
        ),
      });
      setEditingCropId(null);
      setNotice("Crop updated.");
    } else {
      const created: Crop = {
        id: uid("crop"),
        name: cropName.trim(),
        type: cropType,
        block: derivedBlockLabel,
        blockId: cropSelectedBlockIds[0],
        blockIds: cropSelectedBlockIds,
        valveIds: cropSelectedValveIds,
        areaAcres: area,
        startDate: cropStart,
        plannedHarvestDate: cropHarvest || undefined,
        status: "active",
      };
      setDb({ ...db, crops: [...db.crops, created] });
      setNotice("Crop added with block & gate valve links.");
    }
    setCropName("");
    setCropBlock("");
    setCropArea("");
    setCropHarvest("");
    setCropSelectedBlockIds([]);
    setCropSelectedValveIds([]);
  }

  function startEditCrop(c: Crop): void {
    if (!db) return;
    const infra = getCropInfrastructure(db, c.id);
    setEditingCropId(c.id);
    setCropName(c.name);
    setCropType(c.type);
    setCropBlock(c.block);
    setCropSelectedBlockIds(infra.blocks.map((b) => b.id));
    setCropSelectedValveIds(infra.valves.map((v) => v.id));
    setCropArea(String(c.areaAcres));
    setCropStart(c.startDate);
    setCropHarvest(c.plannedHarvestDate ?? "");
  }

  function handleDeleteCrop(cropId: string): void {
    if (!db) return;
    const check = canDeleteCrop(db, cropId);
    if (!check.allowed) {
      setNotice(check.reason ?? "Cannot delete crop.");
      return;
    }
    setDb({ ...db, crops: db.crops.filter((c) => c.id !== cropId) });
    setNotice("Crop deleted.");
  }

  function addFertPlanItem(e: React.FormEvent): void {
    e.preventDefault();
    if (!db || !fertProduct.trim()) return;
    const crop = db.crops.find((c) => c.id === fertCropId) ?? db.crops[0];
    setDb({
      ...db,
      fertPlan: [
        {
          id: uid("fert"),
          cropId: crop.id,
          cropNameSnapshot: crop.name,
          plannedDate: fertDate,
          product: fertProduct.trim(),
          quantity: Number(fertQty) || 0,
          unit: fertUnit,
          method: fertMethod.trim() || "Drip / Soil",
          estimatedCost: Number(fertEstCost) || 0,
          status: "Planned",
        },
        ...db.fertPlan,
      ],
    });
    setFertProduct("");
    setFertQty("");
    setFertEstCost("");
  }

  // --- Home Expenses ---
  function addHomeExpense(e: React.FormEvent): void {
    e.preventDefault();
    if (!db) return;
    const amt = Number(homeAmount);
    if (!amt || amt <= 0) return;
    const cat = db.homeCats.find((c) => c.id === homeCatId) ?? db.homeCats[0];
    setDb({
      ...db,
      homeExpenses: [
        {
          id: uid("hexp"),
          date: homeDate,
          categoryId: cat?.id ?? "hcat_groc",
          categoryNameSnapshot: cat?.name ?? "Grocery",
          amount: amt,
          paymentMode: homeMode,
          notes: homeNotes.trim(),
        },
        ...db.homeExpenses,
      ],
    });
    setHomeAmount("");
    setHomeNotes("");
  }

  function deleteHomeExpense(id: string): void {
    if (!db) return;
    setDb({ ...db, homeExpenses: db.homeExpenses.filter((h) => h.id !== id) });
  }

  // --- Masters ---
  function saveEmployee(e: React.FormEvent): void {
    e.preventDefault();
    if (!db || !empName.trim()) return;
    const dWage = Number(empDailyWage) || 0;
    const mSal = Number(empMonthlySal) || 0;

    if (editingEmpId) {
      setDb({
        ...db,
        employees: db.employees.map((emp) =>
          emp.id === editingEmpId
            ? {
                ...emp,
                name: empName.trim(),
                phone: empPhone.trim(),
                role: empRole.trim(),
                payType: empPayType,
                dailyWage: dWage,
                monthlySalary: mSal,
                joiningDate: empJoinDate,
              }
            : emp
        ),
      });
      setEditingEmpId(null);
      setNotice("Employee updated (wage edits apply to future attendance entries).");
    } else {
      const created: Employee = {
        id: uid("emp"),
        name: empName.trim(),
        phone: empPhone.trim(),
        role: empRole.trim() || "Field Worker",
        payType: empPayType,
        dailyWage: dWage,
        monthlySalary: mSal,
        joiningDate: empJoinDate,
        active: true,
      };
      setDb({ ...db, employees: [...db.employees, created] });
      setNotice("Employee added.");
    }
    setEmpName("");
    setEmpPhone("");
    setEmpDailyWage("");
    setEmpMonthlySal("");
  }

  function startEditEmployee(emp: Employee): void {
    setEditingEmpId(emp.id);
    setEmpName(emp.name);
    setEmpPhone(emp.phone);
    setEmpRole(emp.role);
    setEmpPayType(emp.payType);
    setEmpDailyWage(String(emp.dailyWage));
    setEmpMonthlySal(String(emp.monthlySalary));
    setEmpJoinDate(emp.joiningDate);
  }

  function delimitEmployee(empId: string): void {
    if (!db) return;
    setDb({
      ...db,
      employees: db.employees.map((e) =>
        e.id === empId ? { ...e, active: false, lastWorkingDay: todayIso() } : e
      ),
    });
    setNotice("Employee delimited (marked inactive with last working day).");
  }

  function reactivateEmployee(empId: string): void {
    if (!db) return;
    setDb({
      ...db,
      employees: db.employees.map((e) =>
        e.id === empId ? { ...e, active: true, lastWorkingDay: undefined } : e
      ),
    });
    setNotice("Employee reactivated.");
  }

  function handleDeleteEmployee(empId: string): void {
    if (!db) return;
    const check = canDeleteEmployee(db, empId);
    if (!check.allowed) {
      setNotice(check.reason ?? "Cannot delete employee with history.");
      return;
    }
    setDb({ ...db, employees: db.employees.filter((e) => e.id !== empId) });
    setNotice("Employee record deleted.");
  }

  function saveSimpleMaster(
    kind: "exp" | "buyer" | "home",
    nameVal: string,
    editingId: string | null,
    clearForm: () => void
  ): void {
    if (!db || !nameVal.trim()) return;
    const trimmed = nameVal.trim();
    if (kind === "exp") {
      if (editingId) {
        setDb({
          ...db,
          expCats: db.expCats.map((c) => (c.id === editingId ? { ...c, name: trimmed } : c)),
          expenses: db.expenses.map((ex) =>
            ex.categoryId === editingId ? { ...ex, categoryNameSnapshot: trimmed } : ex
          ),
        });
      } else {
        setDb({
          ...db,
          expCats: [...db.expCats, { id: uid("ecat"), name: trimmed, active: true }],
        });
      }
    } else if (kind === "buyer") {
      if (editingId) {
        setDb({
          ...db,
          buyers: db.buyers.map((b) => (b.id === editingId ? { ...b, name: trimmed } : b)),
          revenues: db.revenues.map((rv) =>
            rv.buyerId === editingId ? { ...rv, buyerNameSnapshot: trimmed } : rv
          ),
        });
      } else {
        setDb({
          ...db,
          buyers: [...db.buyers, { id: uid("buyer"), name: trimmed, active: true }],
        });
      }
    } else if (kind === "home") {
      if (editingId) {
        setDb({
          ...db,
          homeCats: db.homeCats.map((h) => (h.id === editingId ? { ...h, name: trimmed } : h)),
          homeExpenses: db.homeExpenses.map((he) =>
            he.categoryId === editingId ? { ...he, categoryNameSnapshot: trimmed } : he
          ),
        });
      } else {
        setDb({
          ...db,
          homeCats: [...db.homeCats, { id: uid("hcat"), name: trimmed, active: true }],
        });
      }
    }
    clearForm();
    setNotice("Master record saved.");
  }

  function toggleMasterActive(kind: "exp" | "buyer" | "home", id: string): void {
    if (!db) return;
    if (kind === "exp") {
      setDb({
        ...db,
        expCats: db.expCats.map((c) => (c.id === id ? { ...c, active: !c.active } : c)),
      });
    } else if (kind === "buyer") {
      setDb({
        ...db,
        buyers: db.buyers.map((b) => (b.id === id ? { ...b, active: !b.active } : b)),
      });
    } else {
      setDb({
        ...db,
        homeCats: db.homeCats.map((h) => (h.id === id ? { ...h, active: !h.active } : h)),
      });
    }
  }

  function deleteSimpleMaster(kind: "exp" | "buyer" | "home", id: string): void {
    if (!db) return;
    if (kind === "exp") {
      const used = new Set(db.expenses.map((e) => e.categoryId));
      const check = canDeleteMasterItem(db.expCats, id, used, "Expense category");
      if (!check.allowed) return setNotice(check.reason ?? "Cannot delete.");
      setDb({ ...db, expCats: db.expCats.filter((c) => c.id !== id) });
    } else if (kind === "buyer") {
      const used = new Set(db.revenues.map((r) => r.buyerId));
      const check = canDeleteMasterItem(db.buyers, id, used, "Buyer");
      if (!check.allowed) return setNotice(check.reason ?? "Cannot delete.");
      setDb({ ...db, buyers: db.buyers.filter((b) => b.id !== id) });
    } else {
      const used = new Set(db.homeExpenses.map((h) => h.categoryId));
      const check = canDeleteMasterItem(db.homeCats, id, used, "Home category");
      if (!check.allowed) return setNotice(check.reason ?? "Cannot delete.");
      setDb({ ...db, homeCats: db.homeCats.filter((h) => h.id !== id) });
    }
    setNotice("Master record deleted.");
  }

  async function handleExportBackup(): Promise<void> {
    if (!db) return;
    const stampedDb: ErpDatabase = {
      ...db,
      settings: { ...db.settings, lastBackupAt: new Date().toISOString() },
    };
    setDb(stampedDb);

    if (activeKey) {
      try {
        const internalEnvelope = await encryptPayload(JSON.stringify(stampedDb), activeKey, undefined, envelope?.hint);
        const updatedSnapshots = await saveManualBackupSnapshot(
          `Manual backup ${new Date().toLocaleString()}`,
          internalEnvelope
        );
        setManualBackups(updatedSnapshots);
      } catch {
        setNotice("Manual snapshot could not be saved. The downloadable backup will still be created.");
      }
    }

    let payloadToSave: string;
    let fileSuffix: string;
    if (backupPassword.trim().length >= 8) {
      const enc = await encryptPayload(JSON.stringify(stampedDb), backupPassword.trim());
      payloadToSave = JSON.stringify({ encryptedBackup: true, envelope: enc }, null, 2);
      fileSuffix = "encrypted";
    } else {
      payloadToSave = JSON.stringify(stampedDb, null, 2);
      fileSuffix = "plain";
    }

    const blob = new Blob([payloadToSave], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${db.settings.businessName.replace(/\s+/g, "_")}_backup_${todayIso()}_${fileSuffix}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Backup exported.");
  }

  async function handleRestoreBackupFile(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = JSON.parse(text);
    let rawDb: Partial<ErpDatabase>;

    if (parsed.encryptedBackup && parsed.envelope) {
      if (backupPassword.trim().length < 8) {
        setNotice("Enter the backup password (min. 8 chars) before restoring an encrypted backup.");
        return;
      }
      const plainJson = await decryptPayload(parsed.envelope, backupPassword.trim());
      rawDb = JSON.parse(plainJson);
    } else {
      rawDb = parsed;
    }

    const isLegacy = Boolean((rawDb as Record<string, unknown>).transactions);
    const summary = isLegacy
      ? (() => {
          const legacy = rawDb as Record<string, unknown>;
          const count = (key: string) => Array.isArray(legacy[key]) ? (legacy[key] as unknown[]).length : 0;
          return `Legacy backup: ${count("transactions")} transactions, ${count("crops")} crop activity rows, ${count("employees")} employees.`;
        })()
      : "Current-format ERP backup.";
    if (!window.confirm(`${summary}\n\nRestoring will replace the current local ERP data. Continue?`)) {
      e.target.value = "";
      return;
    }
    const migrated = isLegacy
      ? migrateLegacyBackup(rawDb as Record<string, unknown>)
      : migrateDatabase(rawDb);
    setDb(migrated);
    setNotice(isLegacy
      ? "Legacy NSN Farms backup imported. Transactions, crop activities and employees were mapped into the current ERP."
      : "Backup restored cleanly.");
    e.target.value = "";
  }

  async function handleWipeVault(): Promise<void> {
    await wipeEncryptedVault();
    setHasVault(false);
    setEnvelope(null);
    lockVault();
  }

  async function handleMigrationFileSelect(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file || !db) return;
    try {
      const text = await file.text();
      const parsed = parseRawUploadToRows(text);

      // If full database backup JSON object was uploaded directly, migrate & restore it
      if (
        parsed.rawJsonObject &&
        !Array.isArray(parsed.rawJsonObject) &&
        typeof parsed.rawJsonObject === "object"
      ) {
        const obj = parsed.rawJsonObject as Record<string, unknown>;
        if (obj.encryptedBackup && obj.envelope) {
          if (backupPassword.trim().length < 8) {
            setNotice("Enter the backup password (min. 8 chars) above before importing an encrypted backup.");
            e.target.value = "";
            return;
          }
          const plain = await decryptPayload(obj.envelope as EncryptedEnvelope, backupPassword.trim());
          setDb(migrateDatabase(JSON.parse(plain) as Partial<ErpDatabase>));
          setNotice("Encrypted full database backup imported and migrated.");
          e.target.value = "";
          return;
        }
        if ("transactions" in obj || "crops" in obj || "expenses" in obj || "employees" in obj) {
          const isLegacy = "transactions" in obj;
          const count = (key: string) => Array.isArray(obj[key]) ? (obj[key] as unknown[]).length : 0;
          const preview = isLegacy
            ? `Legacy backup preview:\n• ${count("transactions")} transactions\n• ${count("crops")} crop activity rows\n• ${count("employees")} employees\n• ${count("payroll")} payroll rows`
            : `Full ERP backup preview:\n• ${count("expenses")} expenses\n• ${count("revenues")} revenues\n• ${count("crops")} crops\n• ${count("employees")} employees`;
          if (!window.confirm(`${preview}\n\nThis replaces the current local ERP data. Continue?`)) {
            e.target.value = "";
            return;
          }
          setDb(isLegacy
            ? migrateLegacyBackup(obj)
            : migrateDatabase(obj as Partial<ErpDatabase>));
          setNotice(isLegacy
            ? "Legacy NSN Farms JSON imported and mapped into the ERP."
            : "Full JSON database imported and migrated.");
          e.target.value = "";
          return;
        }
      }

      const detected =
        migDatasetType === "auto" ? detectDatasetType(parsed.headers) : migDatasetType;
      const autoMap = autoMapHeaders(parsed.headers);
      setMigFileName(file.name);
      setMigHeaders(parsed.headers);
      setMigRows(parsed.rows);
      setMigDetectedType(detected);
      setMigMapping(autoMap);
      setNotice(
        `Loaded ${parsed.rows.length} rows from ${file.name} (auto-detected as ${detected.toUpperCase()}). Review mapping below and click Import.`
      );
    } catch (err) {
      setNotice(`Migration parse error: ${err instanceof Error ? err.message : "Invalid file format"}`);
    }
    e.target.value = "";
  }

  function handleCommitMigration(): void {
    if (!db || migRows.length === 0) return;
    const effectiveType = migDatasetType === "auto" ? migDetectedType : migDatasetType;
    const res = applyMigratedRows(db, effectiveType, migRows, migMapping);
    setDb(res.nextDb);
    setMigRows([]);
    setMigHeaders([]);
    setMigFileName("");
    setNotice(`Successfully migrated ${res.importedCount} ${effectiveType.replace("_", " ")} records.`);
  }

  function handleLoadSampleTestData(): void {
    if (!db) return;
    const sample = generateSampleTestDatabase(db.settings.businessName);
    setDb(sample);
    setNotice(
      "Sample test data loaded across Crops, Expenses, Revenues, Attendance, Advances, Employee Loans, Home Expenses & Opening Balances."
    );
  }

  function exportErpPdf(): void {
    if (!db || !dashboard || !balanceSheet) return;
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFontSize(16);
    doc.text(`${db.settings.businessName} — ERP Report (${getFinancialYearLabel()})`, 14, 16);
    doc.setFontSize(10);
    doc.text(`Generated: ${todayIso()} | Balance Sheet Balanced: ${balanceSheet.isBalanced ? "YES" : "NO"}`, 14, 22);

    autoTable(doc, {
      startY: 28,
      head: [["Metric", "Amount"]],
      body: [
        ["Total Revenue", formatINR(dashboard.totalRevenue)],
        ["Receivables Pending", formatINR(dashboard.receivables)],
        ["Direct Farm Expenses", formatINR(dashboard.directExpenses)],
        ["Overhead Expenses", formatINR(dashboard.overheadExpenses)],
        ["Total Labour Cost", formatINR(dashboard.labourCost)],
        ["Net Profit / Loss", formatINR(dashboard.netProfit)],
        ["Employee Loans Receivable", formatINR(balanceSheet.employeeLoansReceivable)],
        ["Employee Advances Receivable", formatINR(balanceSheet.advancesReceivable)],
        ["Balance Sheet Assets", formatINR(balanceSheet.totalAssets)],
        ["Liabilities + Equity", formatINR(balanceSheet.liabilitiesPlusEquity)],
      ],
    });

    autoTable(doc, {
      startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8,
      head: [["Crop", "Revenue", "Direct Exp", "Labour", "Overhead", "Profit", "ROI %"]],
      body: dashboard.cropRows.map((r) => [
        r.crop.name,
        formatINR(r.revenue),
        formatINR(r.directExpenses),
        formatINR(r.directLabour),
        formatINR(r.allocatedOverhead),
        formatINR(r.profit),
        r.roiPct === null ? "N/A" : `${formatIndianNumber(r.roiPct, 1)}%`,
      ]),
    });

    doc.save(`${db.settings.businessName.replace(/\s+/g, "_")}_ERP_Report_${todayIso()}.pdf`);
  }

  async function addCropPhoto(file: File, cropId: string): Promise<void> {
    if (!db) { setNotice("Open the farm database before adding a crop photo."); return; }
    if (!file.type.startsWith("image/")) { setNotice("Please choose an image file."); return; }
    if (file.size > 12 * 1024 * 1024) { setNotice("Photo is larger than 12 MB. Please choose a smaller image."); return; }
    try {
      const source = await createImageBitmap(file);
      const scale = Math.min(1, 1280 / Math.max(source.width, source.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Image processing is unavailable");
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
      const bytes = Math.ceil(dataUrl.length * 0.75);
      const cropPhotoCount = (db.cropPhotos ?? []).filter(p => p.cropId === cropId).length;
      if (cropPhotoCount >= 50) { setNotice("This crop already has the maximum of 50 photos. Export a backup before removing or archiving photos."); return; }
      const photo = { id: uid("photo"), cropId, date: cropPhotoDate, dataUrl, notes: cropPhotoNotes, fileSizeBytes: bytes };
      setDb(previous => previous ? { ...previous, cropPhotos: [...(previous.cropPhotos ?? []), photo] } : previous);
      setCropPhotoNotes(""); setNotice(`Photo saved (${(bytes/1024).toFixed(0)} KB). It is stored locally in the encrypted farm vault.`);
    } catch (err) { setNotice(err instanceof Error ? err.message : "Could not process photo."); }
  }

  function saveCropSubsidy(e: React.FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (!db) { setNotice("Open the farm database before recording a subsidy."); return; }
    if (!cropSubsidyId || !subsidyScheme.trim()) { setNotice("Select a crop and enter the subsidy scheme."); return; }
    const amount = Number(subsidyAmount) || 0, market = Number(subsidyMarketCost) || 0, paid = Number(subsidyPaidCost) || 0;
    if (subsidyKind === "cash" && amount <= 0) { setNotice("Enter a subsidy amount greater than zero."); return; }
    if (subsidyKind === "input" && (market <= 0 || paid < 0 || paid > market)) { setNotice("Enter valid market and subsidised costs; paid cost cannot exceed market cost."); return; }
    const crop = db.crops.find(c=>c.id===cropSubsidyId);
    const record = {id:uid("sub"),cropId:cropSubsidyId,date:subsidyDate,scheme:subsidyScheme.trim(),kind:subsidyKind,amount:subsidyKind==="cash"?amount:0,itemName:subsidyKind==="input"?subsidyItem.trim():undefined,marketCost:subsidyKind==="input"?market:undefined,subsidisedCost:subsidyKind==="input"?paid:undefined,notes:""};
    setDb(previous => previous ? { ...previous, cropSubsidies: [...(previous.cropSubsidies ?? []), record] } : previous);
    setSubsidyScheme("");setSubsidyAmount("");setSubsidyItem("");setSubsidyMarketCost("");setSubsidyPaidCost("");
    setNotice(`Subsidy saved for ${crop?.name ?? "crop"}.`);
  }

  const navItems: { key: TabKey; label: string; icon: ReactNode }[] = [
    { key: "dashboard", label: t("dashboard", language), icon: <LayoutDashboard size={18} /> },
    { key: "menu", label: t("menu", language), icon: <MenuIcon size={18} /> },
    { key: "transactions", label: t("transactions", language), icon: <ArrowLeftRight size={18} /> },
    { key: "payroll", label: t("payroll", language), icon: <Users size={18} /> },
    { key: "loans", label: t("loans", language), icon: <HandCoins size={18} /> },
    { key: "crops", label: t("crops", language), icon: <Sprout size={18} /> },
    { key: "ops", label: t("ops", language), icon: <Sparkles size={18} /> },
    { key: "reports", label: t("reports", language), icon: <FileSpreadsheet size={18} /> },
    { key: "home", label: t("home", language), icon: <HomeIcon size={18} /> },
    { key: "masters", label: t("masters", language), icon: <Settings size={18} /> },
    { key: "backup", label: t("backup", language), icon: <Upload size={18} /> },
  ];

  const filteredExpenses = db.expenses.filter((x) => {
    if (txFrom && x.date < txFrom) return false;
    if (txTo && x.date > txTo) return false;
    if (txSearch.trim()) {
      const q = txSearch.toLowerCase();
      return (
        x.cropNameSnapshot.toLowerCase().includes(q) ||
        x.categoryNameSnapshot.toLowerCase().includes(q) ||
        x.notes.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredRevenues = db.revenues.filter((x) => {
    if (txFrom && x.date < txFrom) return false;
    if (txTo && x.date > txTo) return false;
    if (txSearch.trim()) {
      const q = txSearch.toLowerCase();
      return (
        x.cropNameSnapshot.toLowerCase().includes(q) ||
        x.buyerNameSnapshot.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalOutstandingLoans = db.employeeLoans.reduce((s, l) => s + l.remainingBalance, 0);
  const totalOutstandingAdvances = db.advances.reduce((s, a) => s + a.remainingBalance, 0);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-box">
          <div className="brand-title">{db.settings.businessName}</div>
          <div className="brand-sub">{getFinancialYearLabel()} • {t("localEncrypted", language)}</div>
        </div>
        <div className="language-control">
          <label htmlFor="nsn-language">{t("language", language)}</label>
          <select id="nsn-language" value={language} onChange={(e) => setLanguage(e.target.value as AppLanguage)} aria-label="Choose display language">
            <option value="en">English</option><option value="ta">தமிழ்</option>
          </select>
        </div>
        <div className="nav-list">
          {navItems.map((item) => (
            <button
              key={item.key}
              className={`nav-btn ${tab === item.key ? "active" : ""}`}
              onClick={() => setTab(item.key)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <button className="btn-secondary" style={{ marginTop: 12 }} onClick={lockVault}>
          <Lock size={16} /> {t("lock", language)}
        </button>
      </aside>

      <main className="main-area">
        <div className="mobile-language-switch" aria-label="Language selector">
          <span>{t("language", language)}</span>
          <select id="nsn-language-mobile" value={language} onChange={(e) => setLanguage(e.target.value as AppLanguage)} aria-label="Choose display language">
            <option value="en">English</option><option value="ta">தமிழ்</option>
          </select>
        </div>
        {tab !== "dashboard" && (
          <div className="top-bar">
            <div>
              <h1 className="page-title">{navItems.find((n) => n.key === tab)?.label}</h1>
              <p className="page-subtitle">
                {db.settings.businessName} · {getFinancialYearLabel()}
              </p>
            </div>
          </div>
        )}

        {tab === "dashboard" && <div className="card" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",borderLeft:"5px solid #b7e56a"}}><div><div style={{fontSize:"1.35rem",fontWeight:900,letterSpacing:".12em",color:"var(--brand)"}}>NSN FARMS</div><div className="muted">{t("farmManagement", language)}</div></div><button className="btn-secondary" onClick={()=>setTab("menu")}><MenuIcon size={16}/> All modules</button></div>}
        {tab === "menu" && <section className="card"><h2 className="card-title">NSN FARMS · All Modules</h2><p className="muted">{t("allModules", language)}</p><div className="module-hub">{navItems.filter(x=>x.key!=="menu").map(item=><button type="button" className="module-hub-item" key={item.key} onClick={()=>setTab(item.key)}>{item.icon}<span>{item.label}</span><span className="module-hub-arrow">›</span></button>)}</div></section>}
        {notice && (
          <div className="card" style={{ borderLeft: "4px solid #1B4332", padding: "10px 14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <span>{notice}</span>
              <button className="btn-sm btn-secondary" onClick={() => setNotice("")}>{t("dismiss", language)}</button>
            </div>
          </div>
        )}

        {/* DASHBOARD — FARM OVERVIEW */}
        {tab === "dashboard" && dashboard && (
          <>
            <p className="overview-kicker">FARM OPERATIONS</p>
            <h2 className="overview-heading">Farm overview</h2>
            <p className="overview-subtitle">
              A clear view of your farm’s financial and operational position.
            </p>

            <div className="overview-grid-2x2">
              <div className="overview-stat-card">
                <span className="overview-icon-box icon-rev">
                  <IndianRupee size={17} />
                </span>
                <div className="overview-stat-meta">
                  <div className="overview-stat-label">Total revenue</div>
                  <div className="overview-stat-value">{formatINR(dashboard.totalRevenue)}</div>
                </div>
              </div>

              <div className="overview-stat-card">
                <span className="overview-icon-box icon-exp">
                  <TrendingDown size={17} />
                </span>
                <div className="overview-stat-meta">
                  <div className="overview-stat-label">Farm expenses</div>
                  <div className="overview-stat-value">{formatINR(dashboard.totalExpenses)}</div>
                </div>
              </div>

              <div className="overview-stat-card">
                <span className="overview-icon-box icon-lab">
                  <Users size={17} />
                </span>
                <div className="overview-stat-meta">
                  <div className="overview-stat-label">Labour cost</div>
                  <div className="overview-stat-value">{formatINR(dashboard.labourCost)}</div>
                </div>
              </div>

              <div className="overview-stat-card">
                <span className="overview-icon-box icon-net">
                  <Wallet size={17} />
                </span>
                <div className="overview-stat-meta">
                  <div className="overview-stat-label">Net operating result</div>
                  <div className="overview-stat-value">{formatINR(dashboard.netProfit)}</div>
                </div>
              </div>
            </div>

            <div className="movement-card">
              <div className="movement-top">
                <div>
                  <h3 className="movement-title">Cash movement</h3>
                  <p className="movement-sub">Last six months · received revenue vs expenses</p>
                </div>
                <span className="period-pill">6 MONTHS</span>
              </div>

              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer>
                  <LineChart data={dashboard.monthlySeries} margin={{ top: 10, right: 14, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#eef1ec" vertical={false} />
                    <XAxis
                      dataKey="month"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "#6b7280", fontSize: 12 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={false}
                      width={12}
                    />
                    <Tooltip
                      formatter={(value, name) => [
                        formatINR(Number(value)),
                        name === "revenue" ? "income" : "expense",
                      ]}
                      labelFormatter={(label) => String(label).split(" ")[0]}
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        borderColor: "#e5e8e2",
                        borderRadius: "12px",
                        boxShadow: "0 8px 20px rgba(15, 23, 42, 0.08)",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="revenue"
                      stroke="#1f7a4c"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: "#1f7a4c" }}
                      activeDot={{ r: 5, fill: "#1f7a4c" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="outflow"
                      stroke="#e06a5a"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: "#e06a5a" }}
                      activeDot={{ r: 5, fill: "#e06a5a" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="movement-legend">
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#1f7a4c" }} />
                  Revenue received
                </span>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#e06a5a" }} />
                  Expenses
                </span>
              </div>
            </div>

            <div className="snapshot-card">
              <h3 className="snapshot-title">Farm snapshot</h3>
              <p className="snapshot-sub">Current operational records</p>

              <div className="snapshot-row">
                <span className="snapshot-label">Active crops</span>
                <span className="snapshot-val">
                  {db.crops.filter((c) => !c.isProtected && c.status === "active").length}
                </span>
              </div>
              <div className="snapshot-row">
                <span className="snapshot-label">Active employees</span>
                <span className="snapshot-val">{db.employees.filter((e) => e.active).length}</span>
              </div>
              <div className="snapshot-row">
                <span className="snapshot-label">Attendance entries</span>
                <span className="snapshot-val">{db.attendance.length}</span>
              </div>
              <div className="snapshot-row">
                <span className="snapshot-label">Outstanding receivables</span>
                <span className="snapshot-val">{formatINR(dashboard.receivables)}</span>
              </div>
              <div className="snapshot-row">
                <span className="snapshot-label">Active loans & advances</span>
                <span className="snapshot-val">
                  {formatINR(totalOutstandingLoans + totalOutstandingAdvances)}
                </span>
              </div>
            </div>

            <div className="snapshot-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <h3 className="snapshot-title">Crops & performance</h3>
                  <p className="snapshot-sub" style={{ marginBottom: 8 }}>
                    Active crop cycles, acreage & net contribution
                  </p>
                </div>
                <button className="btn-sm btn-secondary" onClick={() => setTab("crops")}>
                  Manage Crops
                </button>
              </div>

              {dashboard.cropRows.length === 0 ? (
                <p style={{ color: "#6b7280", fontSize: "0.88rem", margin: "8px 0 0" }}>
                  No active crops added yet. Add crops in the Crops tab or load sample test data in Masters.
                </p>
              ) : (
                dashboard.cropRows.map((row) => {
                  const daysLeft = daysUntilDate(row.crop.plannedHarvestDate);
                  return (
                    <div className="snapshot-row" key={row.crop.id}>
                      <div>
                        <div style={{ fontWeight: 700, color: "#111827" }}>{row.crop.name}</div>
                        <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>
                          {row.crop.block} · {formatIndianNumber(row.crop.areaAcres, 2)} ac ·{" "}
                          {row.crop.type}
                          {daysLeft !== null ? ` · ${daysLeft}d left` : ""}
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div className={`snapshot-val ${row.profit >= 0 ? "pos" : "neg"}`}>
                          {formatINR(row.profit)}
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "#6b7280" }}>
                          Sales {formatINR(row.revenue)} · Subsidy {formatINR(row.subsidyBenefit)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {tab === "dashboard" && <section className="card"><h3 className="card-title">How Crops & Performance amounts are calculated</h3><p className="muted">The crop performance figure is a management estimate based on the records entered in this app; it is not a statutory accounting valuation.</p><ul><li><strong>Sales:</strong> total recorded crop revenue (quantity × rate / saved revenue amount).</li><li><strong>Direct expenses:</strong> expenses assigned directly to that crop in Transactions.</li><li><strong>Direct labour:</strong> attendance wages assigned to that crop.</li><li><strong>Overhead:</strong> farm-wide overhead expenses, overhead attendance and monthly salary pool are allocated across active crops in proportion to each crop's sales plus subsidy benefit. If there are no crop sales yet, the pool is split equally across active crops.</li><li><strong>Subsidy benefit:</strong> cash subsidy amount, or for subsidised inputs the market cost less the subsidised amount actually paid.</li><li><strong>Net contribution:</strong> sales + subsidy benefit − direct expenses − direct labour − allocated overhead.</li></ul><p className="muted">To inspect the underlying expense rows, open All Modules → Crops → Crop Cost, Expenses & Performance Detail and select a crop. For subsidy inputs, also record the amount you paid as an expense so the crop's cash cost is represented correctly.</p></section>}

        {/* TRANSACTIONS */}
        {tab === "transactions" && (
          <>
            <div className="grid-2">
              <form className="card" onSubmit={addExpense}>
                <h3 className="card-title">{editingExpenseId ? "Edit Farm Expense" : "Quick Add Farm Expense"}</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>Date</label>
                    <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label>Crop / Overhead</label>
                    <select value={expCropId} onChange={(e) => setExpCropId(e.target.value)}>
                      {db.crops.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Category</label>
                    <select value={expCatId} onChange={(e) => setExpCatId(e.target.value)}>
                      {db.expCats.filter((c) => c.active).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Amount (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Mode</label>
                    <select value={expMode} onChange={(e) => setExpMode(e.target.value as PaymentMode)}>
                      <option>Cash</option>
                      <option>UPI</option>
                      <option>Bank Transfer</option>
                      <option>Cheque</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Notes</label>
                    <input value={expNotes} onChange={(e) => setExpNotes(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>
                  {editingExpenseId ? <CheckCircle2 size={16} /> : <Plus size={16} />} {editingExpenseId ? "Update Expense" : "Save Expense"}
                </button>
              </form>

              <form className="card" onSubmit={addRevenue}>
                <h3 className="card-title">{editingRevenueId ? "Edit Harvest Revenue" : "Quick Add Harvest Revenue"}</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>Date</label>
                    <input type="date" value={revDate} onChange={(e) => setRevDate(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label>Crop</label>
                    <select value={revCropId} onChange={(e) => setRevCropId(e.target.value)}>
                      {db.crops.filter((c) => c.type !== "overhead").map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Buyer</label>
                    <select value={revBuyerId} onChange={(e) => setRevBuyerId(e.target.value)}>
                      {db.buyers.filter((b) => b.active).map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Quantity</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={revQty}
                      onChange={(e) => setRevQty(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Unit</label>
                    <input value={revUnit} onChange={(e) => setRevUnit(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Rate (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={revRate}
                      onChange={(e) => setRevRate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Amount Received (₹, blank = full)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={revReceived}
                      onChange={(e) => setRevReceived(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>
                  {editingRevenueId ? <CheckCircle2 size={16} /> : <Plus size={16} />} {editingRevenueId ? "Update Revenue" : "Save Revenue"}
                </button>
              </form>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Ledger Filter</h3>
                <div className="form-grid" style={{ flex: 1, maxWidth: 620 }}>
                  <input
                    placeholder="Search crop, category, buyer, notes..."
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                  />
                  <input type="date" value={txFrom} onChange={(e) => setTxFrom(e.target.value)} />
                  <input type="date" value={txTo} onChange={(e) => setTxTo(e.target.value)} />
                </div>
              </div>

              <h4>Expenses</h4>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Crop</th>
                      <th>Category</th>
                      <th>Notes</th>
                      <th className="num">Amount</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExpenses.map((ex) => (
                      <tr key={ex.id}>
                        <td>{ex.date}</td>
                        <td>{ex.cropNameSnapshot}</td>
                        <td>{ex.categoryNameSnapshot}</td>
                        <td>{ex.notes}</td>
                        <td className="num neg">{formatINR(ex.amount)}</td>
                        <td>
                          <div className="actions-cell">
                            <button type="button" className="btn-sm btn-secondary" onClick={() => { setEditingExpenseId(ex.id); setExpDate(ex.date); setExpCropId(ex.cropId); setExpCatId(ex.categoryId); setExpAmount(String(ex.amount)); setExpMode(ex.paymentMode); setExpNotes(ex.notes); setNotice("Editing expense. Save to apply changes."); window.scrollTo({top:0,behavior:"smooth"}); }}><Pencil size={13}/> Edit</button>
                            <button
                              type="button"
                              className="btn-sm btn-secondary"
                              onClick={() => {
                                setEditingExpenseId(null);
                                setExpDate(todayIso());
                                setExpCropId(ex.cropId);
                                setExpCatId(ex.categoryId);
                                setExpAmount(String(ex.amount));
                                setExpMode(ex.paymentMode);
                                setExpNotes(ex.notes);
                                setNotice("Expense copied into the entry form. Review the date and amount, then save.");
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                            >
                              <Copy size={13} /> Repeat
                            </button>
                            <button className="btn-sm btn-danger" onClick={() => deleteExpense(ex.id)}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h4 style={{ marginTop: 20 }}>Revenues & Receivables</h4>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Crop</th>
                      <th>Buyer</th>
                      <th className="num">Total</th>
                      <th className="num">Received</th>
                      <th className="num">Pending</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRevenues.map((rv) => (
                      <tr key={rv.id}>
                        <td>{rv.date}</td>
                        <td>{rv.cropNameSnapshot}</td>
                        <td>{rv.buyerNameSnapshot}</td>
                        <td className="num">{formatINR(rv.amount)}</td>
                        <td className="num pos">{formatINR(rv.amountReceived)}</td>
                        <td className="num neg">{formatINR(Math.max(0, rv.amount - rv.amountReceived))}</td>
                        <td><div className="actions-cell"><button type="button" className="btn-sm btn-secondary" onClick={() => { setEditingRevenueId(rv.id); setRevDate(rv.date); setRevCropId(rv.cropId); setRevBuyerId(rv.buyerId); setRevQty(String(rv.quantity)); setRevUnit(rv.unit); setRevRate(String(rv.rate)); setRevReceived(String(rv.amountReceived)); setNotice("Editing revenue. Save to apply changes."); window.scrollTo({top:0,behavior:"smooth"}); }}><Pencil size={13}/> Edit</button><button className="btn-sm btn-danger" onClick={() => deleteRevenue(rv.id)}><Trash2 size={14}/></button></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* PAYROLL (WITH INTEGRATED LOAN & ADVANCE DEDUCTIONS) */}
        {tab === "payroll" && (
          <>
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Batch Daily Attendance</h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <input
                    type="date"
                    value={attDate}
                    onChange={(e) => {
                      setAttDate(e.target.value);
                      setAttSelectedIds({});
                    }}
                    style={{ width: "auto" }}
                  />
                  <select value={attCropId} onChange={(e) => setAttCropId(e.target.value)} style={{ width: "auto" }}>
                    {db.crops.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button className="btn-primary" onClick={saveBatchAttendance}>Save Attendance</button>
                </div>
              </div>
              <p style={{ fontSize: "0.82rem", color: "#64748b" }}>
                Multipliers: A = 0, H = 0.5, P = 1, OT = 1.5, DB = 2. Tap a code badge to cycle quickly; check workers to mark a subset.
              </p>
              <div className="actions-cell" style={{ marginBottom: 10 }}>
                <button type="button" className="btn-sm btn-secondary" onClick={handleCopyYesterdayCrew}>
                  <Copy size={13} /> Copy Yesterday&apos;s Crew
                </button>
                <button
                  type="button"
                  className="btn-sm btn-secondary"
                  onClick={() => {
                    const all: Record<string, boolean> = {};
                    activeEmployeesForDate(db.employees, attDate)
                      .filter((e) => e.payType === "daily")
                      .forEach((e) => { all[e.id] = true; });
                    setAttSelectedIds(all);
                  }}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="btn-sm btn-secondary"
                  onClick={() => {
                    const none: Record<string, boolean> = {};
                    activeEmployeesForDate(db.employees, attDate)
                      .filter((e) => e.payType === "daily")
                      .forEach((e) => { none[e.id] = false; });
                    setAttSelectedIds(none);
                  }}
                >
                  Deselect All
                </button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Worker</th>
                      <th className="num">Daily Wage</th>
                      <th>Code</th>
                      <th>Settlement Lock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeEmployeesForDate(db.employees, attDate)
                      .filter((e) => e.payType === "daily")
                      .map((emp) => {
                        const existing = db.attendance.find(
                          (a) => a.employeeId === emp.id && a.date === attDate
                        );
                        const currentCode: AttendanceCode =
                          attCodes[emp.id] ?? existing?.code ?? "P";
                        return (
                          <tr key={emp.id}>
                            <td>
                              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                                <input
                                  type="checkbox"
                                  checked={Object.keys(attSelectedIds).length === 0 ? true : Boolean(attSelectedIds[emp.id])}
                                  onChange={(e) => {
                                    const next = Object.keys(attSelectedIds).length === 0
                                      ? Object.fromEntries(
                                          activeEmployeesForDate(db.employees, attDate)
                                            .filter((worker) => worker.payType === "daily")
                                            .map((worker) => [worker.id, true])
                                        ) as Record<string, boolean>
                                      : { ...attSelectedIds };
                                    next[emp.id] = e.target.checked;
                                    setAttSelectedIds(next);
                                  }}
                                />
                                <strong>{emp.name}</strong>
                              </label>
                            </td>
                            <td className="num">{formatINR(existing?.lockedWage ?? emp.dailyWage * attendanceCodeToMultiplier(currentCode))}</td>
                            <td>
                              <button
                                type="button"
                                disabled={Boolean(existing?.settlementId)}
                                className={`att-cycle-btn ${currentCode === "A" ? "btn-danger" : currentCode === "P" ? "btn-primary" : "btn-gold"}`}
                                onClick={() => cycleAttendanceCode(emp.id, currentCode)}
                                title="Tap to cycle P -> H -> OT -> DB -> A"
                              >
                                {currentCode}
                              </button>
                            </td>
                            <td>{existing?.settlementId ? "Locked (Settled)" : "Open"}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid-2">
              <form className="card" onSubmit={handleCreateDailySettlement}>
                <h3 className="card-title">Create Daily-Wage Settlement</h3>
                {setEmpId && (
                  <p style={{ fontSize: "0.82rem", color: "#1B4332", marginTop: 0 }}>
                    Open Advance: <strong>{formatINR(getActiveAdvanceBalance(db, setEmpId))}</strong> •
                    Open Loan Balance: <strong>{formatINR(getActiveLoanBalance(db, setEmpId))}</strong>
                  </p>
                )}
                <div className="form-grid">
                  <div className="field">
                    <label>Employee</label>
                    <select value={setEmpId} onChange={(e) => setSetEmpId(e.target.value)} required>
                      <option value="">Select worker</option>
                      {db.employees.filter((e) => e.payType === "daily").map((e) => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>From Date</label>
                    <input type="date" value={setFrom} onChange={(e) => setSetFrom(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label>To Date</label>
                    <input type="date" value={setTo} onChange={(e) => setSetTo(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label>Advance Recovery (₹)</label>
                    <input type="number" min="0" step="0.01" value={setAdvRecovery} onChange={(e) => setSetAdvRecovery(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Loan Deduction Mode</label>
                    <select
                      value={setLoanDedType}
                      onChange={(e) => setSetLoanDedType(e.target.value as "installment" | "manual")}
                    >
                      <option value="installment">Scheduled Installment (Auto)</option>
                      <option value="manual">Manual Entry</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Loan Deduction Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={setLoanDedAmount}
                      readOnly={setLoanDedType === "installment"}
                      onChange={(e) => setSetLoanDedAmount(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn-gold" style={{ marginTop: 12 }}>Generate Daily Settlement</button>
              </form>

              <form className="card" onSubmit={handleCreateMonthlySettlement}>
                <h3 className="card-title">Monthly Salary Settlement</h3>
                {monthlyEmpId && (
                  <p style={{ fontSize: "0.82rem", color: "#1B4332", marginTop: 0 }}>
                    Open Advance: <strong>{formatINR(getActiveAdvanceBalance(db, monthlyEmpId))}</strong> •
                    Open Loan Balance: <strong>{formatINR(getActiveLoanBalance(db, monthlyEmpId))}</strong>
                  </p>
                )}
                <div className="form-grid">
                  <div className="field">
                    <label>Monthly Employee</label>
                    <select value={monthlyEmpId} onChange={(e) => setMonthlyEmpId(e.target.value)} required>
                      <option value="">Select monthly employee</option>
                      {db.employees.filter((e) => e.payType === "monthly").map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} ({formatINR(e.monthlySalary)}/mo)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Month (YYYY-MM)</label>
                    <input type="month" value={monthlyPeriod} onChange={(e) => setMonthlyPeriod(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label>Editable Gross (₹)</label>
                    <input type="number" min="0" step="0.01" value={monthlyGross} onChange={(e) => setMonthlyGross(e.target.value)} placeholder="Defaults to salary" />
                  </div>
                  <div className="field">
                    <label>Advance Recovery (₹)</label>
                    <input type="number" min="0" step="0.01" value={monthlyAdvRec} onChange={(e) => setMonthlyAdvRec(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Loan Deduction Mode</label>
                    <select
                      value={monthlyLoanDedType}
                      onChange={(e) => setMonthlyLoanDedType(e.target.value as "installment" | "manual")}
                    >
                      <option value="installment">Scheduled Installment (Auto)</option>
                      <option value="manual">Manual Entry</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Loan Deduction Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={monthlyLoanDedAmount}
                      readOnly={monthlyLoanDedType === "installment"}
                      onChange={(e) => setMonthlyLoanDedAmount(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>Create Monthly Settlement</button>
              </form>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Batch Wage Settlement Generator (Period Worksheet)</h3>
                  <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "4px 0 0" }}>
                    Lists every employee with unsettled attendance in the period, showing days, gross pay, and editable advance/loan recovery.
                  </p>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <input
                    type="date"
                    value={batchFrom}
                    onChange={(e) => setBatchFrom(e.target.value)}
                    style={{ width: "auto" }}
                  />
                  <input
                    type="date"
                    value={batchTo}
                    onChange={(e) => setBatchTo(e.target.value)}
                    style={{ width: "auto" }}
                  />
                  <button type="button" className="btn-primary" onClick={handleBuildBatchPreview}>
                    Preview Period Payroll
                  </button>
                </div>
              </div>

              {batchPreview.length > 0 && (
                <>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Include</th>
                          <th>Employee</th>
                          <th>Attendance (P/H/OT/DB/A)</th>
                          <th className="num">Total Days</th>
                          <th className="num">Gross (₹)</th>
                          <th className="num">Adv Recovery (₹)</th>
                          <th className="num">Loan Recovery (₹)</th>
                          <th className="num">Net Pay (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {batchPreview.map((row) => {
                          const adv = Number(batchAdvRec[row.employeeId]) || 0;
                          const loan = Number(batchLoanRec[row.employeeId]) || 0;
                          const net = Math.max(0, row.grossAmount - adv - loan);
                          return (
                            <tr key={row.employeeId}>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={Boolean(batchSelected[row.employeeId])}
                                  onChange={(e) =>
                                    setBatchSelected({
                                      ...batchSelected,
                                      [row.employeeId]: e.target.checked,
                                    })
                                  }
                                />
                              </td>
                              <td>
                                <strong>{row.employeeName}</strong>
                              </td>
                              <td style={{ fontSize: "0.8rem" }}>
                                {row.daysPresent}P · {row.daysHalf}H · {row.daysOvertime}OT · {row.daysDouble}DB · {row.daysAbsent}A
                              </td>
                              <td className="num">{formatIndianNumber(row.totalEquivDays, 1)}</td>
                              <td className="num">{formatINR(row.grossAmount)}</td>
                              <td className="num">
                                <input
                                  type="number"
                                  min="0"
                                  max={Math.min(row.grossAmount, row.openAdvanceBalance)}
                                  step="0.01"
                                  value={batchAdvRec[row.employeeId] ?? "0"}
                                  onChange={(e) =>
                                    setBatchAdvRec({
                                      ...batchAdvRec,
                                      [row.employeeId]: e.target.value,
                                    })
                                  }
                                  style={{ width: 96, textAlign: "right" }}
                                />
                                <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                                  Bal: {formatINR(row.openAdvanceBalance)}
                                </div>
                              </td>
                              <td className="num">
                                <input
                                  type="number"
                                  min="0"
                                  max={Math.min(row.grossAmount, row.openLoanBalance)}
                                  step="0.01"
                                  value={batchLoanRec[row.employeeId] ?? "0"}
                                  onChange={(e) =>
                                    setBatchLoanRec({
                                      ...batchLoanRec,
                                      [row.employeeId]: e.target.value,
                                    })
                                  }
                                  style={{ width: 96, textAlign: "right" }}
                                />
                                <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                                  Bal: {formatINR(row.openLoanBalance)}
                                </div>
                              </td>
                              <td className="num">
                                <strong>{formatINR(net)}</strong>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, flexWrap: "wrap", gap: 10 }}>
                    <div style={{ fontSize: "0.9rem", color: "#1B4332" }}>
                      Selected:{" "}
                      <strong>{batchPreview.filter((r) => batchSelected[r.employeeId]).length}</strong> of{" "}
                      {batchPreview.length} employees
                    </div>
                    <button type="button" className="btn-gold" onClick={handleRunBatchSettlements}>
                      Generate Selected Settlements & Update Loans
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Wage Settlements & Payment</h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} style={{ width: "auto" }} />
                  <select value={payMode} onChange={(e) => setPayMode(e.target.value as PaymentMode)} style={{ width: "auto" }}>
                    <option>Cash</option>
                    <option>UPI</option>
                    <option>Bank Transfer</option>
                    <option>Cheque</option>
                  </select>
                  <button
                    className="btn-primary"
                    disabled={selectedSetIds.length === 0}
                    onClick={() => {
                      setDb(markSettlementsPaid(db, selectedSetIds, payDate, payMode));
                      setSelectedSetIds([]);
                    }}
                  >
                    Record Payment ({selectedSetIds.length})
                  </button>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Select</th>
                      <th>Employee</th>
                      <th>Period</th>
                      <th className="num">Gross</th>
                      <th className="num">Adv Ded</th>
                      <th className="num">Loan Ded</th>
                      <th className="num">Net</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.settlements.map((s) => (
                      <tr key={s.id}>
                        <td>
                          {s.status === "due" && (
                            <input
                              type="checkbox"
                              checked={selectedSetIds.includes(s.id)}
                              onChange={(e) =>
                                setSelectedSetIds(
                                  e.target.checked
                                    ? [...selectedSetIds, s.id]
                                    : selectedSetIds.filter((id) => id !== s.id)
                                )
                              }
                            />
                          )}
                        </td>
                        <td>{s.employeeNameSnapshot}</td>
                        <td>{s.periodLabel}</td>
                        <td className="num">{formatINR(s.grossAmount)}</td>
                        <td className="num">{formatINR(s.advanceDeducted)}</td>
                        <td className="num">{formatINR(s.loanDeducted ?? 0)}</td>
                        <td className="num"><strong>{formatINR(s.netAmount)}</strong></td>
                        <td>
                          <span className={`status-chip chip-${s.status}`}>{s.status.toUpperCase()}</span>
                        </td>
                        <td className="actions-cell">
                          {s.status === "due" && (
                            <button
                              className="btn-sm btn-danger"
                              onClick={() => setDb(cancelUnpaidSettlement(db, s.id))}
                            >
                              Cancel
                            </button>
                          )}
                          {s.status === "paid" && (
                            <>
                              <button
                                className="btn-sm btn-secondary"
                                onClick={() => setDb(undoSettlementPayment(db, s.id))}
                              >
                                Undo Pay
                              </button>
                              <button
                                className="btn-sm btn-primary"
                                onClick={() => generatePayslipPdf(s)}
                              >
                                <Printer size={13} /> Payslip PDF
                              </button>
                              <button
                                type="button"
                                className="btn-sm btn-secondary"
                                title="Share Payslip to WhatsApp"
                                onClick={() =>
                                  shareToWhatsApp(
                                    `Payslip — ${s.employeeNameSnapshot}`,
                                    `${db.settings.businessName} Payslip\nEmployee: ${s.employeeNameSnapshot}\nPeriod: ${s.periodLabel}\nGross: ${formatINR(s.grossAmount)}\nAdvance Ded: ${formatINR(s.advanceDeducted)}\nLoan Ded: ${formatINR(s.loanDeducted)}\nNet Payable: ${formatINR(s.netAmount)}\nStatus: ${s.status.toUpperCase()}`
                                  )
                                }
                              >
                                <Share2 size={13} />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* LOANS & ADVANCES MODULE */}
        {tab === "loans" && (
          <>
            <div className="kpi-grid">
              <div className="card">
                <div className="kpi-label">Active Employee Loans Balance</div>
                <div className="kpi-value gold-text">{formatINR(totalOutstandingLoans)}</div>
              </div>
              <div className="card">
                <div className="kpi-label">Open Salary Advances Balance</div>
                <div className="kpi-value">{formatINR(totalOutstandingAdvances)}</div>
              </div>
              <div className="card">
                <div className="kpi-label">Total Loan Repayments Collected</div>
                <div className="kpi-value pos">
                  {formatINR(db.loanRepayments.reduce((s, r) => s + r.amount, 0))}
                </div>
              </div>
            </div>

            <div className="subtabs">
              <button
                className={`subtab-btn ${loanSubTab === "loans" ? "active" : ""}`}
                onClick={() => setLoanSubTab("loans")}
              >
                Employee Loans & Direct Repayment
              </button>
              <button
                className={`subtab-btn ${loanSubTab === "advances" ? "active" : ""}`}
                onClick={() => setLoanSubTab("advances")}
              >
                Short-Term Advances (FIFO)
              </button>
              <button
                className={`subtab-btn ${loanSubTab === "employee_ledger" ? "active" : ""}`}
                onClick={() => setLoanSubTab("employee_ledger")}
              >
                Employee-Wise Loan & Repayment History
              </button>
            </div>

            {loanSubTab === "loans" && (
              <>
                <div className="grid-2">
                  <form className="card" onSubmit={handleSaveLoan}>
                    <h3 className="card-title">
                      {editingLoanId ? "Edit Loan Repayment Plan" : "Disburse Employee Loan"}
                    </h3>
                    <div className="form-grid">
                      <div className="field">
                        <label>Employee</label>
                        <select
                          value={loanEmpId}
                          disabled={Boolean(editingLoanId)}
                          onChange={(e) => setLoanEmpId(e.target.value)}
                          required
                        >
                          <option value="">Select employee</option>
                          {db.employees.map((e) => (
                            <option key={e.id} value={e.id}>{e.name}</option>
                          ))}
                        </select>
                      </div>
                      {!editingLoanId && (
                        <>
                          <div className="field">
                            <label>Disbursement Date</label>
                            <input
                              type="date"
                              value={loanDate}
                              onChange={(e) => setLoanDate(e.target.value)}
                              required
                            />
                          </div>
                          <div className="field">
                            <label>Principal Amount (₹)</label>
                            <input
                              type="number"
                              min="1"
                              step="0.01"
                              value={loanPrincipal}
                              onChange={(e) => {
                                const val = e.target.value;
                                setLoanPrincipal(val);
                                const pNum = Number(val);
                                const tNum = Number(loanTenure);
                                if (loanMode === "installment" && pNum > 0 && tNum > 0) {
                                  setLoanInstallment((pNum / tNum).toFixed(2));
                                }
                              }}
                              required
                            />
                          </div>
                          <div className="field">
                            <label>Disbursement Mode</label>
                            <select
                              value={loanPayMode}
                              onChange={(e) => setLoanPayMode(e.target.value as PaymentMode)}
                            >
                              <option>Bank Transfer</option>
                              <option>Cash</option>
                              <option>UPI</option>
                              <option>Cheque</option>
                            </select>
                          </div>
                        </>
                      )}
                      <div className="field">
                        <label>Payroll Deduction Option</label>
                        <select
                          value={loanMode}
                          onChange={(e) => setLoanMode(e.target.value as LoanDeductionMode)}
                        >
                          <option value="installment">Monthly Installment</option>
                          <option value="manual">Manual Entry During Payroll</option>
                        </select>
                      </div>
                      {loanMode === "installment" && (
                        <>
                          {!editingLoanId && (
                            <div className="field">
                              <label>Tenure (Months, optional)</label>
                              <input
                                type="number"
                                min="1"
                                value={loanTenure}
                                onChange={(e) => {
                                  const tVal = e.target.value;
                                  setLoanTenure(tVal);
                                  const pNum = Number(loanPrincipal);
                                  const tNum = Number(tVal);
                                  if (pNum > 0 && tNum > 0) {
                                    setLoanInstallment((pNum / tNum).toFixed(2));
                                  }
                                }}
                              />
                            </div>
                          )}
                          <div className="field">
                            <label>Monthly Installment (₹)</label>
                            <input
                              type="number"
                              min="1"
                              step="0.01"
                              value={loanInstallment}
                              onChange={(e) => setLoanInstallment(e.target.value)}
                              required
                            />
                          </div>
                        </>
                      )}
                      <div className="field">
                        <label>Notes</label>
                        <input value={loanNotes} onChange={(e) => setLoanNotes(e.target.value)} />
                      </div>
                    </div>
                    <div className="actions-cell" style={{ marginTop: 12 }}>
                      <button type="submit" className="btn-primary">
                        {editingLoanId ? "Update Loan Plan" : "Record Loan"}
                      </button>
                      {editingLoanId && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => {
                            setEditingLoanId(null);
                            setLoanInstallment("");
                            setLoanNotes("");
                          }}
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>
                  </form>

                  <form className="card" onSubmit={handleDirectRepayment}>
                    <h3 className="card-title">Record Direct Loan Repayment (Outside Payroll)</h3>
                    <div className="form-grid">
                      <div className="field">
                        <label>Active Loan</label>
                        <select
                          value={repayLoanId}
                          onChange={(e) => setRepayLoanId(e.target.value)}
                          required
                        >
                          <option value="">Select active loan</option>
                          {db.employeeLoans
                            .filter((l) => l.remainingBalance > 0)
                            .map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.employeeNameSnapshot} — Bal: {formatINR(l.remainingBalance)} ({l.date})
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="field">
                        <label>Repayment Date</label>
                        <input
                          type="date"
                          value={repayDate}
                          onChange={(e) => setRepayDate(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>Amount Received (₹)</label>
                        <input
                          type="number"
                          min="1"
                          step="0.01"
                          value={repayAmount}
                          onChange={(e) => setRepayAmount(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>Mode</label>
                        <select
                          value={repayPayMode}
                          onChange={(e) => setRepayPayMode(e.target.value as PaymentMode)}
                        >
                          <option>Cash</option>
                          <option>UPI</option>
                          <option>Bank Transfer</option>
                          <option>Cheque</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>Notes</label>
                        <input value={repayNotes} onChange={(e) => setRepayNotes(e.target.value)} />
                      </div>
                    </div>
                    <button type="submit" className="btn-gold" style={{ marginTop: 12 }}>
                      Record Repayment
                    </button>
                  </form>
                </div>

                <div className="card">
                  <h3 className="card-title">All Employee Loans</h3>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Employee</th>
                          <th className="num">Principal</th>
                          <th>Deduction Plan</th>
                          <th className="num">Installment</th>
                          <th className="num">Remaining</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {db.employeeLoans.map((l) => (
                          <tr key={l.id}>
                            <td>{l.date}</td>
                            <td>{l.employeeNameSnapshot}</td>
                            <td className="num">{formatINR(l.principalAmount)}</td>
                            <td>{l.deductionMode === "installment" ? "Monthly Installment" : "Manual Entry"}</td>
                            <td className="num">
                              {l.deductionMode === "installment" ? formatINR(l.installmentAmount) : "—"}
                            </td>
                            <td className="num"><strong>{formatINR(l.remainingBalance)}</strong></td>
                            <td>
                              <span className={`status-chip chip-${l.status}`}>{l.status.toUpperCase()}</span>
                            </td>
                            <td className="actions-cell">
                              <button className="btn-sm btn-secondary" onClick={() => startEditLoan(l)}>
                                <Pencil size={13} /> Edit Plan
                              </button>
                              <button
                                className="btn-sm btn-primary"
                                onClick={() => {
                                  setLedgerEmpId(l.employeeId);
                                  setLoanSubTab("employee_ledger");
                                }}
                              >
                                View Ledger
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {loanSubTab === "advances" && (
              <>
                <form className="card" onSubmit={addAdvance}>
                  <h3 className="card-title">Record Short-Term Cash Advance (Recovered FIFO in Payroll)</h3>
                  <div className="form-grid">
                    <div className="field">
                      <label>Employee</label>
                      <select value={advEmpId} onChange={(e) => setAdvEmpId(e.target.value)} required>
                        <option value="">Select employee</option>
                        {db.employees.map((e) => (
                          <option key={e.id} value={e.id}>{e.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Date</label>
                      <input type="date" value={advDate} onChange={(e) => setAdvDate(e.target.value)} required />
                    </div>
                    <div className="field">
                      <label>Amount (₹)</label>
                      <input type="number" min="0" step="0.01" value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} required />
                    </div>
                    <div className="field">
                      <label>Notes</label>
                      <input value={advNotes} onChange={(e) => setAdvNotes(e.target.value)} />
                    </div>
                  </div>
                  <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>Save Advance</button>
                </form>

                <div className="card">
                  <h3 className="card-title">Employee Advances Register</h3>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Employee</th>
                          <th className="num">Original Advance</th>
                          <th className="num">Remaining Balance</th>
                          <th>Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {db.advances.map((a) => (
                          <tr key={a.id}>
                            <td>{a.date}</td>
                            <td>{a.employeeNameSnapshot}</td>
                            <td className="num">{formatINR(a.amount)}</td>
                            <td className="num"><strong>{formatINR(a.remainingBalance)}</strong></td>
                            <td>{a.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {loanSubTab === "employee_ledger" && (
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Separate Employee-Wise Loan & Repayment Statement</h3>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <select
                      value={ledgerEmpId}
                      onChange={(e) => setLedgerEmpId(e.target.value)}
                      style={{ width: "auto", minWidth: 200 }}
                    >
                      <option value="">Select Employee</option>
                      {db.employees.map((e) => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                      ))}
                    </select>
                    {ledgerEmpId && (
                      <>
                        <button
                          className="btn-primary"
                          onClick={() => exportEmployeeLoanStatementPdf(ledgerEmpId)}
                        >
                          <Printer size={14} /> Export Statement PDF
                        </button>
                        <button
                          className="btn-secondary"
                          onClick={() => {
                            const emp = db.employees.find((e) => e.id === ledgerEmpId);
                            const reps = db.loanRepayments.filter((r) => r.employeeId === ledgerEmpId);
                            exportCsvRows(
                              `loan_repayments_${(emp?.name ?? "employee").replace(/\s+/g, "_")}_${todayIso()}.csv`,
                              ["Date", "Loan ID", "Source", "Period / Mode", "Repaid Amount", "Balance After", "Notes"],
                              reps.map((r) => [
                                r.date,
                                r.loanId,
                                r.source,
                                r.source === "payroll" ? r.periodLabel ?? "" : r.paymentMode ?? "",
                                r.amount,
                                r.balanceAfter,
                                r.notes,
                              ])
                            );
                          }}
                        >
                          <Download size={14} /> Export CSV
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {ledgerEmpId ? (
                  <>
                    <div className="kpi-grid">
                      <div className="card">
                        <div className="kpi-label">Total Loan Disbursed</div>
                        <div className="kpi-value">
                          {formatINR(
                            db.employeeLoans
                              .filter((l) => l.employeeId === ledgerEmpId)
                              .reduce((s, l) => s + l.principalAmount, 0)
                          )}
                        </div>
                      </div>
                      <div className="card">
                        <div className="kpi-label">Total Repaid (Payroll + Direct)</div>
                        <div className="kpi-value pos">
                          {formatINR(
                            db.loanRepayments
                              .filter((r) => r.employeeId === ledgerEmpId)
                              .reduce((s, r) => s + r.amount, 0)
                          )}
                        </div>
                      </div>
                      <div className="card">
                        <div className="kpi-label">Outstanding Loan Balance</div>
                        <div className="kpi-value gold-text">
                          {formatINR(getActiveLoanBalance(db, ledgerEmpId))}
                        </div>
                      </div>
                      <div className="card">
                        <div className="kpi-label">Open Short-Term Advances</div>
                        <div className="kpi-value">
                          {formatINR(getActiveAdvanceBalance(db, ledgerEmpId))}
                        </div>
                      </div>
                    </div>

                    <h4>Loan Accounts for Selected Employee</h4>
                    <div className="table-wrap" style={{ marginBottom: 18 }}>
                      <table>
                        <thead>
                          <tr>
                            <th>Loan ID</th>
                            <th>Date</th>
                            <th className="num">Principal</th>
                            <th>Deduction Mode</th>
                            <th className="num">Monthly Inst.</th>
                            <th className="num">Remaining</th>
                            <th>Status</th>
                            <th>Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {db.employeeLoans
                            .filter((l) => l.employeeId === ledgerEmpId)
                            .map((l) => (
                              <tr key={l.id}>
                                <td>{l.id}</td>
                                <td>{l.date}</td>
                                <td className="num">{formatINR(l.principalAmount)}</td>
                                <td>{l.deductionMode === "installment" ? "Monthly Installment" : "Manual"}</td>
                                <td className="num">
                                  {l.deductionMode === "installment" ? formatINR(l.installmentAmount) : "—"}
                                </td>
                                <td className="num"><strong>{formatINR(l.remainingBalance)}</strong></td>
                                <td>
                                  <span className={`status-chip chip-${l.status}`}>{l.status.toUpperCase()}</span>
                                </td>
                                <td>{l.notes}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>

                    <h4>Every Repayment Transaction (Payroll & Direct)</h4>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Loan ID</th>
                            <th>Source</th>
                            <th>Payroll Period / Mode</th>
                            <th className="num">Amount Repaid</th>
                            <th className="num">Balance After</th>
                            <th>Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {db.loanRepayments
                            .filter((r) => r.employeeId === ledgerEmpId)
                            .map((r) => (
                              <tr key={r.id}>
                                <td>{r.date}</td>
                                <td>{r.loanId}</td>
                                <td>{r.source === "payroll" ? "Payroll Deduction" : "Direct Repayment"}</td>
                                <td>
                                  {r.source === "payroll"
                                    ? r.periodLabel ?? "Settlement"
                                    : r.paymentMode ?? "Direct"}
                                </td>
                                <td className="num pos">{formatINR(r.amount)}</td>
                                <td className="num"><strong>{formatINR(r.balanceAfter)}</strong></td>
                                <td>{r.notes}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p style={{ color: "#64748b" }}>Select an employee above to view their loan accounts and repayment history.</p>
                )}
              </div>
            )}
          </>
        )}

        {/* CROPS & FERTILIZER */}
        {tab === "crops" && (
          <>
            <form className="card" onSubmit={saveCrop}>
              <h3 className="card-title">{editingCropId ? "Edit Crop / Block" : "Add Crop / Block"}</h3>
              <div className="form-grid">
                <div className="field">
                  <label>Name</label>
                  <input value={cropName} onChange={(e) => setCropName(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Type</label>
                  <select value={cropType} onChange={(e) => setCropType(e.target.value as CropType)}>
                    <option value="seasonal">Seasonal</option>
                    <option value="perennial">Perennial</option>
                    <option value="overhead">Overhead</option>
                  </select>
                </div>
                <div className="field">
                  <label>Area (Acres)</label>
                  <input type="number" step="0.01" min="0" value={cropArea} onChange={(e) => setCropArea(e.target.value)} />
                </div>
                <div className="field">
                  <label>Start Date</label>
                  <input type="date" value={cropStart} onChange={(e) => setCropStart(e.target.value)} />
                </div>
                <div className="field">
                  <label>Planned Harvest Date</label>
                  <input type="date" value={cropHarvest} onChange={(e) => setCropHarvest(e.target.value)} />
                </div>
                <div className="field">
                  <label>Block Label (fallback)</label>
                  <input value={cropBlock} onChange={(e) => setCropBlock(e.target.value)} placeholder="Auto-filled from selected blocks" />
                </div>
              </div>

              {db.blocks.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#334155" }}>
                    Link Farm Blocks (tap to select/deselect)
                  </label>
                  <div className="chip-selector-group">
                    {db.blocks.map((blk) => {
                      const active = cropSelectedBlockIds.includes(blk.id);
                      return (
                        <button
                          key={blk.id}
                          type="button"
                          className={`tag-chip-btn ${active ? "selected" : ""}`}
                          onClick={() =>
                            setCropSelectedBlockIds(
                              active
                                ? cropSelectedBlockIds.filter((id) => id !== blk.id)
                                : [...cropSelectedBlockIds, blk.id]
                            )
                          }
                        >
                          <MapPin size={12} /> {blk.name} ({formatIndianNumber(blk.totalAreaAcres, 2)} ac)
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {db.gateValves.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#334155" }}>
                    Link Gate Valves (tap to select/deselect)
                  </label>
                  <div className="chip-selector-group">
                    {db.gateValves.map((gv) => {
                      const active = cropSelectedValveIds.includes(gv.id);
                      return (
                        <button
                          key={gv.id}
                          type="button"
                          className={`tag-chip-btn ${active ? "selected" : ""}`}
                          onClick={() =>
                            setCropSelectedValveIds(
                              active
                                ? cropSelectedValveIds.filter((id) => id !== gv.id)
                                : [...cropSelectedValveIds, gv.id]
                            )
                          }
                        >
                          <Gauge size={12} /> {gv.valveNumber} · {gv.blockNameSnapshot}
                          {gv.areaServedAcres ? ` (${formatIndianNumber(gv.areaServedAcres, 2)} ac)` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="actions-cell" style={{ marginTop: 14 }}>
                <button type="submit" className="btn-primary">
                  {editingCropId ? "Update Crop" : "Add Crop"}
                </button>
                {editingCropId && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setEditingCropId(null);
                      setCropName("");
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Crop ↔ Block ↔ Gate Valve Cross-Lookup</h3>
                  <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "4px 0 0" }}>
                    Select any Crop to view its Blocks & Gate Valves, or select any Block / Gate Valve to view all applicable Crops.
                  </p>
                </div>
                <button type="button" className="btn-sm btn-secondary" onClick={() => setTab("masters")}>
                  Manage Blocks & Valves
                </button>
              </div>

              <div className="subtabs">
                <button
                  type="button"
                  className={`subtab-btn ${infraLookupMode === "crop" ? "active" : ""}`}
                  onClick={() => {
                    setInfraLookupMode("crop");
                    setInfraLookupId("");
                  }}
                >
                  By Crop
                </button>
                <button
                  type="button"
                  className={`subtab-btn ${infraLookupMode === "block" ? "active" : ""}`}
                  onClick={() => {
                    setInfraLookupMode("block");
                    setInfraLookupId("");
                  }}
                >
                  By Block
                </button>
                <button
                  type="button"
                  className={`subtab-btn ${infraLookupMode === "valve" ? "active" : ""}`}
                  onClick={() => {
                    setInfraLookupMode("valve");
                    setInfraLookupId("");
                  }}
                >
                  By Gate Valve
                </button>
              </div>

              <div className="form-grid" style={{ marginBottom: 14 }}>
                <div className="field">
                  <label>
                    Select {infraLookupMode === "crop" ? "Crop" : infraLookupMode === "block" ? "Farm Block" : "Gate Valve"}
                  </label>
                  <select value={infraLookupId} onChange={(e) => setInfraLookupId(e.target.value)}>
                    <option value="">-- Choose to inspect --</option>
                    {infraLookupMode === "crop" &&
                      db.crops
                        .filter((c) => !c.isProtected)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({formatIndianNumber(c.areaAcres, 2)} ac)
                          </option>
                        ))}
                    {infraLookupMode === "block" &&
                      db.blocks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({formatIndianNumber(b.totalAreaAcres, 2)} ac)
                        </option>
                      ))}
                    {infraLookupMode === "valve" &&
                      db.gateValves.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.valveNumber} — {v.blockNameSnapshot}
                          {v.areaServedAcres ? ` (${formatIndianNumber(v.areaServedAcres, 2)} ac)` : ""}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {infraLookupId && infraLookupMode === "crop" && (() => {
                const info = getCropInfrastructure(db, infraLookupId);
                return (
                  <div className="grid-2">
                    <div>
                      <div className="kpi-label">Applicable Blocks ({info.blocks.length})</div>
                      <div style={{ marginTop: 8 }}>
                        {info.blocks.length === 0 ? (
                          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No blocks linked to this crop yet.</p>
                        ) : (
                          info.blocks.map((b) => (
                            <span key={b.id} className="tag-chip">
                              <MapPin size={12} /> {b.name} · {formatIndianNumber(b.totalAreaAcres, 2)} ac · {b.waterSource}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">Applicable Gate Valves ({info.valves.length})</div>
                      <div style={{ marginTop: 8 }}>
                        {info.valves.length === 0 ? (
                          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No gate valves linked to this crop yet.</p>
                        ) : (
                          info.valves.map((v) => (
                            <span key={v.id} className="tag-chip tag-chip-gold">
                              <Gauge size={12} /> {v.valveNumber} ({v.size}) · {v.irrigationZone}
                              {v.areaServedAcres ? ` · ${formatIndianNumber(v.areaServedAcres, 2)} ac` : ""}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {infraLookupId && infraLookupMode === "block" && (() => {
                const info = getBlockCropsAndValves(db, infraLookupId);
                return (
                  <div className="grid-2">
                    <div>
                      <div className="kpi-label">
                        Crops in {info.block?.name} ({info.crops.length} · {formatIndianNumber(info.plantedAcres, 2)} / {formatIndianNumber(info.block?.totalAreaAcres ?? 0, 2)} ac)
                      </div>
                      <div style={{ marginTop: 8 }}>
                        {info.crops.length === 0 ? (
                          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No crops linked to this block.</p>
                        ) : (
                          info.crops.map((c) => (
                            <span key={c.id} className="tag-chip">
                              <Sprout size={12} /> {c.name} ({formatIndianNumber(c.areaAcres, 2)} ac)
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">Gate Valves in Block ({info.valves.length})</div>
                      <div style={{ marginTop: 8 }}>
                        {info.valves.length === 0 ? (
                          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No gate valves configured for this block.</p>
                        ) : (
                          info.valves.map((v) => (
                            <span key={v.id} className="tag-chip tag-chip-gold">
                              <Gauge size={12} /> {v.valveNumber} · {v.size} · {v.irrigationZone}
                              {v.areaServedAcres ? ` (${formatIndianNumber(v.areaServedAcres, 2)} ac)` : ""}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {infraLookupId && infraLookupMode === "valve" && (() => {
                const info = getValveCropsAndBlock(db, infraLookupId);
                return (
                  <div className="grid-2">
                    <div>
                      <div className="kpi-label">Gate Valve & Parent Block</div>
                      <div style={{ marginTop: 8 }}>
                        <span className="tag-chip tag-chip-gold">
                          <Gauge size={12} /> {info.valve?.valveNumber} · {info.valve?.size} · {info.valve?.valveType}
                          {info.valve?.areaServedAcres ? ` · ${formatIndianNumber(info.valve.areaServedAcres, 2)} ac` : ""}
                        </span>
                        {info.block && (
                          <span className="tag-chip">
                            <MapPin size={12} /> {info.block.name} ({formatIndianNumber(info.block.totalAreaAcres, 2)} ac)
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">Applicable Crops Irrigated ({info.crops.length})</div>
                      <div style={{ marginTop: 8 }}>
                        {info.crops.length === 0 ? (
                          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>No crops linked to this gate valve.</p>
                        ) : (
                          info.crops.map((c) => (
                            <span key={c.id} className="tag-chip">
                              <Sprout size={12} /> {c.name} ({formatIndianNumber(c.areaAcres, 2)} ac)
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <section className="card">
              <h3 className="card-title">Crop Cost, Expenses & Performance Detail</h3>
              <p className="muted">Select a crop to see every expense, labour entry, subsidy and recorded field activity.</p>
              <div className="field"><label>Select crop</label><select value={cropDetailId} onChange={e=>setCropDetailId(e.target.value)}>{db.crops.filter(c=>!c.isProtected).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              {(() => { const c=db.crops.find(x=>x.id===cropDetailId); if(!c)return <p className="muted">Add a crop to view its detail.</p>; const expenses=db.expenses.filter(x=>x.cropId===c.id).sort((a,b)=>b.date.localeCompare(a.date)); const labour=db.attendance.filter(x=>x.cropId===c.id).sort((a,b)=>b.date.localeCompare(a.date)); const subsidies=db.cropSubsidies.filter(x=>x.cropId===c.id).sort((a,b)=>b.date.localeCompare(a.date)); const photos=db.cropPhotos.filter(x=>x.cropId===c.id).sort((a,b)=>b.date.localeCompare(a.date)); const cashSub=subsidies.reduce((n,x)=>n+(x.kind==="cash"?x.amount:Math.max(0,(x.marketCost||0)-(x.subsidisedCost||0))),0); return <><div className="kpi-grid"><div className="kpi-card"><div className="kpi-label">Recorded expenses</div><div className="kpi-value">{formatINR(expenses.reduce((n,x)=>n+x.amount,0))}</div></div><div className="kpi-card"><div className="kpi-label">Labour recorded</div><div className="kpi-value">{formatINR(labour.reduce((n,x)=>n+x.lockedWage,0))}</div></div><div className="kpi-card"><div className="kpi-label">Subsidy benefit</div><div className="kpi-value pos">{formatINR(cashSub)}</div></div></div>
              <h4>Expense register ({expenses.length})</h4>{expenses.length===0?<p className="muted">No expenses linked to this crop yet. Add them in Transactions and select this crop.</p>:<div className="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Amount</th><th>Payment</th><th>Notes</th></tr></thead><tbody>{expenses.map(x=><tr key={x.id}><td>{x.date}</td><td>{x.categoryNameSnapshot}</td><td className="num">{formatINR(x.amount)}</td><td>{x.paymentMode}</td><td>{x.notes||"—"}</td></tr>)}</tbody></table></div>}
              <h4>Subsidy register ({subsidies.length})</h4>{subsidies.length===0?<p className="muted">No subsidies recorded.</p>:<div className="table-wrap"><table><thead><tr><th>Date</th><th>Scheme / Input</th><th>Type</th><th>Cash / Market</th><th>Paid</th><th>Benefit</th><th>Action</th></tr></thead><tbody>{subsidies.map(x=><tr key={x.id}><td>{x.date}</td><td>{x.scheme}{x.itemName?` · ${x.itemName}`:""}</td><td>{x.kind==="cash"?"Cash":"Input"}</td><td className="num">{formatINR(x.kind==="cash"?x.amount||0:x.marketCost||0)}</td><td className="num">{formatINR(x.subsidisedCost||0)}</td><td className="num pos">{formatINR(x.kind==="cash"?x.amount||0:Math.max(0,(x.marketCost||0)-(x.subsidisedCost||0)))}</td><td><button type="button" className="btn-sm btn-danger" onClick={()=>{if(window.confirm("Delete this subsidy record?"))setDb(previous=>previous?{...previous,cropSubsidies:(previous.cropSubsidies??[]).filter(z=>z.id!==x.id)}:previous);}}>Delete</button></td></tr>)}</tbody></table></div>}
              <h4>Growth photo timeline ({photos.length})</h4><div className="form-grid"><div className="field"><label>Photo date</label><input type="date" value={cropPhotoDate} onChange={e=>setCropPhotoDate(e.target.value)}/></div><div className="field"><label>Notes / growth stage</label><input value={cropPhotoNotes} onChange={e=>setCropPhotoNotes(e.target.value)} placeholder="e.g. 30 days after planting"/></div><div className="field"><label>Take / choose photo</label><input type="file" accept="image/*" capture="environment" onChange={e=>{const f=e.target.files?.[0];if(f)addCropPhoto(f,c.id);e.currentTarget.value="";}}/></div></div><p className="muted">Photos are resized to max 1280 px and JPEG-compressed before being saved in the encrypted local vault. They count toward browser storage and are included in backups. The app limits each crop to 50 photos; keep regular backups and periodically download photos separately if you need long-term archives.</p>{photos.length>0&&<div className="crop-photo-grid">{photos.map(ph=><article className="crop-photo-card" key={ph.id}><img src={ph.dataUrl} alt={`${c.name} ${ph.date}`}/><div><strong>{ph.date}</strong><div className="muted">{ph.notes||"Growth record"} · {(ph.fileSizeBytes/1024).toFixed(0)} KB</div><button type="button" className="btn-sm btn-danger" onClick={()=>setDb(previous=>previous?{...previous,cropPhotos:(previous.cropPhotos??[]).filter(x=>x.id!==ph.id)}:previous)}>Delete photo</button></div></article>)}</div>}</> })()}
            </section>
            <section className="card"><h3 className="card-title"><Gift size={18}/> Crop Subsidies</h3><p className="muted">Cash grants add to the crop's subsidy benefit. For subsidised seeds or fertiliser, record market value and what you actually paid; only the difference is counted as subsidy benefit. The actual paid amount should still be entered as a crop expense in Transactions.</p><form onSubmit={saveCropSubsidy}><div className="form-grid"><div className="field"><label>Crop</label><select required value={cropSubsidyId} onChange={e=>setCropSubsidyId(e.target.value)}><option value="">Select crop</option>{db.crops.filter(c=>!c.isProtected).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div><div className="field"><label>Date</label><input type="date" value={subsidyDate} onChange={e=>setSubsidyDate(e.target.value)}/></div><div className="field"><label>Scheme / Department</label><input value={subsidyScheme} onChange={e=>setSubsidyScheme(e.target.value)} placeholder="Seed subsidy / Agriculture Dept." required/></div><div className="field"><label>Subsidy type</label><select value={subsidyKind} onChange={e=>setSubsidyKind(e.target.value as "cash"|"input")}><option value="cash">Cash amount</option><option value="input">Subsidised input (seed / fertiliser)</option></select></div>{subsidyKind==="cash"?<div className="field"><label>Subsidy amount (₹)</label><input type="number" min="0.01" step="0.01" value={subsidyAmount} onChange={e=>setSubsidyAmount(e.target.value)} required/></div>:<><div className="field"><label>Input / item</label><input value={subsidyItem} onChange={e=>setSubsidyItem(e.target.value)} placeholder="Seed variety / fertiliser"/></div><div className="field"><label>Actual market cost (₹)</label><input type="number" min="0.01" step="0.01" value={subsidyMarketCost} onChange={e=>setSubsidyMarketCost(e.target.value)} required/></div><div className="field"><label>Subsidised amount you paid (₹)</label><input type="number" min="0" step="0.01" value={subsidyPaidCost} onChange={e=>setSubsidyPaidCost(e.target.value)} required/></div></>}</div><button className="btn-primary" type="submit"><Plus size={15}/> Save subsidy</button></form></section>

            <div className="card">
              <h3 className="card-title">Crop Master & Harvest Countdown</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Blocks & Gate Valves</th>
                      <th className="num">Area</th>
                      <th>Days Left</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.crops.map((c) => {
                      const days = daysUntilDate(c.plannedHarvestDate);
                      return (
                        <tr key={c.id}>
                          <td>{c.name}</td>
                          <td>{c.type}</td>
                          <td>
                            <div>{c.block}</div>
                            {!c.isProtected && (() => {
                              const inf = getCropInfrastructure(db, c.id);
                              return inf.valves.length > 0 ? (
                                <div style={{ marginTop: 3 }}>
                                  {inf.valves.map((v) => (
                                    <span key={v.id} className="tag-chip tag-chip-gold">
                                      {v.valveNumber}
                                    </span>
                                  ))}
                                </div>
                              ) : null;
                            })()}
                          </td>
                          <td className="num">{formatIndianNumber(c.areaAcres, 2)} ac</td>
                          <td>{days === null ? "—" : `${days} days`}</td>
                          <td className="actions-cell">
                            <button className="btn-sm btn-secondary" onClick={() => startEditCrop(c)}>
                              <Pencil size={13} /> Edit
                            </button>
                            {!c.isProtected && (
                              <button className="btn-sm btn-danger" onClick={() => handleDeleteCrop(c.id)}>
                                <Trash2 size={13} /> Delete
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">Fertilizer Plan</h3>
              <form className="form-grid" onSubmit={addFertPlanItem} style={{ marginBottom: 14 }}>
                <div className="field">
                  <label>Crop</label>
                  <select value={fertCropId} onChange={(e) => setFertCropId(e.target.value)}>
                    {db.crops.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Planned Date</label>
                  <input type="date" value={fertDate} onChange={(e) => setFertDate(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Product</label>
                  <input value={fertProduct} onChange={(e) => setFertProduct(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Qty & Unit</label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input type="number" step="0.01" min="0" value={fertQty} onChange={(e) => setFertQty(e.target.value)} />
                    <input value={fertUnit} onChange={(e) => setFertUnit(e.target.value)} style={{ width: 72 }} />
                  </div>
                </div>
                <div className="field">
                  <label>Method</label>
                  <input
                    value={fertMethod}
                    onChange={(e) => setFertMethod(e.target.value)}
                    placeholder="Drip / Soil"
                  />
                </div>
                <div className="field">
                  <label>Est. Cost (₹)</label>
                  <input type="number" step="0.01" min="0" value={fertEstCost} onChange={(e) => setFertEstCost(e.target.value)} />
                </div>
                <button type="submit" className="btn-primary">Add Schedule</button>
              </form>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Crop</th>
                      <th>Product & Method</th>
                      <th className="num">Est. Cost</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.fertPlan.map((f) => (
                      <tr key={f.id}>
                        <td>{f.plannedDate}</td>
                        <td>{f.cropNameSnapshot}</td>
                        <td>{f.product} ({f.quantity} {f.unit} • {f.method})</td>
                        <td className="num">{formatINR(f.actualCost ?? f.estimatedCost)}</td>
                        <td>{f.status}</td>
                        <td>
                          {f.status === "Planned" && (
                            <button
                              className="btn-sm btn-primary"
                              onClick={() =>
                                setDb(
                                  markFertilizerDone(
                                    db,
                                    f.id,
                                    f.estimatedCost,
                                    todayIso(),
                                    true,
                                    "Cash"
                                  )
                                )
                              }
                            >
                              Mark Done & Post Expense
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">AI Crop Scouting & Pest/Disease Diagnosis</h3>
                  <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "4px 0 0" }}>
                    Snap a photo of a leaf, stem, or pest issue to get an AI diagnosis & remedy logged directly to this crop.
                  </p>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label>Crop</label>
                  <select value={scoutCropId} onChange={(e) => setScoutCropId(e.target.value)}>
                    {db.crops.filter((c) => !c.isProtected).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Symptoms / Notes (optional)</label>
                  <input value={scoutNotes} onChange={(e) => setScoutNotes(e.target.value)} placeholder="e.g. Yellowing on lower leaves" />
                </div>
                <div className="field">
                  <label>&nbsp;</label>
                  <label className="btn-primary" style={{ margin: 0 }}>
                    <Camera size={15} /> {scoutLoading ? "Diagnosing..." : "Scan Leaf / Crop Photo"}
                    <input type="file" accept="image/*" capture="environment" hidden onChange={handleScoutPhotoUpload} />
                  </label>
                </div>
              </div>
              {db.cropIssues.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  {db.cropIssues.slice(0, 6).map((iss) => (
                    <div className="snapshot-row" key={iss.id}>
                      <div>
                        <strong>{iss.issueType}</strong> · {iss.cropNameSnapshot}{" "}
                        <span className={`status-chip ${iss.severity === "High" ? "chip-due" : "chip-active"}`}>
                          {iss.severity}
                        </span>
                        <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: 3 }}>{iss.description}</div>
                        <div style={{ fontSize: "0.78rem", color: "#16794c", marginTop: 2 }}>
                          <strong>Remedy:</strong> {iss.remedy}
                        </div>
                      </div>
                      <span style={{ fontSize: "0.75rem", color: "#64748b" }}>{iss.date}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* OPS & AI HUB */}
        {tab === "ops" && (
          <OpsHub
            db={db}
            onUpdateDb={(next, msg) => {
              setDb(next);
              setNotice(msg);
            }}
            onNavigateTab={(t) => setTab(t)}
          />
        )}

        {/* REPORTS — ENTERPRISE REPORTING CENTER */}
        {tab === "reports" && dashboard && balanceSheet && enterpriseReports && (
          <>
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Enterprise Reports Filter & Exports</h3>
                  <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "4px 0 0" }}>
                    Filter by period or crop across Unit Economics, Cash & Spend, Buyer Aging, Payroll Reconciliation, and Balance Sheet.
                  </p>
                </div>
                <div className="actions-cell">
                  <button type="button" className="btn-primary" onClick={exportErpPdf}>
                    <Download size={15} /> Executive PDF
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      exportCsvRows(
                        `crop_unit_economics_${todayIso()}.csv`,
                        [
                          "Crop",
                          "Area (ac)",
                          "Revenue",
                          "Direct Exp",
                          "Direct Labour",
                          "Overhead",
                          "Total Cost",
                          "Profit",
                          "Margin %",
                          "ROI %",
                          "Cost/Acre",
                          "Profit/Acre",
                        ],
                        enterpriseReports.cropEconomics.map((r) => [
                          r.crop.name,
                          r.crop.areaAcres,
                          r.revenue,
                          r.directExpenses,
                          r.directLabour,
                          r.allocatedOverhead.toFixed(2),
                          r.totalCost.toFixed(2),
                          r.profit.toFixed(2),
                          r.marginPct === null ? "" : r.marginPct.toFixed(1),
                          r.roiPct === null ? "" : r.roiPct.toFixed(1),
                          r.costPerAcre === null ? "" : r.costPerAcre.toFixed(2),
                          r.profitPerAcre === null ? "" : r.profitPerAcre.toFixed(2),
                        ])
                      )
                    }
                  >
                    <Download size={15} /> Export CSV
                  </button>
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>From Date</label>
                  <input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} />
                </div>
                <div className="field">
                  <label>To Date</label>
                  <input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} />
                </div>
                <div className="field">
                  <label>Crop Filter</label>
                  <select value={repCropFilter} onChange={(e) => setRepCropFilter(e.target.value)}>
                    <option value="">All Crops</option>
                    {db.crops
                      .filter((c) => !c.isProtected)
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                </div>
                <div className="field">
                  <label>&nbsp;</label>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setRepFrom("");
                      setRepTo("");
                      setRepCropFilter("");
                    }}
                  >
                    Reset Filters
                  </button>
                </div>
              </div>
            </div>

            <div className="kpi-grid">
              <div className="card">
                <div className="kpi-label">Filtered Revenue</div>
                <div className="kpi-value pos">{formatINR(enterpriseReports.totalRevenue)}</div>
              </div>
              <div className="card">
                <div className="kpi-label">Collection Rate</div>
                <div className="kpi-value">{formatIndianNumber(enterpriseReports.collectionRatePct, 1)}%</div>
              </div>
              <div className="card">
                <div className="kpi-label">Operating Costs (Exp + Labour)</div>
                <div className="kpi-value neg">
                  {formatINR(enterpriseReports.totalExpenses + enterpriseReports.totalLabour)}
                </div>
              </div>
              <div className="card">
                <div className="kpi-label">Net Operating Profit</div>
                <div className={`kpi-value ${enterpriseReports.netOperatingProfit >= 0 ? "pos" : "neg"}`}>
                  {formatINR(enterpriseReports.netOperatingProfit)}
                </div>
              </div>
            </div>

            <div className="subtabs">
              <button
                type="button"
                className={`subtab-btn ${reportSubTab === "unit_economics" ? "active" : ""}`}
                onClick={() => setReportSubTab("unit_economics")}
              >
                Crop P&L & Unit Economics
              </button>
              <button
                type="button"
                className={`subtab-btn ${reportSubTab === "cash_spend" ? "active" : ""}`}
                onClick={() => setReportSubTab("cash_spend")}
              >
                Cash Flow & Spend
              </button>
              <button
                type="button"
                className={`subtab-btn ${reportSubTab === "aging" ? "active" : ""}`}
                onClick={() => setReportSubTab("aging")}
              >
                Receivables & Buyer Aging
              </button>
              <button
                type="button"
                className={`subtab-btn ${reportSubTab === "payroll_recon" ? "active" : ""}`}
                onClick={() => setReportSubTab("payroll_recon")}
              >
                Payroll & Loan Reconciliation
              </button>
              <button type="button" className={`subtab-btn ${reportSubTab === "balance_land" ? "active" : ""}`} onClick={() => setReportSubTab("balance_land")}>Balance Sheet & Land Map</button>
              <button type="button" className={`subtab-btn ${reportSubTab === "crop_detail" ? "active" : ""}`} onClick={() => setReportSubTab("crop_detail")}>Crop Details</button>
              <button type="button" className={`subtab-btn ${reportSubTab === "block_detail" ? "active" : ""}`} onClick={() => setReportSubTab("block_detail")}>Block Wise</button>
              <button type="button" className={`subtab-btn ${reportSubTab === "valve_detail" ? "active" : ""}`} onClick={() => setReportSubTab("valve_detail")}>Gate Valve Wise</button>
              <button type="button" className={`subtab-btn ${reportSubTab === "activity_detail" ? "active" : ""}`} onClick={() => setReportSubTab("activity_detail")}>Cultivation Activities</button>
            </div>

            {reportSubTab === "unit_economics" && (
              <div className="card">
                <h3 className="card-title">Crop-Wise Profitability & Per-Acre Unit Economics</h3>
                <p style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 4 }}>
                  Includes direct costs, labour, allocated overhead, margin %, ROI %, and per-acre breakeven metrics.
                </p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Crop</th>
                        <th className="num">Area</th>
                        <th className="num">Revenue</th>
                        <th className="num">Total Cost</th>
                        <th className="num">Net Profit</th>
                        <th className="num">Margin</th>
                        <th className="num">ROI</th>
                        <th className="num">Cost / Acre</th>
                        <th className="num">Profit / Acre</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enterpriseReports.cropEconomics.map((r) => (
                        <tr key={r.crop.id}>
                          <td>
                            <strong>{r.crop.name}</strong>
                            <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                              {r.linkedBlocksCount} block(s) · {r.linkedValvesCount} valve(s)
                            </div>
                          </td>
                          <td className="num">{formatIndianNumber(r.crop.areaAcres, 2)} ac</td>
                          <td className="num pos">{formatINR(r.revenue)}</td>
                          <td className="num">{formatINR(r.totalCost)}</td>
                          <td className={`num ${r.profit >= 0 ? "pos" : "neg"}`}>
                            <strong>{formatINR(r.profit)}</strong>
                          </td>
                          <td className="num">
                            {r.marginPct === null ? "—" : `${formatIndianNumber(r.marginPct, 1)}%`}
                          </td>
                          <td className="num">
                            {r.roiPct === null ? "—" : `${formatIndianNumber(r.roiPct, 1)}%`}
                          </td>
                          <td className="num">
                            {r.costPerAcre === null ? "—" : formatINR(r.costPerAcre)}
                          </td>
                          <td className={`num ${(r.profitPerAcre ?? 0) >= 0 ? "pos" : "neg"}`}>
                            {r.profitPerAcre === null ? "—" : formatINR(r.profitPerAcre)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {reportSubTab === "cash_spend" && (
              <div className="grid-2">
                <div className="card">
                  <h3 className="card-title">Expense Breakdown by Category</h3>
                  {enterpriseReports.categorySpend.length === 0 ? (
                    <p style={{ color: "#64748b" }}>No expenses in selected filter range.</p>
                  ) : (
                    enterpriseReports.categorySpend.map((c) => (
                      <div key={c.category} style={{ marginBottom: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem" }}>
                          <span>
                            <strong>{c.category}</strong> ({c.txCount} tx)
                          </span>
                          <span>
                            <strong>{formatINR(c.amount)}</strong> ({formatIndianNumber(c.sharePct, 1)}%)
                          </span>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${Math.min(100, c.sharePct)}%` }} />
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="card">
                  <h3 className="card-title">Outflow by Payment Mode</h3>
                  {enterpriseReports.paymentModeSplit.length === 0 ? (
                    <p style={{ color: "#64748b" }}>No expense outflows in selected filter range.</p>
                  ) : (
                    enterpriseReports.paymentModeSplit.map((m) => (
                      <div key={m.mode} style={{ marginBottom: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.88rem" }}>
                          <strong>{m.mode}</strong>
                          <span>
                            {formatINR(m.outflow)} ({formatIndianNumber(m.sharePct, 1)}%)
                          </span>
                        </div>
                        <div className="progress-track">
                          <div
                            className="progress-fill progress-fill-gold"
                            style={{ width: `${Math.min(100, m.sharePct)}%` }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {reportSubTab === "aging" && (
              <div className="card">
                <h3 className="card-title">Receivables & Buyer Aging Schedule</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Buyer / Mandi</th>
                        <th className="num">Lots</th>
                        <th className="num">Billed</th>
                        <th className="num">Received</th>
                        <th className="num">Pending</th>
                        <th className="num">0–30 Days</th>
                        <th className="num">31–60 Days</th>
                        <th className="num">60+ Days</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enterpriseReports.buyerAging.map((b) => (
                        <tr key={b.buyerId}>
                          <td><strong>{b.buyerName}</strong></td>
                          <td className="num">{b.invoiceCount}</td>
                          <td className="num">{formatINR(b.totalBilled)}</td>
                          <td className="num pos">{formatINR(b.totalReceived)}</td>
                          <td className={`num ${b.pending > 0 ? "neg" : "pos"}`}>
                            <strong>{formatINR(b.pending)}</strong>
                          </td>
                          <td className="num">{formatINR(b.bucket0to30)}</td>
                          <td className="num">{formatINR(b.bucket31to60)}</td>
                          <td className="num neg">{formatINR(b.bucket60Plus)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {reportSubTab === "payroll_recon" && (
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Employee-Wise Payroll, Advance & Loan Reconciliation</h3>
                  <button
                    type="button"
                    className="btn-sm btn-secondary"
                    onClick={() =>
                      exportCsvRows(
                        `payroll_reconciliation_${todayIso()}.csv`,
                        [
                          "Employee",
                          "Pay Type",
                          "Gross Earned",
                          "Open Advance",
                          "Open Loan",
                          "Settlements Paid",
                          "Settlements Due",
                          "Unsettled Attendance",
                        ],
                        enterpriseReports.payrollReconciliation.map((r) => [
                          r.employee.name,
                          r.employee.payType,
                          r.grossWagesEarned,
                          r.openAdvance,
                          r.openLoan,
                          r.settlementsPaid,
                          r.settlementsDue,
                          r.unsettledAttendanceWages,
                        ])
                      )
                    }
                  >
                    <Download size={13} /> Export CSV
                  </button>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Type</th>
                        <th className="num">Gross Earned</th>
                        <th className="num">Open Advance</th>
                        <th className="num">Open Loan</th>
                        <th className="num">Paid</th>
                        <th className="num">Due</th>
                        <th className="num">Unsettled Att.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enterpriseReports.payrollReconciliation.map((r) => (
                        <tr key={r.employee.id}>
                          <td><strong>{r.employee.name}</strong></td>
                          <td>{r.employee.payType}</td>
                          <td className="num">{formatINR(r.grossWagesEarned)}</td>
                          <td className="num gold-text">{formatINR(r.openAdvance)}</td>
                          <td className="num gold-text">{formatINR(r.openLoan)}</td>
                          <td className="num pos">{formatINR(r.settlementsPaid)}</td>
                          <td className="num neg">{formatINR(r.settlementsDue)}</td>
                          <td className="num">{formatINR(r.unsettledAttendanceWages)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {reportSubTab === "balance_land" && (
              <>
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title">Farm Balance Sheet (Double-Entry Position)</h3>
                    <span className={`pill ${balanceSheet.isBalanced ? "pill-ok" : "pill-warn"}`}>
                      {balanceSheet.isBalanced
                        ? "Balanced (Assets = Liabilities + Equity)"
                        : `Variance: ${formatINR(balanceSheet.diff)}`}
                    </span>
                  </div>
                  <div className="grid-2">
                    <div>
                      <h4>Assets</h4>
                      <div className="snapshot-row"><span className="snapshot-label">Fixed Assets</span><span className="snapshot-val">{formatINR(balanceSheet.fixedAssets)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Cash & Bank (Derived)</span><span className="snapshot-val">{formatINR(balanceSheet.cashAndBank)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Receivables from Buyers</span><span className="snapshot-val">{formatINR(balanceSheet.receivables)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Advances to Workers</span><span className="snapshot-val">{formatINR(balanceSheet.advancesReceivable)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Employee Loans Receivable</span><span className="snapshot-val">{formatINR(balanceSheet.employeeLoansReceivable)}</span></div>
                      <div className="snapshot-row"><strong>Total Assets</strong><strong className="pos">{formatINR(balanceSheet.totalAssets)}</strong></div>
                    </div>
                    <div>
                      <h4>Liabilities & Equity</h4>
                      <div className="snapshot-row"><span className="snapshot-label">External Loans</span><span className="snapshot-val">{formatINR(balanceSheet.loans)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Other Liabilities</span><span className="snapshot-val">{formatINR(balanceSheet.otherLiabilities)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Wages Payable (Unsettled)</span><span className="snapshot-val">{formatINR(balanceSheet.wagesPayableUnsettled)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Wages Accrued (Open Att.)</span><span className="snapshot-val">{formatINR(balanceSheet.wagesAccruedUnattended)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Owner Capital</span><span className="snapshot-val">{formatINR(balanceSheet.ownerCapital)}</span></div>
                      <div className="snapshot-row"><span className="snapshot-label">Retained Earnings</span><span className="snapshot-val">{formatINR(balanceSheet.retainedEarnings)}</span></div>
                      <div className="snapshot-row"><strong>Total Liabilities + Equity</strong><strong>{formatINR(balanceSheet.liabilitiesPlusEquity)}</strong></div>
                    </div>
                  </div>
                </div>

                <div className="card">
                  <h3 className="card-title">Block Area Utilization & Gate Valve Coverage</h3>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Block</th>
                          <th className="num">Total Area</th>
                          <th className="num">Planted</th>
                          <th>Utilization</th>
                          <th>Gate Valves</th>
                          <th>Active Crops</th>
                        </tr>
                      </thead>
                      <tbody>
                        {enterpriseReports.blockUtilization.map((u) => (
                          <tr key={u.block.id}>
                            <td>
                              <strong>{u.block.name}</strong>
                              <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{u.block.waterSource}</div>
                            </td>
                            <td className="num">{formatIndianNumber(u.block.totalAreaAcres, 2)} ac</td>
                            <td className="num">{formatIndianNumber(u.plantedAcres, 2)} ac</td>
                            <td style={{ minWidth: 120 }}>
                              <div style={{ fontSize: "0.78rem", fontWeight: 700 }}>
                                {formatIndianNumber(u.utilizationPct, 0)}%
                              </div>
                              <div className="progress-track">
                                <div className="progress-fill" style={{ width: `${u.utilizationPct}%` }} />
                              </div>
                            </td>
                            <td>
                              {u.valves.length === 0
                                ? "—"
                                : u.valves.map((v) => (
                                    <span key={v.id} className="tag-chip tag-chip-gold">
                                      {v.valveNumber}
                                    </span>
                                  ))}
                            </td>
                            <td>
                              {u.crops.length === 0
                                ? "—"
                                : u.crops.map((c) => (
                                    <span key={c.id} className="tag-chip">
                                      {c.name}
                                    </span>
                                  ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {tab === "reports" && enterpriseReports && (
          <>
            {reportSubTab === "crop_detail" && <div className="card"><h3 className="card-title">Crop-wise Performance & Cost Detail</h3><p className="muted">Uses selected date and crop filters; totals include recorded revenue, direct expenses, attendance labour and allocated overhead.</p><div className="table-wrap"><table><thead><tr><th>Crop</th><th className="num">Area</th><th className="num">Sales</th><th className="num">Subsidy</th><th className="num">Direct Cost</th><th className="num">Labour</th><th className="num">Overhead</th><th className="num">Profit</th><th className="num">Activities</th></tr></thead><tbody>{enterpriseReports.cropEconomics.map(r=><tr key={r.crop.id}><td><strong>{r.crop.name}</strong></td><td className="num">{formatIndianNumber(r.crop.areaAcres,2)} ac</td><td className="num pos">{formatINR(r.revenue)}</td><td className="num pos">{formatINR(r.subsidyBenefit)}</td><td className="num">{formatINR(r.directExpenses)}</td><td className="num">{formatINR(r.directLabour)}</td><td className="num">{formatINR(r.allocatedOverhead)}</td><td className={`num ${r.profit>=0?"pos":"neg"}`}>{formatINR(r.profit)}</td><td className="num">{db.cropActivities.filter(a=>a.cropId===r.crop.id&&(!repFrom||a.date>=repFrom)&&(!repTo||a.date<=repTo)).length}</td></tr>)}</tbody></table></div><button type="button" className="btn-secondary" onClick={()=>exportCsvRows(`crop_detail_${todayIso()}.csv`,["Crop","Area","Sales","Subsidy Benefit","Direct Cost","Labour","Overhead","Profit"],enterpriseReports.cropEconomics.map(r=>[r.crop.name,r.crop.areaAcres,r.revenue,r.subsidyBenefit,r.directExpenses,r.directLabour,r.allocatedOverhead,r.profit]))}><Download size={15}/> Export Crop Report</button></div>}
            {reportSubTab === "block_detail" && <div className="card"><h3 className="card-title">Block-wise Farm Performance</h3><p className="muted">Where a crop spans multiple blocks, its crop-linked revenue, expense and labour are split equally across linked blocks. These are allocation estimates.</p><div className="table-wrap"><table><thead><tr><th>Block</th><th className="num">Area</th><th>Crops</th><th className="num">Revenue*</th><th className="num">Expense*</th><th className="num">Labour*</th><th className="num">Net*</th><th className="num">Activities</th></tr></thead><tbody>{db.blocks.map(b=>{const crops=db.crops.filter(c=>c.blockIds?.includes(b.id)||c.blockId===b.id);const share=(id:string)=>{const c=db.crops.find(x=>x.id===id);const ids=c?.blockIds?.length?c.blockIds:(c?.blockId?[c.blockId]:[]);return ids.includes(b.id)?1/Math.max(ids.length,1):0;};const sum=(rows:{date:string;cropId:string;amount?:number;lockedWage?:number}[],field:"amount"|"lockedWage")=>rows.filter(x=>(!repFrom||x.date>=repFrom)&&(!repTo||x.date<=repTo)&&(!repCropFilter||x.cropId===repCropFilter)).reduce((v,x)=>v+(x[field]||0)*share(x.cropId),0);const rev=sum(db.revenues,"amount"),exp=sum(db.expenses,"amount"),lab=sum(db.attendance,"lockedWage");const acts=db.cropActivities.filter(a=>a.blockId===b.id&&(!repFrom||a.date>=repFrom)&&(!repTo||a.date<=repTo)&&(!repCropFilter||a.cropId===repCropFilter));return <tr key={b.id}><td><strong>{b.name}</strong></td><td className="num">{formatIndianNumber(b.totalAreaAcres,2)} ac</td><td>{crops.map(c=>c.name).join(", ")||"—"}</td><td className="num pos">{formatINR(rev)}</td><td className="num">{formatINR(exp)}</td><td className="num">{formatINR(lab)}</td><td className={`num ${rev-exp-lab>=0?"pos":"neg"}`}>{formatINR(rev-exp-lab)}</td><td className="num">{acts.length}</td></tr>})}</tbody></table></div></div>}
            {reportSubTab === "valve_detail" && <div className="card"><h3 className="card-title">Gate Valve-wise Irrigation & Cost Report</h3><p className="muted">Crop transactions are split equally across linked valves. Costs explicitly recorded against a valve are assigned directly. Unlinked transactions are excluded from valve attribution.</p><div className="table-wrap"><table><thead><tr><th>Valve</th><th>Block</th><th>Linked Crops</th><th className="num">Area</th><th className="num">Revenue*</th><th className="num">Expense*</th><th className="num">Activity Cost</th><th className="num">Activities</th></tr></thead><tbody>{db.gateValves.map(v=>{const crops=db.crops.filter(c=>c.valveIds?.includes(v.id));const share=(id:string)=>{const c=db.crops.find(x=>x.id===id),ids=c?.valveIds||[];return ids.includes(v.id)?1/Math.max(ids.length,1):0;};const sum=(rows:{date:string;cropId:string;amount?:number}[])=>rows.filter(x=>(!repFrom||x.date>=repFrom)&&(!repTo||x.date<=repTo)&&(!repCropFilter||x.cropId===repCropFilter)).reduce((n,x)=>n+(x.amount||0)*share(x.cropId),0);const acts=db.cropActivities.filter(a=>(a.valveId===v.id||(!a.valveId&&share(a.cropId)>0))&&(!repFrom||a.date>=repFrom)&&(!repTo||a.date<=repTo)&&(!repCropFilter||a.cropId===repCropFilter));const actCost=acts.reduce((n,a)=>n+a.cost*(a.valveId===v.id?1:share(a.cropId)),0);return <tr key={v.id}><td><strong>{v.valveNumber}</strong><div className="muted">{v.size} · {v.status}</div></td><td>{v.blockNameSnapshot}</td><td>{crops.map(c=>c.name).join(", ")||"—"}</td><td className="num">{formatIndianNumber(v.areaServedAcres||0,2)} ac</td><td className="num pos">{formatINR(sum(db.revenues))}</td><td className="num">{formatINR(sum(db.expenses))}</td><td className="num">{formatINR(actCost)}</td><td className="num">{acts.length}</td></tr>})}</tbody></table></div></div>}
            {reportSubTab === "activity_detail" && <div className="card"><h3 className="card-title">Cultivation Activity Register</h3><div className="table-wrap"><table><thead><tr><th>Date</th><th>Crop / Cycle</th><th>Block</th><th>Gate Valve</th><th>Activity</th><th>Description</th><th className="num">Cost</th></tr></thead><tbody>{db.cropActivities.filter(a=>(!repFrom||a.date>=repFrom)&&(!repTo||a.date<=repTo)&&(!repCropFilter||a.cropId===repCropFilter)).sort((a,b)=>b.date.localeCompare(a.date)).map(a=><tr key={a.id}><td>{a.date}</td><td>{a.cropNameSnapshot}<div className="muted">{a.cycleNameSnapshot}</div></td><td>{a.blockNameSnapshot||"—"}</td><td>{a.valveNumberSnapshot||"—"}</td><td>{a.activityType}</td><td>{a.description}</td><td className="num">{formatINR(a.cost)}</td></tr>)}</tbody></table></div></div>}
          </>
        )}

        {/* HOME */}
        {tab === "home" && (
          <div className="card">
            <h3 className="card-title">Home Expenses (Isolated from Farm Accounts)</h3>
            <form className="form-grid" onSubmit={addHomeExpense} style={{ marginBottom: 14 }}>
              <div className="field">
                <label>Date</label>
                <input type="date" value={homeDate} onChange={(e) => setHomeDate(e.target.value)} required />
              </div>
              <div className="field">
                <label>Category</label>
                <select value={homeCatId} onChange={(e) => setHomeCatId(e.target.value)}>
                  {db.homeCats.filter((c) => c.active).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Amount (₹)</label>
                <input type="number" step="0.01" min="0" value={homeAmount} onChange={(e) => setHomeAmount(e.target.value)} required />
              </div>
              <div className="field">
                <label>Mode</label>
                <select value={homeMode} onChange={(e) => setHomeMode(e.target.value as PaymentMode)}>
                  <option>UPI</option>
                  <option>Cash</option>
                  <option>Bank Transfer</option>
                  <option>Cheque</option>
                </select>
              </div>
              <div className="field">
                <label>Notes</label>
                <input value={homeNotes} onChange={(e) => setHomeNotes(e.target.value)} />
              </div>
              <button type="submit" className="btn-primary">Add Home Expense</button>
            </form>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Category</th>
                    <th>Notes</th>
                    <th className="num">Amount</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {db.homeExpenses.map((h) => (
                    <tr key={h.id}>
                      <td>{h.date}</td>
                      <td>{h.categoryNameSnapshot}</td>
                      <td>{h.notes}</td>
                      <td className="num">{formatINR(h.amount)}</td>
                      <td>
                        <button className="btn-sm btn-danger" onClick={() => deleteHomeExpense(h.id)}>
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "backup" && <>
          <section className="card"><h2 className="card-title">Backup & Restore</h2><p className="muted">Create a downloadable backup of your encrypted local farm database, restore a previous file, or recover an in-app snapshot. Keep a copy outside this device.</p>
          <div className="form-grid" style={{marginBottom:12}}><div className="field"><label>Backup password (optional, minimum 8 characters for encryption)</label><input type="password" value={backupPassword} onChange={e=>setBackupPassword(e.target.value)} placeholder="Leave blank for plain JSON"/></div><div className="field"><label>Business name</label><div style={{display:"flex",gap:8}}><input value={businessNameInput} onChange={e=>setBusinessNameInput(e.target.value)}/><button type="button" className="btn-primary" onClick={()=>{setDb({...db,settings:{...db.settings,businessName:businessNameInput.trim()||"NSN Farms"}});setNotice("Business name updated.");}}>Save</button></div></div></div>
          <div className="actions-cell"><button className="btn-primary" onClick={handleExportBackup}><Download size={15}/> Export Backup JSON</button><label className="btn-secondary" style={{margin:0}}><Upload size={15}/> Restore Backup JSON<input type="file" accept=".json,application/json" hidden onChange={handleRestoreBackupFile}/></label><button className="btn-danger" onClick={handleWipeVault}><Trash2 size={15}/> Wipe Local Vault</button></div>
          <div style={{borderTop:"1px solid var(--border)",marginTop:16,paddingTop:12}}><h3>Saved Manual Snapshots</h3>{manualBackups.length===0?<p className="muted">No manual snapshots yet. Export a backup to create one.</p>:<div className="table-wrap"><table><thead><tr><th>Snapshot</th><th>Created</th><th>Action</th></tr></thead><tbody>{manualBackups.map(snapshot=><tr key={snapshot.id}><td>{snapshot.label}</td><td>{new Date(snapshot.createdAt).toLocaleString()}</td><td><button type="button" className="btn-sm btn-secondary" onClick={()=>restoreManualBackup(snapshot)}><Upload size={13}/> Restore</button></td></tr>)}</tbody></table></div>}</div></section>
        </>}

        {/* MASTERS */}
        {tab === "masters" && (
          <>
            {dataQualityReport && (
              <section className="card" aria-labelledby="data-quality-title">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <h3 className="card-title" id="data-quality-title">Data Integrity Check</h3>
                    <p className="muted">Read-only review of IDs, relationships, dates, payroll values and inventory records. No records are changed.</p>
                    <p className="muted">Last checked: {new Date(dataQualityReport.checkedAt).toLocaleString()}</p>
                  </div>
                  <button type="button" className="btn-secondary" onClick={() => exportCsvRows(`nsn-data-integrity-${todayIso()}.csv`, ["Severity", "Code", "Entity", "Record ID", "Issue", "Suggested action"], dataQualityReport.issues.map(i => [i.severity, i.code, i.entity, i.recordId || "", i.message, i.suggestedAction]))}>
                    <Download size={15} /> Export findings
                  </button>
                </div>
                <div className="kpi-grid" style={{ marginTop: 12 }}>
                  <div className="kpi-card"><div className="kpi-label">Errors</div><div className="kpi-value neg">{dataQualityReport.counts.errors}</div></div>
                  <div className="kpi-card"><div className="kpi-label">Warnings</div><div className="kpi-value">{dataQualityReport.counts.warnings}</div></div>
                  <div className="kpi-card"><div className="kpi-label">Information</div><div className="kpi-value">{dataQualityReport.counts.info}</div></div>
                </div>
                {dataQualityReport.issues.length === 0 ? (
                  <p className="pos" style={{ marginTop: 14 }}><CheckCircle2 size={16} style={{ verticalAlign: "middle" }} /> No integrity issues were detected in the records checked.</p>
                ) : (
                  <div className="table-wrap" style={{ marginTop: 14 }}>
                    <table><thead><tr><th>Severity</th><th>Area</th><th>Record</th><th>Finding</th><th>Suggested action</th></tr></thead>
                      <tbody>{dataQualityReport.issues.map((issue, index) => (
                        <tr key={`${issue.code}-${issue.recordId || "none"}-${index}`}>
                          <td><strong className={issue.severity === "error" ? "neg" : "muted"}>{issue.severity.toUpperCase()}</strong></td>
                          <td>{issue.entity}</td><td>{issue.recordId || "—"}</td><td>{issue.message}</td><td>{issue.suggestedAction}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
            <div className="grid-2">
              <form className="card" onSubmit={saveBlock}>
                <h3 className="card-title">{editingBlkId ? "Edit Farm Block" : "Add Farm Block (Location & Area)"}</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>Block Name</label>
                    <input value={blkName} onChange={(e) => setBlkName(e.target.value)} placeholder="e.g. North Block" required />
                  </div>
                  <div className="field">
                    <label>Location</label>
                    <input value={blkLocation} onChange={(e) => setBlkLocation(e.target.value)} placeholder="e.g. Nanjappagoundenpudur" />
                  </div>
                  <div className="field">
                    <label>Total Area (Acres)</label>
                    <input type="number" step="0.01" min="0" value={blkArea} onChange={(e) => setBlkArea(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label>Soil Type</label>
                    <input value={blkSoil} onChange={(e) => setBlkSoil(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Water Source</label>
                    <input value={blkWater} onChange={(e) => setBlkWater(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Irrigation Details</label>
                    <input value={blkIrrigation} onChange={(e) => setBlkIrrigation(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Status</label>
                    <select value={blkStatus} onChange={(e) => setBlkStatus(e.target.value as OperationalStatus)}>
                      <option value="active">Active</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>
                <div className="actions-cell" style={{ marginTop: 12 }}>
                  <button type="submit" className="btn-primary">
                    {editingBlkId ? "Update Block" : "Add Block"}
                  </button>
                  {editingBlkId && (
                    <button type="button" className="btn-secondary" onClick={() => { setEditingBlkId(null); setBlkName(""); }}>
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <form className="card" onSubmit={saveGateValve}>
                <h3 className="card-title">{editingGvId ? "Edit Gate Valve" : "Add Gate Valve Master"}</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>Valve Number / ID</label>
                    <input value={gvNumber} onChange={(e) => setGvNumber(e.target.value)} placeholder="e.g. GV-01" required />
                  </div>
                  <div className="field">
                    <label>Associated Block</label>
                    <select value={gvBlockId} onChange={(e) => setGvBlockId(e.target.value)} required>
                      {db.blocks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({formatIndianNumber(b.totalAreaAcres, 2)} ac)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Area Served (Acres)</label>
                    <input type="number" step="0.01" min="0" value={gvAreaServed} onChange={(e) => setGvAreaServed(e.target.value)} placeholder="e.g. 2.0" />
                  </div>
                  <div className="field">
                    <label>Valve Size</label>
                    <input value={gvSize} onChange={(e) => setGvSize(e.target.value)} placeholder="e.g. 3 inch" />
                  </div>
                  <div className="field">
                    <label>Valve Type</label>
                    <input value={gvType} onChange={(e) => setGvType(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Irrigation Zone</label>
                    <input value={gvZone} onChange={(e) => setGvZone(e.target.value)} placeholder="e.g. Zone 1" />
                  </div>
                  <div className="field">
                    <label>Water Source</label>
                    <input value={gvWater} onChange={(e) => setGvWater(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Status</label>
                    <select value={gvStatus} onChange={(e) => setGvStatus(e.target.value as OperationalStatus)}>
                      <option value="active">Active</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Notes</label>
                    <input value={gvNotes} onChange={(e) => setGvNotes(e.target.value)} />
                  </div>
                </div>
                <div className="actions-cell" style={{ marginTop: 12 }}>
                  <button type="submit" className="btn-primary">
                    {editingGvId ? "Update Gate Valve" : "Add Gate Valve"}
                  </button>
                  {editingGvId && (
                    <button type="button" className="btn-secondary" onClick={() => { setEditingGvId(null); setGvNumber(""); }}>
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3 className="card-title">Farm Blocks Master ({db.blocks.length})</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Block</th>
                        <th className="num">Area</th>
                        <th>Valves & Crops</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {db.blocks.map((b) => {
                        const info = getBlockCropsAndValves(db, b.id);
                        return (
                          <tr key={b.id}>
                            <td>
                              <strong>{b.name}</strong>
                              <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{b.location} · {b.soilType}</div>
                            </td>
                            <td className="num">{formatIndianNumber(b.totalAreaAcres, 2)} ac</td>
                            <td style={{ fontSize: "0.78rem" }}>
                              {info.valves.length} valves · {info.crops.length} crops
                            </td>
                            <td className="actions-cell">
                              <button type="button" className="btn-sm btn-secondary" onClick={() => startEditBlock(b)}>
                                <Pencil size={13} />
                              </button>
                              <button type="button" className="btn-sm btn-danger" onClick={() => handleDeleteBlock(b.id)}>
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card">
                <h3 className="card-title">Gate Valves Master ({db.gateValves.length})</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Valve</th>
                        <th>Block & Zone</th>
                        <th className="num">Area Served</th>
                        <th>Crops</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {db.gateValves.map((v) => {
                        const info = getValveCropsAndBlock(db, v.id);
                        return (
                          <tr key={v.id}>
                            <td>
                              <strong>{v.valveNumber}</strong>
                              <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{v.size} · {v.valveType}</div>
                            </td>
                            <td>
                              {v.blockNameSnapshot}
                              <div style={{ fontSize: "0.74rem", color: "#64748b" }}>{v.irrigationZone}</div>
                            </td>
                            <td className="num">
                              {v.areaServedAcres ? `${formatIndianNumber(v.areaServedAcres, 2)} ac` : "—"}
                            </td>
                            <td style={{ fontSize: "0.78rem" }}>{info.crops.length}</td>
                            <td className="actions-cell">
                              <button type="button" className="btn-sm btn-secondary" onClick={() => startEditGateValve(v)}>
                                <Pencil size={13} />
                              </button>
                              <button type="button" className="btn-sm btn-danger" onClick={() => handleDeleteGateValve(v.id)}>
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <form className="card" onSubmit={saveEmployee}>
              <h3 className="card-title">{editingEmpId ? "Edit Employee Master" : "Add Employee Master"}</h3>
              <div className="form-grid">
                <div className="field">
                  <label>Name</label>
                  <input value={empName} onChange={(e) => setEmpName(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Phone</label>
                  <input value={empPhone} onChange={(e) => setEmpPhone(e.target.value)} />
                </div>
                <div className="field">
                  <label>Role</label>
                  <input value={empRole} onChange={(e) => setEmpRole(e.target.value)} />
                </div>
                <div className="field">
                  <label>Pay Type</label>
                  <select value={empPayType} onChange={(e) => setEmpPayType(e.target.value as PayType)}>
                    <option value="daily">Daily Wage</option>
                    <option value="monthly">Monthly Salary</option>
                  </select>
                </div>
                <div className="field">
                  <label>Daily Wage (₹)</label>
                  <input type="number" min="0" step="0.01" value={empDailyWage} onChange={(e) => setEmpDailyWage(e.target.value)} />
                </div>
                <div className="field">
                  <label>Monthly Salary (₹)</label>
                  <input type="number" min="0" step="0.01" value={empMonthlySal} onChange={(e) => setEmpMonthlySal(e.target.value)} />
                </div>
                <div className="field">
                  <label>Joining Date</label>
                  <input type="date" value={empJoinDate} onChange={(e) => setEmpJoinDate(e.target.value)} />
                </div>
              </div>
              <div className="actions-cell" style={{ marginTop: 12 }}>
                <button type="submit" className="btn-primary">
                  {editingEmpId ? "Update Employee" : "Save Employee"}
                </button>
                {editingEmpId && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setEditingEmpId(null);
                      setEmpName("");
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            <div className="card">
              <h3 className="card-title">Employees (Edit, Delimit, Reactivate, or Delete)</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Pay Type</th>
                      <th className="num">Rate</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.employees.map((emp) => (
                      <tr key={emp.id}>
                        <td>{emp.name}</td>
                        <td>{emp.payType}</td>
                        <td className="num">
                          {emp.payType === "daily"
                            ? `${formatINR(emp.dailyWage)}/day`
                            : `${formatINR(emp.monthlySalary)}/mo`}
                        </td>
                        <td>
                          {emp.active ? "Active" : `Inactive (Last day: ${emp.lastWorkingDay ?? "—"})`}
                        </td>
                        <td className="actions-cell">
                          <button className="btn-sm btn-secondary" onClick={() => startEditEmployee(emp)}>
                            <Pencil size={13} /> Edit
                          </button>
                          {emp.active ? (
                            <button className="btn-sm btn-secondary" onClick={() => delimitEmployee(emp.id)}>
                              Delimit
                            </button>
                          ) : (
                            <button className="btn-sm btn-secondary" onClick={() => reactivateEmployee(emp.id)}>
                              Reactivate
                            </button>
                          )}
                          <button className="btn-sm btn-danger" onClick={() => handleDeleteEmployee(emp.id)}>
                            <Trash2 size={13} /> Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3 className="card-title">Expense Categories Master</h3>
                <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                  <input
                    placeholder="Category name"
                    value={newExpCatName}
                    onChange={(e) => setNewExpCatName(e.target.value)}
                  />
                  <button
                    className="btn-primary"
                    onClick={() =>
                      saveSimpleMaster("exp", newExpCatName, editingExpCatId, () => {
                        setNewExpCatName("");
                        setEditingExpCatId(null);
                      })
                    }
                  >
                    {editingExpCatId ? "Update" : "Add"}
                  </button>
                </div>
                <table>
                  <tbody>
                    {db.expCats.map((c) => (
                      <tr key={c.id}>
                        <td>{c.name}</td>
                        <td>{c.active ? "Active" : "Inactive"}</td>
                        <td className="actions-cell">
                          <button
                            className="btn-sm btn-secondary"
                            onClick={() => {
                              setEditingExpCatId(c.id);
                              setNewExpCatName(c.name);
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button className="btn-sm btn-secondary" onClick={() => toggleMasterActive("exp", c.id)}>
                            {c.active ? "Disable" : "Enable"}
                          </button>
                          <button className="btn-sm btn-danger" onClick={() => deleteSimpleMaster("exp", c.id)}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="card">
                <h3 className="card-title">Buyers Master</h3>
                <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                  <input
                    placeholder="Buyer name"
                    value={newBuyerName}
                    onChange={(e) => setNewBuyerName(e.target.value)}
                  />
                  <button
                    className="btn-primary"
                    onClick={() =>
                      saveSimpleMaster("buyer", newBuyerName, editingBuyerId, () => {
                        setNewBuyerName("");
                        setEditingBuyerId(null);
                      })
                    }
                  >
                    {editingBuyerId ? "Update" : "Add"}
                  </button>
                </div>
                <table>
                  <tbody>
                    {db.buyers.map((b) => (
                      <tr key={b.id}>
                        <td>{b.name}</td>
                        <td>{b.active ? "Active" : "Inactive"}</td>
                        <td className="actions-cell">
                          <button
                            className="btn-sm btn-secondary"
                            onClick={() => {
                              setEditingBuyerId(b.id);
                              setNewBuyerName(b.name);
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button className="btn-sm btn-secondary" onClick={() => toggleMasterActive("buyer", b.id)}>
                            {b.active ? "Disable" : "Enable"}
                          </button>
                          <button className="btn-sm btn-danger" onClick={() => deleteSimpleMaster("buyer", b.id)}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3 className="card-title">Home Expense Categories</h3>
                <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                  <input
                    placeholder="Home category name"
                    value={newHomeCatName}
                    onChange={(e) => setNewHomeCatName(e.target.value)}
                  />
                  <button
                    className="btn-primary"
                    onClick={() =>
                      saveSimpleMaster("home", newHomeCatName, editingHomeCatId, () => {
                        setNewHomeCatName("");
                        setEditingHomeCatId(null);
                      })
                    }
                  >
                    {editingHomeCatId ? "Update" : "Add"}
                  </button>
                </div>
                <table>
                  <tbody>
                    {db.homeCats.map((h) => (
                      <tr key={h.id}>
                        <td>{h.name}</td>
                        <td>{h.active ? "Active" : "Inactive"}</td>
                        <td className="actions-cell">
                          <button
                            className="btn-sm btn-secondary"
                            onClick={() => {
                              setEditingHomeCatId(h.id);
                              setNewHomeCatName(h.name);
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button className="btn-sm btn-secondary" onClick={() => toggleMasterActive("home", h.id)}>
                            {h.active ? "Disable" : "Enable"}
                          </button>
                          <button className="btn-sm btn-danger" onClick={() => deleteSimpleMaster("home", h.id)}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="card">
                <h3 className="card-title">Opening Balances</h3>
                <div className="form-grid">
                  <div className="field">
                    <label>Fixed Assets (₹)</label>
                    <input
                      type="number"
                      value={db.bsOpening.fixedAssets}
                      onChange={(e) =>
                        setDb({
                          ...db,
                          bsOpening: { ...db.bsOpening, fixedAssets: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Loans (₹)</label>
                    <input
                      type="number"
                      value={db.bsOpening.loans}
                      onChange={(e) =>
                        setDb({
                          ...db,
                          bsOpening: { ...db.bsOpening, loans: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Other Liabilities (₹)</label>
                    <input
                      type="number"
                      value={db.bsOpening.otherLiabilities}
                      onChange={(e) =>
                        setDb({
                          ...db,
                          bsOpening: { ...db.bsOpening, otherLiabilities: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Owner Capital (₹)</label>
                    <input
                      type="number"
                      value={db.bsOpening.ownerCapital}
                      onChange={(e) =>
                        setDb({
                          ...db,
                          bsOpening: { ...db.bsOpening, ownerCapital: Number(e.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Data Migration (Auto-Map CSV / JSON) & Test Data</h3>
                <button type="button" className="btn-gold" onClick={handleLoadSampleTestData}>
                  Load Sample Test Data (All Modules)
                </button>
              </div>
              <p style={{ fontSize: "0.84rem", color: "#64748b", marginTop: 0 }}>
                Upload CSV or JSON exports from another farm/expense app (Expenses, Revenues, Crops, Employees, Attendance, Advances, Loans, or Home Expenses). Columns are auto-mapped and can be adjusted before importing.
              </p>

              <div className="form-grid" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Target Data Type</label>
                  <select
                    value={migDatasetType}
                    onChange={(e) => setMigDatasetType(e.target.value as MigrationDatasetType)}
                  >
                    <option value="auto">Auto-Detect from Columns</option>
                    <option value="expenses">Farm Expenses</option>
                    <option value="revenues">Harvest Revenues</option>
                    <option value="crops">Crops Master</option>
                    <option value="employees">Employees Master</option>
                    <option value="attendance">Attendance Entries</option>
                    <option value="advances">Employee Advances</option>
                    <option value="loans">Employee Loans</option>
                    <option value="home_expenses">Home Expenses</option>
                  </select>
                </div>
                <div className="field">
                  <label>Select CSV or JSON File</label>
                  <label className="btn-secondary" style={{ margin: 0 }}>
                    <Upload size={15} /> Choose File to Auto-Map
                    <input type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={handleMigrationFileSelect} />
                  </label>
                </div>
              </div>

              {migRows.length > 0 && (
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                  <p style={{ fontSize: "0.86rem", fontWeight: 700 }}>
                    File: {migFileName} ({migRows.length} rows) → Target:{" "}
                    {(migDatasetType === "auto" ? migDetectedType : migDatasetType).toUpperCase()}
                  </p>
                  <div className="form-grid" style={{ marginBottom: 12 }}>
                    {[
                      "date",
                      "crop",
                      "category",
                      "buyer",
                      "employee",
                      "amount",
                      "quantity",
                      "unit",
                      "rate",
                      "received",
                      "installment",
                      "code",
                      "mode",
                      "notes",
                    ].map((canonical) => (
                      <div className="field" key={canonical}>
                        <label>Map "{canonical}"</label>
                        <select
                          value={migMapping[canonical] ?? ""}
                          onChange={(e) =>
                            setMigMapping({ ...migMapping, [canonical]: e.target.value })
                          }
                        >
                          <option value="">-- Skip / Default --</option>
                          {migHeaders.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div className="actions-cell">
                    <button type="button" className="btn-primary" onClick={handleCommitMigration}>
                      Import {migRows.length} Mapped Rows
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setMigRows([]);
                        setMigHeaders([]);
                        setMigFileName("");
                      }}
                    >
                      Clear Preview
                    </button>
                  </div>
                </div>
              )}
            </div>


            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">AI Assistant Settings (Optional BYOK Gemini Key)</h3>
                  <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "4px 0 0" }}>
                    Stored encrypted inside your local AES-256 vault. Enables Voice AI Entry, Bill Scanner, Ask My Farm Copilot, and Crop Scouting.
                  </p>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label>Gemini API Key (from Google AI Studio)</label>
                  <input
                    type="password"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder="AIza..."
                  />
                </div>
                <div className="field">
                  <label>Gemini Model</label>
                  <select value={geminiModelInput} onChange={(e) => setGeminiModelInput(e.target.value)}>
                    <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fastest / Free Tier)</option>
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen (General Purpose / Free Tier)</option>
                    <option value="gemini-3.8-flash">gemini-3.8-flash (Balanced)</option>
                  </select>
                </div>
                <div className="field">
                  <label>&nbsp;</label>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      setDb({
                        ...db,
                        settings: {
                          ...db.settings,
                          geminiApiKey: geminiKeyInput.trim(),
                          geminiModel: geminiModelInput,
                        },
                      });
                      setNotice("AI Assistant settings saved inside your encrypted local vault.");
                    }}
                  >
                    Save AI Settings
                  </button>
                </div>
              </div>
            </div>

            <div className="vault-status-footer">
              <div>
                <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "#163829" }}>
                  Vault Security & Backup Status
                </div>
                <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 2 }}>
                  {db.settings.lastBackupAt
                    ? `Last external backup: ${db.settings.lastBackupAt.slice(0, 10)}`
                    : "No external backup downloaded yet. Weekly backups are recommended."}
                </div>
              </div>
              <div className="badge-row">
                {needsBackupReminder ? (
                  <span className="pill pill-warn">
                    <AlertTriangle size={14} /> Weekly backup due
                  </span>
                ) : (
                  <span className="pill pill-ok">
                    <CheckCircle2 size={14} /> Backup up to date
                  </span>
                )}
                <span className="pill pill-ok">
                  <CheckCircle2 size={14} /> Local AES-256 Vault
                </span>
              </div>
            </div>
          </>
        )}
      </main>

      <button
        type="button"
        className="fab-btn"
        aria-label="Quick Field Entry"
        title="Quick Field Entry (+)"
        onClick={() => setShowQuickModal(true)}
      >
        <Plus size={26} />
      </button>

      {showQuickModal && (
        <QuickEntryModal
          db={db}
          onUpdateDb={(next, msg) => {
            setDb(next);
            setNotice(msg);
          }}
          onClose={() => setShowQuickModal(false)}
        />
      )}

      <nav className="bottom-nav">
        {navItems.map((item) => (
          <button
            key={item.key}
            className={tab === item.key ? "active" : ""}
            onClick={() => setTab(item.key)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
