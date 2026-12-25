import React, { useState } from "react";
import { Camera, Mic, Sparkles, Split, X, Zap } from "lucide-react";
import { ErpDatabase, PaymentMode } from "./types";
import { attendanceCodeToMultiplier, formatINR, todayIso, uid } from "./engine";
import {
  DEFAULT_GEMINI_MODEL,
  ParsedVoiceEntry,
  parseVoiceOrTextCommand,
  ScannedBillResult,
  scanBillOrReceiptImage,
} from "./aiClient";

interface QuickEntryModalProps {
  db: ErpDatabase;
  onUpdateDb: (next: ErpDatabase, message: string) => void;
  onClose: () => void;
}

function yesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function QuickEntryModal({ db, onUpdateDb, onClose }: QuickEntryModalProps) {
  const [mode, setMode] = useState<"expense" | "split" | "revenue" | "advance" | "voice" | "scan">("expense");

  const defaultPayMode: PaymentMode = db.settings.lastPaymentMode ?? "UPI";
  const [date, setDate] = useState(todayIso());
  const [cropId, setCropId] = useState(db.crops[0]?.id ?? "");
  const [catId, setCatId] = useState(db.expCats[0]?.id ?? "");
  const [buyerId, setBuyerId] = useState(db.buyers[0]?.id ?? "");
  const [empId, setEmpId] = useState(db.employees.find((e) => e.active)?.id ?? "");
  const [amount, setAmount] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("kg");
  const [rate, setRate] = useState("");
  const [received, setReceived] = useState("");
  const [payMode, setPayMode] = useState<PaymentMode>(defaultPayMode);
  const [notes, setNotes] = useState("");

  const farmCrops = db.crops.filter((c) => !c.isProtected && c.type !== "overhead");
  const [splitCropIds, setSplitCropIds] = useState<string[]>(farmCrops.slice(0, 2).map((c) => c.id));
  const [splitMethod, setSplitMethod] = useState<"acreage" | "equal">("acreage");

  const [voiceText, setVoiceText] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [parsedVoice, setParsedVoice] = useState<ParsedVoiceEntry | null>(null);

  const [scannedBill, setScannedBill] = useState<ScannedBillResult | null>(null);

  function bumpAmount(delta: number): void {
    const cur = Number(amount) || 0;
    setAmount(String(cur + delta));
  }

  function applyTemplate(tplId: string): void {
    const t = db.quickTemplates.find((x) => x.id === tplId);
    if (!t) return;
    setCropId(db.crops.some((c) => c.id === t.cropId) ? t.cropId : db.crops[0]?.id ?? "");
    if (t.categoryId && db.expCats.some((c) => c.id === t.categoryId)) setCatId(t.categoryId);
    setAmount(String(t.defaultAmount));
    setPayMode(t.paymentMode);
    setNotes(t.notes);
  }

  function handleSaveQuickExpense(e: React.FormEvent): void {
    e.preventDefault();
    const amt = Number(amount) || 0;
    if (amt <= 0) return;
    const crop = db.crops.find((c) => c.id === cropId) ?? db.crops[0];
    const cat = db.expCats.find((c) => c.id === catId) ?? db.expCats[0];
    if (!crop || !cat) return;

    const next: ErpDatabase = {
      ...db,
      expenses: [
        {
          id: uid("exp"),
          date,
          cropId: crop.id,
          cropNameSnapshot: crop.name,
          categoryId: cat.id,
          categoryNameSnapshot: cat.name,
          amount: amt,
          paymentMode: payMode,
          notes: notes.trim(),
        },
        ...db.expenses,
      ],
      settings: { ...db.settings, lastPaymentMode: payMode },
    };
    onUpdateDb(next, `Saved ${formatINR(amt)} expense under ${crop.name}.`);
    onClose();
  }

  function handleSaveSplitExpense(e: React.FormEvent): void {
    e.preventDefault();
    const totalAmt = Number(amount) || 0;
    const selectedCrops = farmCrops.filter((c) => splitCropIds.includes(c.id));
    const cat = db.expCats.find((c) => c.id === catId) ?? db.expCats[0];
    if (totalAmt <= 0 || selectedCrops.length === 0 || !cat) return;

    const totalAcres = selectedCrops.reduce((s, c) => s + (c.areaAcres || 0), 0);
    const newExpenses = selectedCrops.map((crop) => {
      const ratio =
        splitMethod === "acreage" && totalAcres > 0
          ? (crop.areaAcres || 0) / totalAcres
          : 1 / selectedCrops.length;
      const shareAmt = Math.round(totalAmt * ratio * 100) / 100;
      return {
        id: uid("exp"),
        date,
        cropId: crop.id,
        cropNameSnapshot: crop.name,
        categoryId: cat.id,
        categoryNameSnapshot: cat.name,
        amount: shareAmt,
        paymentMode: payMode,
        notes: `${notes.trim() || cat.name} [Split ${(ratio * 100).toFixed(0)}% of ${formatINR(totalAmt)}]`,
      };
    });

    const next: ErpDatabase = {
      ...db,
      expenses: [...newExpenses, ...db.expenses],
      settings: { ...db.settings, lastPaymentMode: payMode },
    };
    onUpdateDb(next, `Split ${formatINR(totalAmt)} across ${selectedCrops.length} crops.`);
    onClose();
  }

  function handleSaveQuickRevenue(e: React.FormEvent): void {
    e.preventDefault();
    const q = Number(qty) || 1;
    const r = Number(rate) || 0;
    const total = Number(amount) || q * r;
    if (total <= 0) return;
    const rec = received.trim() === "" ? total : Math.min(total, Math.max(0, Number(received) || 0));
    const crop = db.crops.find((c) => c.id === cropId) ?? db.crops[0];
    const buyer = db.buyers.find((b) => b.id === buyerId) ?? db.buyers[0];
    if (!crop || !buyer) return;

    const next: ErpDatabase = {
      ...db,
      revenues: [
        {
          id: uid("rev"),
          date,
          cropId: crop.id,
          cropNameSnapshot: crop.name,
          buyerId: buyer.id,
          buyerNameSnapshot: buyer.name,
          quantity: q,
          unit: unit.trim() || "kg",
          rate: r > 0 ? r : total / q,
          amount: total,
          amountReceived: rec,
        },
        ...db.revenues,
      ],
    };
    onUpdateDb(next, `Saved ${formatINR(total)} revenue from ${buyer.name}.`);
    onClose();
  }

  function handleSaveQuickAdvance(e: React.FormEvent): void {
    e.preventDefault();
    const amt = Number(amount) || 0;
    const emp = db.employees.find((x) => x.id === empId);
    if (!emp || amt <= 0) return;
    const next: ErpDatabase = {
      ...db,
      advances: [
        {
          id: uid("adv"),
          employeeId: emp.id,
          employeeNameSnapshot: emp.name,
          date,
          amount: amt,
          remainingBalance: amt,
          notes: notes.trim() || "Quick advance",
        },
        ...db.advances,
      ],
    };
    onUpdateDb(next, `Issued ${formatINR(amt)} advance to ${emp.name}.`);
    onClose();
  }

  function startSpeechDictation(): void {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setAiError("Use your iPhone keyboard mic button to dictate directly into the text box below.");
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = "en-IN";
    rec.interimResults = false;
    setIsListening(true);
    setAiError("");
    rec.onresult = (ev) => {
      const txt = ev.results[0]?.[0]?.transcript ?? "";
      setVoiceText((prev) => (prev ? `${prev} ${txt}` : txt));
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    rec.start();
  }

  async function handleParseVoice(): Promise<void> {
    if (!voiceText.trim()) return;
    setAiLoading(true);
    setAiError("");
    setParsedVoice(null);
    try {
      const res = await parseVoiceOrTextCommand(
        db.settings.geminiApiKey ?? "",
        db.settings.geminiModel ?? DEFAULT_GEMINI_MODEL,
        voiceText,
        db
      );
      setParsedVoice(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Could not parse voice entry.");
    } finally {
      setAiLoading(false);
    }
  }

  function handleConfirmParsedVoice(): void {
    if (!parsedVoice) return;
    const matchedCrop =
      db.crops.find((c) => c.name.toLowerCase().includes((parsedVoice.cropName ?? "").toLowerCase())) ??
      db.crops[0];
    const dt = parsedVoice.date || todayIso();

    if (parsedVoice.intent === "expense" && (parsedVoice.amount ?? 0) > 0) {
      const matchedCat =
        db.expCats.find((c) => c.name.toLowerCase().includes((parsedVoice.categoryName ?? "").toLowerCase())) ??
        db.expCats[0];
      const next: ErpDatabase = {
        ...db,
        expenses: [
          {
            id: uid("exp"),
            date: dt,
            cropId: matchedCrop.id,
            cropNameSnapshot: matchedCrop.name,
            categoryId: matchedCat.id,
            categoryNameSnapshot: matchedCat.name,
            amount: Number(parsedVoice.amount),
            paymentMode: parsedVoice.paymentMode ?? "UPI",
            notes: parsedVoice.notes || voiceText,
          },
          ...db.expenses,
        ],
      };
      onUpdateDb(next, `AI Logged Expense: ${parsedVoice.summary}`);
      onClose();
    } else if (parsedVoice.intent === "revenue" && (parsedVoice.amount ?? 0) > 0) {
      const matchedBuyer =
        db.buyers.find((b) => b.name.toLowerCase().includes((parsedVoice.buyerName ?? "").toLowerCase())) ??
        db.buyers[0];
      const q = Number(parsedVoice.quantity) || 1;
      const amt = Number(parsedVoice.amount);
      const next: ErpDatabase = {
        ...db,
        revenues: [
          {
            id: uid("rev"),
            date: dt,
            cropId: matchedCrop.id,
            cropNameSnapshot: matchedCrop.name,
            buyerId: matchedBuyer.id,
            buyerNameSnapshot: matchedBuyer.name,
            quantity: q,
            unit: parsedVoice.unit || "kg",
            rate: Number(parsedVoice.rate) || amt / q,
            amount: amt,
            amountReceived: amt,
          },
          ...db.revenues,
        ],
      };
      onUpdateDb(next, `AI Logged Revenue: ${parsedVoice.summary}`);
      onClose();
    } else if (parsedVoice.intent === "attendance" && parsedVoice.attendanceItems?.length) {
      const newAtt = [...db.attendance];
      let added = 0;
      for (const item of parsedVoice.attendanceItems) {
        const emp = db.employees.find((e) =>
          e.name.toLowerCase().includes(item.employeeName.toLowerCase())
        );
        if (!emp) continue;
        const mult = attendanceCodeToMultiplier(item.code);
        newAtt.unshift({
          id: uid("att"),
          employeeId: emp.id,
          employeeNameSnapshot: emp.name,
          cropId: matchedCrop.id,
          cropNameSnapshot: matchedCrop.name,
          date: dt,
          code: item.code,
          multiplier: mult,
          lockedWage: emp.dailyWage * mult,
        });
        added++;
      }
      onUpdateDb({ ...db, attendance: newAtt }, `AI Logged ${added} attendance entries.`);
      onClose();
    } else {
      setAiError("Could not map this entry automatically. Try specifying amount or employee names.");
    }
  }

  async function handleBillPhotoSelect(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiLoading(true);
    setAiError("");
    setScannedBill(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read image."));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(",")[1] ?? "";
      const res = await scanBillOrReceiptImage(
        db.settings.geminiApiKey ?? "",
        db.settings.geminiModel ?? DEFAULT_GEMINI_MODEL,
        base64,
        file.type || "image/jpeg",
        db
      );
      setScannedBill(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to scan bill.");
    } finally {
      setAiLoading(false);
      e.target.value = "";
    }
  }

  function handleSaveScannedBill(): void {
    if (!scannedBill || scannedBill.amount <= 0) return;
    const matchedCrop =
      db.crops.find((c) => c.name.toLowerCase().includes(scannedBill.cropHint.toLowerCase())) ??
      db.crops[0];
    if (scannedBill.kind === "revenue") {
      const buyer =
        db.buyers.find((b) => b.name.toLowerCase().includes(scannedBill.vendorOrBuyer.toLowerCase())) ??
        db.buyers[0];
      onUpdateDb(
        {
          ...db,
          revenues: [
            {
              id: uid("rev"),
              date: scannedBill.date,
              cropId: matchedCrop.id,
              cropNameSnapshot: matchedCrop.name,
              buyerId: buyer.id,
              buyerNameSnapshot: buyer.name,
              quantity: scannedBill.quantity,
              unit: scannedBill.unit,
              rate: scannedBill.rate,
              amount: scannedBill.amount,
              amountReceived: scannedBill.amount,
            },
            ...db.revenues,
          ],
        },
        `Scanned bill saved as ${formatINR(scannedBill.amount)} revenue.`
      );
    } else {
      const cat =
        db.expCats.find((c) => c.name.toLowerCase().includes(scannedBill.categoryHint.toLowerCase())) ??
        db.expCats[0];
      onUpdateDb(
        {
          ...db,
          expenses: [
            {
              id: uid("exp"),
              date: scannedBill.date,
              cropId: matchedCrop.id,
              cropNameSnapshot: matchedCrop.name,
              categoryId: cat.id,
              categoryNameSnapshot: cat.name,
              amount: scannedBill.amount,
              paymentMode: payMode,
              notes: `${scannedBill.vendorOrBuyer ? `${scannedBill.vendorOrBuyer}: ` : ""}${scannedBill.notes}`,
            },
            ...db.expenses,
          ],
        },
        `Scanned bill saved as ${formatINR(scannedBill.amount)} expense.`
      );
    }
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="card-header" style={{ marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Zap size={18} color="#163829" />
            <h3 className="card-title">Quick Field Entry</h3>
          </div>
          <button type="button" className="btn-sm btn-secondary" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="subtabs" style={{ width: "100%", overflowX: "auto", flexWrap: "nowrap" }}>
          <button type="button" className={`subtab-btn ${mode === "expense" ? "active" : ""}`} onClick={() => setMode("expense")}>
            Expense
          </button>
          <button type="button" className={`subtab-btn ${mode === "split" ? "active" : ""}`} onClick={() => setMode("split")}>
            <Split size={13} /> Split Bill
          </button>
          <button type="button" className={`subtab-btn ${mode === "revenue" ? "active" : ""}`} onClick={() => setMode("revenue")}>
            Revenue
          </button>
          <button type="button" className={`subtab-btn ${mode === "advance" ? "active" : ""}`} onClick={() => setMode("advance")}>
            Advance
          </button>
          <button type="button" className={`subtab-btn ${mode === "voice" ? "active" : ""}`} onClick={() => setMode("voice")}>
            <Mic size={13} /> Voice AI
          </button>
          <button type="button" className={`subtab-btn ${mode === "scan" ? "active" : ""}`} onClick={() => setMode("scan")}>
            <Camera size={13} /> Scan Bill
          </button>
        </div>

        {(mode === "expense" || mode === "split" || mode === "revenue" || mode === "advance") && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
            <button type="button" className="tag-chip-btn" onClick={() => setDate(todayIso())}>
              Today
            </button>
            <button type="button" className="tag-chip-btn" onClick={() => setDate(yesterdayIso())}>
              Yesterday
            </button>
            <button type="button" className="tag-chip-btn" onClick={() => bumpAmount(500)}>
              +₹500
            </button>
            <button type="button" className="tag-chip-btn" onClick={() => bumpAmount(1000)}>
              +₹1,000
            </button>
            <button type="button" className="tag-chip-btn" onClick={() => bumpAmount(5000)}>
              +₹5,000
            </button>
          </div>
        )}

        {mode === "expense" && (
          <form onSubmit={handleSaveQuickExpense}>
            {db.quickTemplates.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <div className="kpi-label" style={{ marginBottom: 6 }}>1-Tap Templates</div>
                <div className="chip-selector-group">
                  {db.quickTemplates.map((t) => (
                    <button key={t.id} type="button" className="tag-chip-btn" onClick={() => applyTemplate(t.id)}>
                      {t.name} ({formatINR(t.defaultAmount)})
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="form-grid">
              <div className="field">
                <label>Date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="field">
                <label>Crop</label>
                <select value={cropId} onChange={(e) => setCropId(e.target.value)}>
                  {db.crops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Category</label>
                <select value={catId} onChange={(e) => setCatId(e.target.value)}>
                  {db.expCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Amount (₹)</label>
                <input type="number" inputMode="decimal" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </div>
              <div className="field">
                <label>Payment Mode</label>
                <select value={payMode} onChange={(e) => setPayMode(e.target.value as PaymentMode)}>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              <div className="field">
                <label>Notes</label>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional remarks" />
              </div>
            </div>
            <button type="submit" className="btn-primary" style={{ width: "100%", marginTop: 14 }}>
              Save Expense
            </button>
          </form>
        )}

        {mode === "split" && (
          <form onSubmit={handleSaveSplitExpense}>
            <div className="form-grid">
              <div className="field">
                <label>Date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="field">
                <label>Category</label>
                <select value={catId} onChange={(e) => setCatId(e.target.value)}>
                  {db.expCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Total Bill Amount (₹)</label>
                <input type="number" inputMode="decimal" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </div>
              <div className="field">
                <label>Split Basis</label>
                <select value={splitMethod} onChange={(e) => setSplitMethod(e.target.value as "acreage" | "equal")}>
                  <option value="acreage">Proportional by Acreage</option>
                  <option value="equal">Equal Split</option>
                </select>
              </div>
              <div className="field">
                <label>Notes</label>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Bulk urea purchase" />
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <label style={{ fontSize: "0.78rem", fontWeight: 600 }}>Select Crops to Split Across ({splitCropIds.length})</label>
              <div className="chip-selector-group">
                {farmCrops.map((c) => {
                  const sel = splitCropIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`tag-chip-btn ${sel ? "selected" : ""}`}
                      onClick={() =>
                        setSplitCropIds(sel ? splitCropIds.filter((id) => id !== c.id) : [...splitCropIds, c.id])
                      }
                    >
                      {c.name} ({c.areaAcres} ac)
                    </button>
                  );
                })}
              </div>
            </div>
            <button type="submit" className="btn-primary" style={{ width: "100%", marginTop: 14 }}>
              Split & Save Across {splitCropIds.length} Crops
            </button>
          </form>
        )}

        {mode === "revenue" && (
          <form onSubmit={handleSaveQuickRevenue}>
            <div className="form-grid">
              <div className="field">
                <label>Date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="field">
                <label>Crop</label>
                <select value={cropId} onChange={(e) => setCropId(e.target.value)}>
                  {db.crops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Buyer</label>
                <select value={buyerId} onChange={(e) => setBuyerId(e.target.value)}>
                  {db.buyers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Qty & Unit</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input type="number" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
                  <input value={unit} onChange={(e) => setUnit(e.target.value)} style={{ width: 80 }} />
                </div>
              </div>
              <div className="field">
                <label>Rate (₹)</label>
                <input type="number" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
              </div>
              <div className="field">
                <label>Total Amount (₹)</label>
                <input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Auto if Qty x Rate" />
              </div>
              <div className="field">
                <label>Received Now (₹)</label>
                <input type="number" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="Blank = Full" />
              </div>
            </div>
            <button type="submit" className="btn-primary" style={{ width: "100%", marginTop: 14 }}>
              Save Revenue
            </button>
          </form>
        )}

        {mode === "advance" && (
          <form onSubmit={handleSaveQuickAdvance}>
            <div className="form-grid">
              <div className="field">
                <label>Date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="field">
                <label>Employee</label>
                <select value={empId} onChange={(e) => setEmpId(e.target.value)}>
                  {db.employees.filter((e) => e.active).map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Advance Amount (₹)</label>
                <input type="number" inputMode="decimal" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </div>
              <div className="field">
                <label>Notes</label>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason for advance" />
              </div>
            </div>
            <button type="submit" className="btn-gold" style={{ width: "100%", marginTop: 14 }}>
              Issue Advance
            </button>
          </form>
        )}

        {mode === "voice" && (
          <div>
            <p style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 0 }}>
              Dictate or type in English/Tamil/Tanglish (e.g., &quot;Spent 4500 on urea for sesame by UPI&quot; or &quot;Murugan present, Selvi half day today&quot;).
            </p>
            <textarea
              rows={3}
              value={voiceText}
              onChange={(e) => setVoiceText(e.target.value)}
              placeholder="Tap mic or type your farm entry..."
            />
            <div className="actions-cell" style={{ marginTop: 10 }}>
              <button type="button" className="btn-secondary" onClick={startSpeechDictation}>
                <Mic size={15} /> {isListening ? "Listening..." : "Dictate"}
              </button>
              <button type="button" className="btn-primary" onClick={handleParseVoice} disabled={aiLoading}>
                <Sparkles size={15} /> {aiLoading ? "Parsing..." : "Parse with AI"}
              </button>
            </div>
            {aiError && <div className="pill pill-warn" style={{ marginTop: 10 }}>{aiError}</div>}
            {parsedVoice && (
              <div className="card" style={{ marginTop: 12, background: "#f8faf8" }}>
                <div style={{ fontWeight: 700, color: "#163829" }}>{parsedVoice.summary}</div>
                <div style={{ fontSize: "0.8rem", color: "#475569", marginTop: 6 }}>
                  Intent: <strong>{parsedVoice.intent.toUpperCase()}</strong> · Date: {parsedVoice.date}
                  {parsedVoice.amount ? ` · Amount: ${formatINR(parsedVoice.amount)}` : ""}
                  {parsedVoice.cropName ? ` · Crop: ${parsedVoice.cropName}` : ""}
                </div>
                <button type="button" className="btn-gold" style={{ marginTop: 10 }} onClick={handleConfirmParsedVoice}>
                  Confirm & Save to ERP
                </button>
              </div>
            )}
          </div>
        )}

        {mode === "scan" && (
          <div>
            <p style={{ fontSize: "0.82rem", color: "#64748b", marginTop: 0 }}>
              Snap or upload a fertilizer bill, diesel receipt, or mandi slip. Vision AI extracts the totals for 1-tap saving.
            </p>
            <label className="btn-primary" style={{ width: "100%" }}>
              <Camera size={16} /> {aiLoading ? "Scanning Bill..." : "Take Photo / Choose Receipt"}
              <input type="file" accept="image/*" capture="environment" hidden onChange={handleBillPhotoSelect} />
            </label>
            {aiError && <div className="pill pill-warn" style={{ marginTop: 10 }}>{aiError}</div>}
            {scannedBill && (
              <div className="card" style={{ marginTop: 12, background: "#f8faf8" }}>
                <div style={{ fontWeight: 700, color: "#163829" }}>
                  {scannedBill.kind.toUpperCase()} — {formatINR(scannedBill.amount)}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#475569", marginTop: 4 }}>
                  Date: {scannedBill.date} · Party: {scannedBill.vendorOrBuyer || "—"} · Category: {scannedBill.categoryHint}
                </div>
                <div style={{ fontSize: "0.8rem", color: "#64748b", marginTop: 4 }}>{scannedBill.notes}</div>
                <button type="button" className="btn-gold" style={{ marginTop: 10 }} onClick={handleSaveScannedBill}>
                  Confirm & Save Scanned Bill
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
