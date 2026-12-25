// Browser Blob download helper
export function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  try {
    document.body.appendChild(a);
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function todayStamp() {
  return new Date().toISOString().split("T")[0];
}

// Escape a single value for CSV output
function csvCell(v) {
  if (v === null || v === undefined) return "";
  // Spreadsheet programs may execute a text field as a formula, even inside quotes.
  const text = String(v);
  const s = typeof v === "string" && (/^\s*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) ? "'" + text : text;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows, headers) {
  const head = headers.join(",");
  const body = rows.map((r) => headers.map((h) => csvCell(r[h])).join(",")).join("\n");
  return head + "\n" + body;
}

// Cycle-day calculation (matches rest of app)
export function cycleDayFor(dateStr, lastPeriodStart, cycleLen = 28) {
  if (!lastPeriodStart) return null;
  const d = new Date(dateStr);
  const start = new Date(lastPeriodStart);
  const diff = Math.floor((d - start) / (1000 * 60 * 60 * 24));
  if (diff < 0) return null;
  return (diff % cycleLen) + 1;
}

// Filter a list of date-bearing records to the last N months
export function withinLastMonths(items, months, dateField = "date") {
  const cutoff = new Date();
  const today = cutoff.getDate();
  cutoff.setDate(1);
  cutoff.setMonth(cutoff.getMonth() - months);
  const lastDay = new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate();
  cutoff.setDate(Math.min(today, lastDay));
  const start = Date.UTC(cutoff.getFullYear(), cutoff.getMonth(), cutoff.getDate());
  return items.filter((it) => {
    const v = it[dateField];
    const stamp = Date.parse(v);
    if (!Number.isFinite(stamp) || !/^\d{4}-\d{2}-\d{2}$/.test(v) || new Date(stamp).toISOString().slice(0, 10) !== v) {
      throw new Error("Invalid log date");
    }
    return stamp >= start;
  });
}
