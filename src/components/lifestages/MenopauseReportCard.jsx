import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import { aiPermission, stageRows, useStageAction, useStageRead } from "./stageData";
import StageStatus from "./StageStatus";
import { hasAiConsent } from "@/utils/consent";
import { withTimeout } from "@/utils/safeEntity";
import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";

function getMondayWeekStart() {
  const d = new Date();
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return format(d, "yyyy-MM-dd");
}

function parseReport(report) {
  if (!report) return null;
  const raw = report.report_data || report.report_json || report;
  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid report");
  if (data.error || data.failed || data.partial || data.ok === false || data.success === false ||
      ["id", "user_id", "week_start"].some(key => data[key] != null && data[key] !== report[key])) {
    throw new Error("Invalid report");
  }
  const parsed = { ...report, ...data };
  const arrays = ["top_symptoms", "suspected_triggers", "questions_for_clinician", "self_care_plan"];
  const text = ["severity_trend", "ai_summary", "ai_suggestions"];
  if ([...arrays, ...text].some(key => report[key] != null && data[key] != null &&
      JSON.stringify(report[key]) !== JSON.stringify(data[key]))) throw new Error("Conflicting report");
  if (arrays.some(key => parsed[key] != null && (!Array.isArray(parsed[key]) || parsed[key].some(item => typeof item !== "string"))) ||
      text.some(key => parsed[key] != null && typeof parsed[key] !== "string") ||
      ![...arrays, ...text].some(key => parsed[key]?.length)) throw new Error("Invalid report");
  return parsed;
}

export default function MenopauseReportCard({ user, accountProfile }) {
  const [updated, setUpdated] = useState(null);
  const [copied, setCopied] = useState(false);
  const weekStart = getMondayWeekStart();
  const load = useCallback(async () => {
    const rows = await stageRows("MenopauseWeeklyReport", user.id, { week_start: weekStart }, "-created_date", 2);
    if (rows.length > 1) throw new Error("Multiple reports");
    return parseReport(rows[0]);
  }, [user.id, weekStart]);
  const state = useStageRead(user.id, load);
  const parsedReport = updated?.user_id === user.id && updated.week_start === weekStart ? updated : state.data;
  const generation = useStageAction(user.id, "We couldn’t confirm the weekly report. Try again.");
  const copy = useStageAction(user.id, "We couldn’t copy the report. Please try again.");
  const generating = generation.saving;
  const canGenerate = hasAiConsent(accountProfile) && accountProfile.consent_health_data === true;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const generate = () => generation.run(async check => {
    await aiPermission(user.id, check);
    check();
    const response = await withTimeout(base44.functions.invoke("generateMenopauseWeeklySummary", {
      user_id: user.id, week_start: weekStart, force: !!parsedReport,
      ...(parsedReport ? { report_id: parsedReport.id } : {}),
    }), 45000, "Weekly report");
    check();
    const data = response?.data ?? response;
    const row = data?.report;
    if (data?.success !== true || data.error || data.failed || data.partial ||
        (data.confirmed !== true && data.cached !== true) || row?.error || row?.failed || row?.partial ||
        !row?.id || row.user_id !== user.id || row.week_start !== weekStart ||
        (parsedReport && row.id !== parsedReport.id)) throw new Error("Report unavailable");
    const claimed = parseReport(row);
    const confirmed = await load();
    const fields = ["top_symptoms", "severity_trend", "suspected_triggers", "questions_for_clinician",
      "self_care_plan", "ai_summary", "ai_suggestions", "updated_at"];
    if (confirmed?.id !== row.id || fields.some(key => JSON.stringify(confirmed[key]) !== JSON.stringify(claimed[key]))) {
      throw new Error("Report not confirmed");
    }
    await aiPermission(user.id, check);
    return confirmed;
  }, setUpdated);

  const copyForAppointment = () => {
    if (!parsedReport) return;
    const text = [
      `Week of ${weekStart} — Menopause Symptom Summary`,
      ...[parsedReport.ai_summary, parsedReport.ai_suggestions].filter(Boolean),
      `\nTop symptoms: ${parsedReport.top_symptoms?.join(", ") || "—"}`,
      `Severity trend: ${parsedReport.severity_trend || "—"}`,
      `Suspected triggers: ${parsedReport.suspected_triggers?.join(", ") || "—"}`,
      `\nQuestions for my clinician:\n${parsedReport.questions_for_clinician?.map((q, i) => `${i + 1}. ${q}`).join("\n") || "—"}`,
      `\nSelf-care plan:\n${parsedReport.self_care_plan?.map((a, i) => `${i + 1}. ${a}`).join("\n") || "—"}`,
    ].join("\n");
    setCopied(false);
    copy.run(async check => {
      const latest = await load();
      await settingsAccount(user.id);
      check();
      if (!latest || latest.id !== parsedReport.id || JSON.stringify(latest) !== JSON.stringify(parsedReport)) {
        throw new Error("Report changed");
      }
      await withTimeout(navigator.clipboard.writeText(text), 5000, "Clipboard");
    }, () => setCopied(true));
  };

  const card = { backgroundColor: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 16, boxShadow: "var(--shadow-sm)" };

  if (state.loading || state.failed) return <StageStatus state={state} label="weekly report" />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
          <div>
            <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)" }}>Weekly report</p>
            <p style={{ fontSize: 11, color: "var(--mauve)" }}>Week of {weekStart}</p>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {parsedReport && (
              <button onClick={copyForAppointment} disabled={copy.saving || generating}
                style={{ padding: "6px 12px", borderRadius: 9999, border: "1px solid var(--border)", backgroundColor: "var(--ivory)", color: "var(--mauve)", fontSize: 11, fontWeight: 600, cursor: "pointer", }}>
                {copied ? "Copied" : "Copy for appointment"}
              </button>
            )}
            <button onClick={generate} disabled={generating || !canGenerate}
              style={{ padding: "6px 14px", borderRadius: 9999, backgroundColor: "var(--rose-dust)", color: "white", border: "none", fontSize: 11, fontWeight: 600, cursor: "pointer", opacity: generating ? 0.6 : 1, }}>
              {generating ? "Generating..." : parsedReport ? "Refresh" : "Generate"}
            </button>
          </div>
        </div>

        {generation.error && <p role="alert">{generation.error}</p>}
        {copy.error && <p role="alert">{copy.error}</p>}
        {!canGenerate && <p>Enable AI insights and Health data in Settings to generate a report.</p>}
        {!parsedReport ? (
          <p style={{ fontSize: 12, color: "var(--mauve)", }}>
            Add a daily log or symptom entry this week to prepare a summary for your next clinician appointment.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {parsedReport.ai_summary && <p>{parsedReport.ai_summary}</p>}
            {parsedReport.ai_suggestions && <p>{parsedReport.ai_suggestions}</p>}
            {parsedReport.top_symptoms?.length > 0 && (
              <div>
                <p style={{ fontSize: 10, fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 7, }}>Top symptoms this week</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {parsedReport.top_symptoms.map((s, i) => (
                    <span key={i} style={{ padding: "3px 10px", borderRadius: 9999, backgroundColor: "var(--rose-dust-subtle)", fontSize: 11, color: "var(--rose-dust)", fontWeight: 600, }}>{s}</span>
                  ))}
                </div>
              </div>
            )}
            {parsedReport.severity_trend && (
              <p style={{ fontSize: 12, color: "var(--plum)", fontStyle: "italic", borderLeft: "3px solid var(--rose-dust-light)", paddingLeft: 10, }}>{parsedReport.severity_trend}</p>
            )}
            {parsedReport.questions_for_clinician?.length > 0 && (
              <div>
                <p style={{ fontSize: 10, fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 7, }}>Questions for your clinician</p>
                {parsedReport.questions_for_clinician.map((q, i) => (
                  <p key={i} style={{ fontSize: 12, color: "var(--plum)", lineHeight: 1.65, }}>{i + 1}. {q}</p>
                ))}
              </div>
            )}
            {parsedReport.self_care_plan?.length > 0 && (
              <div>
                <p style={{ fontSize: 10, fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 7, }}>Self-care plan this week</p>
                {parsedReport.self_care_plan.map((a, i) => (
                  <p key={i} style={{ fontSize: 12, color: "var(--plum)", lineHeight: 1.65, }}>{i + 1}. {a}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
