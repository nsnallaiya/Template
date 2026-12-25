import React, { useMemo, useState } from "react";
import { AlertTriangle, Bot, CheckSquare, Package, Sparkles, Target, Wrench } from "lucide-react";
import { CropBudget, EquipmentItem, ErpDatabase, InventoryItem, PaymentMode } from "./types";
import {
  computeCropBudgetsVsActual,
  computeUnifiedTasks,
  formatIndianNumber,
  formatINR,
  todayIso,
  uid,
} from "./engine";
import { askFarmCopilot, DEFAULT_GEMINI_MODEL } from "./aiClient";

interface OpsHubProps {
  db: ErpDatabase;
  onUpdateDb: (next: ErpDatabase, message: string) => void;
  onNavigateTab: (tab: "crops" | "payroll" | "reports" | "ops") => void;
}

export function OpsHub({ db, onUpdateDb, onNavigateTab }: OpsHubProps) {
  const [subTab, setSubTab] = useState<"tasks" | "copilot" | "inventory" | "budgets" | "equipment">("tasks");
  const tasks = useMemo(() => computeUnifiedTasks(db), [db]);

  const [copilotQ, setCopilotQ] = useState("");
  const [copilotAns, setCopilotAns] = useState("");
  const [copilotLoading, setCopilotLoading] = useState(false);

  const [invName, setInvName] = useState("");
  const [invCat, setInvCat] = useState<InventoryItem["category"]>("Fertilizer");
  const [invUnit, setInvUnit] = useState("kg");
  const [invStock, setInvStock] = useState("");
  const [invReorder, setInvReorder] = useState("50");
  const [invCost, setInvCost] = useState("");

  const [movItemId, setMovItemId] = useState(db.inventory[0]?.id ?? "");
  const [movType, setMovType] = useState<"purchase" | "usage">("purchase");
  const [movQty, setMovQty] = useState("");
  const [movCropId, setMovCropId] = useState(db.crops[0]?.id ?? "");
  const [movAutoExpense, setMovAutoExpense] = useState(true);

  const budgetRows = useMemo(() => computeCropBudgetsVsActual(db), [db]);
  const [budCropId, setBudCropId] = useState(db.crops.find((c) => !c.isProtected)?.id ?? "");
  const [budInputs, setBudInputs] = useState("");
  const [budLabour, setBudLabour] = useState("");
  const [budMach, setBudMach] = useState("");

  const [eqName, setEqName] = useState("");
  const [eqCat, setEqCat] = useState("Tractor");
  const [eqHours, setEqHours] = useState("");
  const [eqInterval, setEqInterval] = useState("250");
  const [eqNextDate, setEqNextDate] = useState(todayIso());

  const [logEqId, setLogEqId] = useState(db.equipment[0]?.id ?? "");
  const [logWork, setLogWork] = useState("");
  const [logCost, setLogCost] = useState("");
  const [logHours, setLogHours] = useState("");
  const [logPayMode, setLogPayMode] = useState<PaymentMode>("UPI");
  const [logPostExp, setLogPostExp] = useState(true);

  async function handleAskCopilot(questionOverride?: string): Promise<void> {
    const q = (questionOverride ?? copilotQ).trim();
    if (!q) return;
    setCopilotQ(q);
    setCopilotLoading(true);
    setCopilotAns("");
    try {
      const answer = await askFarmCopilot(
        db.settings.geminiApiKey ?? "",
        db.settings.geminiModel ?? DEFAULT_GEMINI_MODEL,
        q,
        db
      );
      setCopilotAns(answer);
    } catch (err) {
      setCopilotAns(err instanceof Error ? err.message : "Could not reach Gemini API.");
    } finally {
      setCopilotLoading(false);
    }
  }

  function handleAddInventory(e: React.FormEvent): void {
    e.preventDefault();
    if (!invName.trim()) return;
    const item: InventoryItem = {
      id: uid("inv"),
      name: invName.trim(),
      category: invCat,
      unit: invUnit.trim() || "kg",
      currentStock: Number(invStock) || 0,
      reorderLevel: Number(invReorder) || 0,
      unitCost: Number(invCost) || 0,
      notes: "",
    };
    onUpdateDb({ ...db, inventory: [...db.inventory, item] }, `Added ${item.name} to inventory.`);
    setInvName("");
    setInvStock("");
    setInvCost("");
    if (!movItemId) setMovItemId(item.id);
  }

  function handleStockMovement(e: React.FormEvent): void {
    e.preventDefault();
    const qty = Number(movQty) || 0;
    const item = db.inventory.find((i) => i.id === movItemId) ?? db.inventory[0];
    if (!item || qty <= 0) return;

    const delta = movType === "purchase" ? qty : -qty;
    const nextInventory = db.inventory.map((i) =>
      i.id === item.id ? { ...i, currentStock: Math.max(0, i.currentStock + delta) } : i
    );
    const crop = db.crops.find((c) => c.id === movCropId) ?? db.crops[0];
    const nextMovements = [
      {
        id: uid("imov"),
        itemId: item.id,
        itemNameSnapshot: item.name,
        date: todayIso(),
        type: movType,
        quantity: qty,
        unitCost: item.unitCost,
        cropId: crop?.id,
        cropNameSnapshot: crop?.name,
        notes: movType === "purchase" ? "Stock purchase" : `Applied to ${crop?.name ?? "Farm"}`,
      },
      ...db.inventoryMovements,
    ];

    let nextExpenses = db.expenses;
    if (movType === "purchase" && movAutoExpense && item.unitCost > 0) {
      const cat = db.expCats.find((c) => c.name.toLowerCase().includes(item.category.toLowerCase())) ?? db.expCats[0];
      nextExpenses = [
        {
          id: uid("exp"),
          date: todayIso(),
          cropId: crop?.id ?? "crop_overhead_general",
          cropNameSnapshot: crop?.name ?? "General Farm Overhead",
          categoryId: cat.id,
          categoryNameSnapshot: cat.name,
          amount: qty * item.unitCost,
          paymentMode: db.settings.lastPaymentMode ?? "UPI",
          notes: `Inventory purchase: ${qty} ${item.unit} ${item.name}`,
        },
        ...db.expenses,
      ];
    }

    onUpdateDb(
      { ...db, inventory: nextInventory, inventoryMovements: nextMovements, expenses: nextExpenses },
      `Logged ${movType} of ${qty} ${item.unit} ${item.name}.`
    );
    setMovQty("");
  }

  function handleSaveBudget(e: React.FormEvent): void {
    e.preventDefault();
    const crop = db.crops.find((c) => c.id === budCropId);
    if (!crop) return;
    const existing = db.cropBudgets.find((b) => b.cropId === crop.id);
    const entry: CropBudget = {
      id: existing?.id ?? uid("bud"),
      cropId: crop.id,
      cropNameSnapshot: crop.name,
      inputsBudget: Number(budInputs) || 0,
      labourBudget: Number(budLabour) || 0,
      machineryBudget: Number(budMach) || 0,
      notes: "",
    };
    const nextBudgets = existing
      ? db.cropBudgets.map((b) => (b.id === existing.id ? entry : b))
      : [...db.cropBudgets, entry];
    onUpdateDb({ ...db, cropBudgets: nextBudgets }, `Saved season budget for ${crop.name}.`);
    setBudInputs("");
    setBudLabour("");
    setBudMach("");
  }

  function handleAddEquipment(e: React.FormEvent): void {
    e.preventDefault();
    if (!eqName.trim()) return;
    const item: EquipmentItem = {
      id: uid("eq"),
      name: eqName.trim(),
      category: eqCat.trim() || "Machinery",
      hoursOrKm: Number(eqHours) || 0,
      serviceIntervalHours: Number(eqInterval) || 250,
      lastServiceDate: todayIso(),
      nextServiceDate: eqNextDate,
      status: "active",
      notes: "",
    };
    onUpdateDb({ ...db, equipment: [...db.equipment, item] }, `Added ${item.name} to equipment register.`);
    setEqName("");
    setEqHours("");
    if (!logEqId) setLogEqId(item.id);
  }

  function handleLogMaintenance(e: React.FormEvent): void {
    e.preventDefault();
    const eq = db.equipment.find((x) => x.id === logEqId) ?? db.equipment[0];
    if (!eq || !logWork.trim()) return;
    const cost = Number(logCost) || 0;
    const hrs = Number(logHours) || eq.hoursOrKm;
    let nextExpenses = db.expenses;
    let linkedExpenseId: string | undefined;

    if (logPostExp && cost > 0) {
      linkedExpenseId = uid("exp");
      const fuelCat = db.expCats.find((c) => c.id === "cat_fuel") ?? db.expCats[0];
      nextExpenses = [
        {
          id: linkedExpenseId,
          date: todayIso(),
          cropId: "crop_overhead_general",
          cropNameSnapshot: "General Farm Overhead",
          categoryId: fuelCat.id,
          categoryNameSnapshot: fuelCat.name,
          amount: cost,
          paymentMode: logPayMode,
          notes: `Service (${eq.name}): ${logWork.trim()}`,
        },
        ...db.expenses,
      ];
    }

    const nextEq = db.equipment.map((x) =>
      x.id === eq.id ? { ...x, hoursOrKm: hrs, lastServiceDate: todayIso() } : x
    );
    const nextLogs = [
      {
        id: uid("mlog"),
        equipmentId: eq.id,
        equipmentNameSnapshot: eq.name,
        date: todayIso(),
        workDone: logWork.trim(),
        cost,
        hoursAtService: hrs,
        paymentMode: logPayMode,
        linkedExpenseId,
        notes: "",
      },
      ...db.maintenanceLogs,
    ];
    onUpdateDb(
      { ...db, equipment: nextEq, maintenanceLogs: nextLogs, expenses: nextExpenses },
      `Logged maintenance for ${eq.name}${linkedExpenseId ? " & posted expense" : ""}.`
    );
    setLogWork("");
    setLogCost("");
  }

  return (
    <>
      <div className="subtabs">
        <button type="button" className={`subtab-btn ${subTab === "tasks" ? "active" : ""}`} onClick={() => setSubTab("tasks")}>
          <CheckSquare size={14} /> Today & Week ({tasks.length})
        </button>
        <button type="button" className={`subtab-btn ${subTab === "copilot" ? "active" : ""}`} onClick={() => setSubTab("copilot")}>
          <Bot size={14} /> Ask My Farm AI
        </button>
        <button type="button" className={`subtab-btn ${subTab === "inventory" ? "active" : ""}`} onClick={() => setSubTab("inventory")}>
          <Package size={14} /> Inventory ({db.inventory.length})
        </button>
        <button type="button" className={`subtab-btn ${subTab === "budgets" ? "active" : ""}`} onClick={() => setSubTab("budgets")}>
          <Target size={14} /> Crop Budgets
        </button>
        <button type="button" className={`subtab-btn ${subTab === "equipment" ? "active" : ""}`} onClick={() => setSubTab("equipment")}>
          <Wrench size={14} /> Machinery ({db.equipment.length})
        </button>
      </div>

      {subTab === "tasks" && (
        <div className="card">
          <h3 className="card-title">Unified Today & This Week Farm Task Board</h3>
          <p style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 4 }}>
            Combines upcoming fertigation, planned harvests, due payroll, pending buyer receivables, low-stock alerts, and machinery service.
          </p>
          {tasks.length === 0 ? (
            <p style={{ color: "#16794c", fontWeight: 600 }}>All caught up! No urgent tasks or alerts right now.</p>
          ) : (
            tasks.map((t) => (
              <div className="snapshot-row" key={t.id}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className={`status-chip ${t.priority === "high" ? "chip-due" : "chip-active"}`}>
                      {t.category}
                    </span>
                    <strong>{t.title}</strong>
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: 3 }}>{t.subtitle}</div>
                </div>
                <button type="button" className="btn-sm btn-secondary" onClick={() => onNavigateTab(t.targetTab)}>
                  Open
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "copilot" && (
        <div className="card">
          <h3 className="card-title">Ask My Farm — AI Financial & Ops Copilot</h3>
          <p style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 4 }}>
            Powered by your own Gemini API key (encrypted locally in Masters → AI Assistant Settings).
          </p>
          <div className="chip-selector-group" style={{ marginBottom: 12 }}>
            {[
              "Which crop has the highest profit per acre?",
              "Which buyers have pending or overdue receivables?",
              "Summarize open employee loans and advances.",
              "What inventory items need reordering?",
            ].map((q) => (
              <button key={q} type="button" className="tag-chip-btn" onClick={() => handleAskCopilot(q)}>
                {q}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={copilotQ}
              onChange={(e) => setCopilotQ(e.target.value)}
              placeholder="Ask anything about your farm finances, crops, or payroll..."
            />
            <button type="button" className="btn-primary" onClick={() => handleAskCopilot()} disabled={copilotLoading}>
              <Sparkles size={15} /> {copilotLoading ? "Thinking..." : "Ask"}
            </button>
          </div>
          {copilotAns && (
            <div className="card" style={{ marginTop: 14, background: "#f8faf8", whiteSpace: "pre-wrap", fontSize: "0.88rem", lineHeight: 1.55 }}>
              {copilotAns}
            </div>
          )}
        </div>
      )}

      {subTab === "inventory" && (
        <>
          <div className="grid-2">
            <form className="card" onSubmit={handleAddInventory}>
              <h3 className="card-title">Add Input Stock Item</h3>
              <div className="form-grid">
                <div className="field"><label>Item Name</label><input value={invName} onChange={(e) => setInvName(e.target.value)} placeholder="e.g. Urea 46%" required /></div>
                <div className="field">
                  <label>Category</label>
                  <select value={invCat} onChange={(e) => setInvCat(e.target.value as InventoryItem["category"])}>
                    <option value="Fertilizer">Fertilizer</option>
                    <option value="Seeds">Seeds</option>
                    <option value="Pesticide">Pesticide</option>
                    <option value="Fuel">Fuel</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div className="field"><label>Unit</label><input value={invUnit} onChange={(e) => setInvUnit(e.target.value)} /></div>
                <div className="field"><label>Opening Stock</label><input type="number" step="0.01" value={invStock} onChange={(e) => setInvStock(e.target.value)} required /></div>
                <div className="field"><label>Reorder Level</label><input type="number" step="0.01" value={invReorder} onChange={(e) => setInvReorder(e.target.value)} /></div>
                <div className="field"><label>Unit Cost (₹)</label><input type="number" step="0.01" value={invCost} onChange={(e) => setInvCost(e.target.value)} /></div>
              </div>
              <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>Add Item</button>
            </form>

            <form className="card" onSubmit={handleStockMovement}>
              <h3 className="card-title">Log Purchase (+) or Field Usage (−)</h3>
              <div className="form-grid">
                <div className="field">
                  <label>Item</label>
                  <select value={movItemId} onChange={(e) => setMovItemId(e.target.value)}>
                    {db.inventory.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.currentStock} {i.unit})</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Type</label>
                  <select value={movType} onChange={(e) => setMovType(e.target.value as "purchase" | "usage")}>
                    <option value="purchase">Purchase (+ Stock)</option>
                    <option value="usage">Field Usage (− Stock)</option>
                  </select>
                </div>
                <div className="field"><label>Quantity</label><input type="number" step="0.01" min="0.01" value={movQty} onChange={(e) => setMovQty(e.target.value)} required /></div>
                <div className="field">
                  <label>Crop</label>
                  <select value={movCropId} onChange={(e) => setMovCropId(e.target.value)}>
                    {db.crops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              {movType === "purchase" && (
                <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: "0.82rem" }}>
                  <input type="checkbox" checked={movAutoExpense} onChange={(e) => setMovAutoExpense(e.target.checked)} />
                  Auto-post purchase cost as a Farm Expense
                </label>
              )}
              <button type="submit" className="btn-gold" style={{ marginTop: 12 }}>Record Movement</button>
            </form>
          </div>

          <div className="card">
            <h3 className="card-title">Current Stock Ledger</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Item</th><th>Category</th><th className="num">On Hand</th><th className="num">Reorder At</th><th className="num">Est. Value</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {db.inventory.map((i) => {
                    const low = i.currentStock <= i.reorderLevel;
                    return (
                      <tr key={i.id}>
                        <td><strong>{i.name}</strong></td>
                        <td>{i.category}</td>
                        <td className="num"><strong>{formatIndianNumber(i.currentStock, 1)} {i.unit}</strong></td>
                        <td className="num">{i.reorderLevel} {i.unit}</td>
                        <td className="num">{formatINR(i.currentStock * i.unitCost)}</td>
                        <td>
                          {low ? (
                            <span className="pill pill-warn"><AlertTriangle size={12} /> Low Stock</span>
                          ) : (
                            <span className="pill pill-ok">Stocked</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subTab === "budgets" && (
        <>
          <form className="card" onSubmit={handleSaveBudget}>
            <h3 className="card-title">Set Crop Season Budget</h3>
            <div className="form-grid">
              <div className="field">
                <label>Crop</label>
                <select value={budCropId} onChange={(e) => setBudCropId(e.target.value)}>
                  {db.crops.filter((c) => !c.isProtected).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field"><label>Inputs Budget (₹)</label><input type="number" value={budInputs} onChange={(e) => setBudInputs(e.target.value)} required /></div>
              <div className="field"><label>Labour Budget (₹)</label><input type="number" value={budLabour} onChange={(e) => setBudLabour(e.target.value)} required /></div>
              <div className="field"><label>Machinery/Other (₹)</label><input type="number" value={budMach} onChange={(e) => setBudMach(e.target.value)} /></div>
            </div>
            <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>Save Crop Budget</button>
          </form>

          <div className="card">
            <h3 className="card-title">Budget vs. Actual Spend</h3>
            {budgetRows.length === 0 ? (
              <p style={{ color: "#64748b" }}>No crop budgets set yet.</p>
            ) : (
              budgetRows.map((row) => (
                <div key={row.budget.id} style={{ marginBottom: 16 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.9rem" }}>
                    <strong>{row.budget.cropNameSnapshot}</strong>
                    <span className={row.isOverrun ? "neg" : "pos"}>
                      Spent {formatINR(row.actualSpent)} / {formatINR(row.totalBudget)} ({formatIndianNumber(row.usedPct, 1)}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.min(100, row.usedPct)}%`,
                        background: row.isOverrun ? "#c24135" : undefined,
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {subTab === "equipment" && (
        <>
          <div className="grid-2">
            <form className="card" onSubmit={handleAddEquipment}>
              <h3 className="card-title">Add Machinery / Pump</h3>
              <div className="form-grid">
                <div className="field"><label>Equipment Name</label><input value={eqName} onChange={(e) => setEqName(e.target.value)} placeholder="e.g. Mahindra Oja 3140" required /></div>
                <div className="field"><label>Category</label><input value={eqCat} onChange={(e) => setEqCat(e.target.value)} /></div>
                <div className="field"><label>Current Hours / Km</label><input type="number" value={eqHours} onChange={(e) => setEqHours(e.target.value)} /></div>
                <div className="field"><label>Service Interval (hrs)</label><input type="number" value={eqInterval} onChange={(e) => setEqInterval(e.target.value)} /></div>
                <div className="field"><label>Next Service Date</label><input type="date" value={eqNextDate} onChange={(e) => setEqNextDate(e.target.value)} /></div>
              </div>
              <button type="submit" className="btn-primary" style={{ marginTop: 12 }}>Add Equipment</button>
            </form>

            <form className="card" onSubmit={handleLogMaintenance}>
              <h3 className="card-title">Log Service / Repair</h3>
              <div className="form-grid">
                <div className="field">
                  <label>Equipment</label>
                  <select value={logEqId} onChange={(e) => setLogEqId(e.target.value)}>
                    {db.equipment.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </div>
                <div className="field"><label>Work Done</label><input value={logWork} onChange={(e) => setLogWork(e.target.value)} placeholder="Oil change, belt, etc." required /></div>
                <div className="field"><label>Cost (₹)</label><input type="number" value={logCost} onChange={(e) => setLogCost(e.target.value)} /></div>
                <div className="field"><label>Hours at Service</label><input type="number" value={logHours} onChange={(e) => setLogHours(e.target.value)} /></div>
                <div className="field">
                  <label>Payment Mode</label>
                  <select value={logPayMode} onChange={(e) => setLogPayMode(e.target.value as PaymentMode)}>
                    <option value="UPI">UPI</option><option value="Cash">Cash</option><option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: "0.82rem" }}>
                <input type="checkbox" checked={logPostExp} onChange={(e) => setLogPostExp(e.target.checked)} />
                Auto-post repair cost as Farm Overhead Expense
              </label>
              <button type="submit" className="btn-gold" style={{ marginTop: 12 }}>Save Service Log</button>
            </form>
          </div>

          <div className="card">
            <h3 className="card-title">Equipment Register & Service History</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Equipment</th><th>Category</th><th className="num">Hours</th><th>Last Service</th><th>Next Service</th></tr></thead>
                <tbody>
                  {db.equipment.map((e) => (
                    <tr key={e.id}>
                      <td><strong>{e.name}</strong></td>
                      <td>{e.category}</td>
                      <td className="num">{e.hoursOrKm} hrs</td>
                      <td>{e.lastServiceDate}</td>
                      <td>{e.nextServiceDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}
