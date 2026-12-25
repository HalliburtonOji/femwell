// V3 sprint Task 5 — full GDPR data export. Queries 21 entities in
// parallel, assembles a single JSON object grouped by category, also
// emits an HTML summary. Both files trigger browser downloads via
// Blob URLs (Capacitor Filesystem path included as a feature-check).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Download, Check, Loader2 } from "lucide-react";
import { readExportRows } from "@/utils/readExportRows";
import { settingsAccount } from "@/components/profile/profileData";
import { C } from "@/components/brand/cleanTokens";

const DATA_ENTITIES = [
  "DailyCheckins", "SymptomLogs", "MealLog", "DrinkLog", "HydrationLog",
  "HabitLogs", "JournalEntries", "MedicationLogs", "SupplementLog",
  "PersonalTasks", "PlannerItems", "CycleEvents", "BbtLog", "OpkLog",
  "HrtLog", "PregnancyDailyLog", "PregnancyKickSession", "MenopauseDailyLog",
  "ContractionSession", "NutritionInsight", "UserProfile",
];

function fmtDateStamp() {
  return new Date().toISOString().slice(0, 10);
}

async function fetchAllForUser(userId) {
  const entries = await Promise.all(DATA_ENTITIES.map(async (name) => {
    return [name, await readExportRows(name, userId)];
  }));
  return Object.fromEntries(entries);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildHtml(userInfo, data) {
  const sections = Object.entries(data).map(([name, rows]) => `
    <section>
      <h2 style="font-family: 'Fraunces', serif; font-size: 18px; color: #3A2C1A; margin: 16px 0 4px;">
        ${escapeHtml(name)} <span style="color:#6B5B4E;font-size:13px;font-weight:400">(${rows.length} ${rows.length === 1 ? "row" : "rows"})</span>
      </h2>
    </section>
  `).join("");
  const total = Object.values(data).reduce((a, r) => a + r.length, 0);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>FemWell data export</title></head>
<body style="background:#F4EDDB;color:#3A2C1A;font-family:'Inter',system-ui,sans-serif;padding:32px;max-width:720px;margin:0 auto;">
  <h1 style="font-family:'Fraunces',serif;font-size:28px;margin:0 0 4px;">Your FemWell data</h1>
  <p style="color:#6B5B4E;margin:0 0 24px;">Exported ${escapeHtml(new Date().toLocaleString("en-GB"))} · ${total} total rows across ${Object.keys(data).length} categories.</p>
  <p style="color:#6B5B4E;font-size:13px;margin:0 0 16px;">Account: ${escapeHtml(userInfo?.email || "(no email)")}</p>
  ${sections}
  <p style="color:#6B5B4E;font-size:12px;margin-top:32px;">Full structured data is in the companion JSON file.</p>
</body></html>`;
}

function triggerDownload(blob, filename, accountId, isCurrent) {
  // Capacitor Filesystem path — opt-in feature check, no static import.
  if (typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.()) {
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const pkg = "@capacitor/filesystem";
          const { Filesystem, Directory } = await import(/* @vite-ignore */ pkg);
          // The native writer can run well after the browser download.
          if (!isCurrent()) return;
          await settingsAccount(accountId);
          if (!isCurrent()) return;
          await Filesystem.writeFile({
            path: filename,
            data: reader.result.split(",").pop(),
            directory: Directory.Documents,
            recursive: true,
          });
        } catch { /* fall through to web download */ }
      };
      reader.readAsDataURL(blob);
    } catch { /* fall through */ }
  }
  // Always also trigger a browser download as a fallback.
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function DataExportCard({ user }) {
  const [status, setStatus] = useState("idle"); // idle | preparing | done | error
  const activeExport = useRef(null);
  const mountedOwner = useRef(null);

  useLayoutEffect(() => {
    mountedOwner.current = user?.id;
    setStatus("idle");
    return () => {
      // A pending read must never download after an account change or unmount.
      activeExport.current = null;
      mountedOwner.current = null;
    };
  }, [user?.id]);

  useEffect(() => {
    if (status !== "done") return;
    const timer = setTimeout(() => setStatus("idle"), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  async function prepare() {
    if (!user?.id || activeExport.current) return;
    const account = { id: user.id, email: user.email };
    activeExport.current = account;
    setStatus("preparing");
    try {
      await settingsAccount(account.id);
      if (activeExport.current !== account) return;
      const data = await fetchAllForUser(account.id);
      await settingsAccount(account.id);
      if (activeExport.current !== account) return;
      const stamp = fmtDateStamp();
      const exportPayload = {
        exported_at: new Date().toISOString(),
        account,
        data,
      };
      const jsonBlob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
      const htmlBlob = new Blob([buildHtml(account, data)], { type: "text/html" });
      const isCurrent = () => mountedOwner.current === account.id;
      triggerDownload(jsonBlob, `femwell-export-${stamp}.json`, account.id, isCurrent);
      triggerDownload(htmlBlob, `femwell-export-${stamp}.html`, account.id, isCurrent);
      setStatus("done");
    } catch {
      if (activeExport.current === account) setStatus("error");
    } finally {
      if (activeExport.current === account) activeExport.current = null;
    }
  }

  const preparing = status === "preparing";
  const done = status === "done";

  return (
    <section
      aria-label="Download my data"
      style={{
        background: C.surface, borderRadius: 16, padding: 18,
        border: `1px solid ${C.hair}`,
        marginBottom: 16,
      }}
    >
      <header style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Download size={16} style={{ color: C.ink }} aria-hidden />
        <h2 style={{ fontSize: 18, fontWeight: 700, color: C.ink, margin: 0 }}>
          Your data
        </h2>
      </header>
      <p style={{ fontSize: 14, color: C.slate, margin: "0 0 12px", lineHeight: 1.5 }}>
        Download your journal, logs, habits and profile as a JSON file with an HTML summary.
      </p>
      <button
        type="button"
        onClick={prepare}
        disabled={preparing}
        aria-label={status === "error" ? "Retry export" : "Prepare data export"}
        style={{
          display: "inline-flex", alignItems: "center", gap: 8,
          padding: "10px 18px", borderRadius: 9999, minHeight: 44,
          background: done ? "#E6F4EA" : C.ink,
          color: done ? "#3D6B3D" : "#FFFFFF",
          border: done ? "1px solid #8FAF8F" : "none",
          cursor: preparing ? "not-allowed" : "pointer",
          fontSize: 13, fontWeight: 700,
          opacity: preparing ? 0.7 : 1,
        }}
      >
        {preparing ? <Loader2 size={16} className="animate-spin" /> : done ? <Check size={16} /> : <Download size={16} />}
        {preparing ? "Preparing your data…" : done ? "Your export is ready — check your downloads" : status === "error" ? "Retry export" : "Prepare export"}
      </button>
      {status === "error" && (
        <p role="alert" style={{ fontSize: 12, color: "#B91C1C", marginTop: 8 }}>
          We couldn’t prepare your export. Try again, or email support@femwells.com.
        </p>
      )}
    </section>
  );
}
