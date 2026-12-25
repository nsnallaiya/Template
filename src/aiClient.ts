import { ErpDatabase, PaymentMode } from "./types";
import { computeEnterpriseReports, formatINR, todayIso } from "./engine";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface ParsedVoiceEntry {
  intent: "expense" | "revenue" | "attendance" | "unknown";
  date?: string;
  cropName?: string;
  categoryName?: string;
  buyerName?: string;
  amount?: number;
  quantity?: number;
  unit?: string;
  rate?: number;
  paymentMode?: PaymentMode;
  notes?: string;
  attendanceItems?: { employeeName: string; code: "P" | "H" | "OT" | "DB" | "A" }[];
  summary: string;
}

export interface ScannedBillResult {
  kind: "expense" | "revenue";
  date: string;
  vendorOrBuyer: string;
  cropHint: string;
  categoryHint: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  notes: string;
}

export interface CropDiagnosisResult {
  issueType: string;
  severity: "Low" | "Medium" | "High";
  description: string;
  remedy: string;
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match ? match[1].trim() : trimmed;
}

async function callGeminiRaw(
  apiKey: string,
  model: string,
  parts: Array<{ text?: string; inline_data?: { mime_type: string; data: string } }>
): Promise<string> {
  if (!apiKey.trim()) {
    throw new Error("Add your Gemini API key in Masters -> AI Assistant Settings first.");
  }
  const m = model.trim() || DEFAULT_GEMINI_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    m
  )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini API error (${resp.status}): ${errText.slice(0, 180)}`);
  }

  const data = await resp.json();
  const text: string =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("") ?? "";
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }
  return text;
}

export async function parseVoiceOrTextCommand(
  apiKey: string,
  model: string,
  transcript: string,
  db: ErpDatabase
): Promise<ParsedVoiceEntry> {
  const cropNames = db.crops.map((c) => c.name).join(", ");
  const catNames = db.expCats.map((c) => c.name).join(", ");
  const empNames = db.employees.filter((e) => e.active).map((e) => e.name).join(", ");
  const buyerNames = db.buyers.map((b) => b.name).join(", ");

  const prompt = `You are an ERP data entry parser for NSN Farms (India, INR ₹). Today is ${todayIso()}.
Available crops: ${cropNames}
Available expense categories: ${catNames}
Available buyers: ${buyerNames}
Available active employees: ${empNames}

Parse the user's voice/text note (may be English, Tamil, or Tanglish) into STRICT JSON only (no extra prose) matching this schema:
{
  "intent": "expense" | "revenue" | "attendance" | "unknown",
  "date": "YYYY-MM-DD",
  "cropName": "best matching crop name or empty",
  "categoryName": "best matching expense category or empty",
  "buyerName": "best matching buyer or empty",
  "amount": 0,
  "quantity": 0,
  "unit": "kg",
  "rate": 0,
  "paymentMode": "Cash" | "UPI" | "Bank Transfer" | "Cheque",
  "notes": "short description",
  "attendanceItems": [{"employeeName": "exact match from list", "code": "P"|"H"|"OT"|"DB"|"A"}],
  "summary": "1-sentence human confirmation"
}

User input: "${transcript}"`;

  const raw = await callGeminiRaw(apiKey, model, [{ text: prompt }]);
  const parsed = JSON.parse(stripJsonFence(raw)) as ParsedVoiceEntry;
  return {
    ...parsed,
    date: parsed.date || todayIso(),
    paymentMode: parsed.paymentMode || db.settings.lastPaymentMode || "UPI",
  };
}

export async function scanBillOrReceiptImage(
  apiKey: string,
  model: string,
  base64Data: string,
  mimeType: string,
  db: ErpDatabase
): Promise<ScannedBillResult> {
  const cropNames = db.crops.map((c) => c.name).join(", ");
  const catNames = db.expCats.map((c) => c.name).join(", ");

  const prompt = `Analyze this Indian farm bill, fertilizer/diesel receipt, or mandi weighment slip. Today is ${todayIso()}.
Available crops: ${cropNames}
Available expense categories: ${catNames}

Return STRICT JSON only:
{
  "kind": "expense" | "revenue",
  "date": "YYYY-MM-DD",
  "vendorOrBuyer": "shop or mandi name",
  "cropHint": "best matching crop from list or empty",
  "categoryHint": "best matching category from list",
  "quantity": 1,
  "unit": "kg",
  "rate": 0,
  "amount": 0,
  "notes": "concise item summary from bill"
}`;

  const raw = await callGeminiRaw(apiKey, model, [
    { text: prompt },
    { inline_data: { mime_type: mimeType, data: base64Data } },
  ]);
  const parsed = JSON.parse(stripJsonFence(raw)) as ScannedBillResult;
  return {
    ...parsed,
    date: parsed.date || todayIso(),
    quantity: Number(parsed.quantity) || 1,
    rate: Number(parsed.rate) || Number(parsed.amount) || 0,
    amount: Number(parsed.amount) || 0,
  };
}

export async function diagnoseCropIssueImage(
  apiKey: string,
  model: string,
  base64Data: string,
  mimeType: string,
  cropName: string,
  extraNotes: string
): Promise<CropDiagnosisResult> {
  const prompt = `You are an agronomy specialist for Tamil Nadu, India. Inspect this photo for crop "${cropName}".
Farmer notes: "${extraNotes || "None"}".
Return STRICT JSON only:
{
  "issueType": "short pest/disease/deficiency name",
  "severity": "Low" | "Medium" | "High",
  "description": "2-sentence visual diagnosis",
  "remedy": "practical organic + chemical treatment steps"
}`;

  const raw = await callGeminiRaw(apiKey, model, [
    { text: prompt },
    { inline_data: { mime_type: mimeType, data: base64Data } },
  ]);
  return JSON.parse(stripJsonFence(raw)) as CropDiagnosisResult;
}

export async function askFarmCopilot(
  apiKey: string,
  model: string,
  question: string,
  db: ErpDatabase
): Promise<string> {
  const rep = computeEnterpriseReports(db);
  const contextLines = [
    `Business: ${db.settings.businessName} | Date: ${todayIso()}`,
    `Totals: Revenue ${formatINR(rep.totalRevenue)}, Received ${formatINR(rep.totalReceived)} (${rep.collectionRatePct.toFixed(1)}%), Expenses ${formatINR(rep.totalExpenses)}, Labour ${formatINR(rep.totalLabour)}, Net Operating Profit ${formatINR(rep.netOperatingProfit)}`,
    `Crops (${rep.cropEconomics.length}): ` +
      rep.cropEconomics
        .map(
          (c) =>
            `${c.crop.name} (${c.crop.areaAcres}ac): Rev ${formatINR(c.revenue)}, Cost ${formatINR(c.totalCost)}, Profit ${formatINR(c.profit)}, Profit/ac ${c.profitPerAcre !== null ? formatINR(c.profitPerAcre) : "N/A"}`
        )
        .join(" | "),
    `Buyer Aging (${rep.buyerAging.length}): ` +
      (rep.buyerAging
        .filter((b) => b.pending > 0)
        .map((b) => `${b.buyerName}: Pending ${formatINR(b.pending)} (60+d: ${formatINR(b.bucket60Plus)})`)
        .join(" | ") || "None pending"),
    `Employees (${rep.payrollReconciliation.length}): ` +
      (rep.payrollReconciliation
        .filter((r) => r.openAdvance > 0 || r.openLoan > 0 || r.settlementsDue > 0 || r.unsettledAttendanceWages > 0)
        .map(
          (r) =>
            `${r.employee.name} (${r.employee.payType}): Adv ${formatINR(r.openAdvance)}, Loan ${formatINR(r.openLoan)}, Due ${formatINR(r.settlementsDue)}, Unsettled ${formatINR(r.unsettledAttendanceWages)}`
        )
        .join(" | ") || "All clear"),
    `Low Stock Inventory: ` +
      (db.inventory
        .filter((i) => i.currentStock <= i.reorderLevel)
        .map((i) => `${i.name} (${i.currentStock}/${i.reorderLevel} ${i.unit})`)
        .join(", ") || "All stocked"),
  ].join("\n");

  const prompt = `You are the AI Farm Financial & Operations Copilot for ${db.settings.businessName}.
Answer concisely using Indian Rupees (₹) and bullet points based ONLY on the live ERP snapshot below.

LIVE ERP SNAPSHOT:
${contextLines}

QUESTION: ${question}`;

  return callGeminiRaw(apiKey, model, [{ text: prompt }]);
}
