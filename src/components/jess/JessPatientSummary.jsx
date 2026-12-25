// JessPatientSummary — Feature 4 (Wing #2 of 3)
//
// Lives at the top of /DoctorExport. Jess writes a clinical-tone 2-3
// sentence summary of the last 7 days that the user can copy straight
// into a message or take to a GP appointment. Weekly cache key keeps
// the summary stable Monday→Sunday so multiple visits in the same week
// don't re-fire the agent.
//
// Compliance rails baked in:
//   • Clinical tone, no first person
//   • No diagnosis language
//   • Inline "Not medical advice" disclaimer

import { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, Copy, Check, RefreshCw } from "lucide-react";
import { withTimeout } from "@/utils/safeEntity";
import { allowsJessMemory } from "@/services/jessMemoryService";
import useSecondaryJess, { useSecondaryProfile } from "./useSecondaryJess";
import {
  callJessAgent,
  loadDailyCache,
  saveDailyCache,
  weekKey,
} from "@/services/jessAgentService";

export default function JessPatientSummary({ user, checkins, symptoms }) {
  if (!user?.id || ![checkins, symptoms].every(rows =>
      Array.isArray(rows) && rows.every(row => row?.id && row.user_id === user.id))) return null;
  return <PatientCard key={user.id} user={user} checkins={checkins} symptoms={symptoms} />;
}

function PatientCard({ user, checkins, symptoms }) {
  const profile = useSecondaryProfile(user.id);
  const { guard, permission, active } = useSecondaryJess(user.id);
  const [error, setError] = useState("");
  const timer = useRef(null);
  const [summary, setSummary] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);

  const cacheKey = useMemo(() => {
    if (!user?.id) return null;
    return `jess_gp_summary_${user.id}_${weekKey()}`;
  }, [user?.id]);

  // Pre-compute a tight 7-day digest the agent can chew on.
  const digest = useMemo(() => {
    const cutoff = Date.now() - 7 * 86400000;
    const recentC = (checkins || [])
      .filter((c) => {
        const d = c?.date || c?.created_date;
        return d && new Date(d).getTime() >= cutoff && new Date(d).getTime() <= Date.now();
      })
      .slice(-7);
    const recentS = (symptoms || [])
      .filter((s) => {
        const d = s?.date || s?.created_date;
        return d && new Date(d).getTime() >= cutoff && new Date(d).getTime() <= Date.now();
      })
      .slice(-20);
    const symCounts = {};
    for (const s of recentS) {
      const k = (s?.symptom_type || s?.symptom_name || "").toString().trim();
      if (!k) continue;
      symCounts[k] = (symCounts[k] || 0) + 1;
    }
    const topSym = Object.entries(symCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([k]) => k);
    // Sprint 1 S1-3 — exclude unlogged days from the average. A row
    // with no logged mood/energy/sleep stores 0 (or undefined); treating
    // those as real readings dragged averages to misleading "0.4/5"
    // numbers on the GP-facing card. Only average positive logged values.
    const moodVals   = recentC.map((c) => Number(c?.mood)).filter((n) => Number.isFinite(n) && n > 0);
    const energyVals = recentC.map((c) => Number(c?.energy ?? c?.energy_level)).filter((n) => Number.isFinite(n) && n > 0);
    const sleepVals  = recentC.map((c) => Number(c?.sleep_hours ?? c?.sleepHours)).filter((n) => Number.isFinite(n) && n > 0);
    const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null);
    return {
      checkinCount: recentC.length,
      symptomCount: recentS.length,
      topSym,
      mood: avg(moodVals),
      energy: avg(energyVals),
      sleep: avg(sleepVals),
    };
  }, [checkins, symptoms]);

  useEffect(() => {
    if (!profile || !cacheKey) return;
    const cached = loadDailyCache(cacheKey);
    if (allowsJessMemory(profile) && typeof cached?.summary === "string" && cached.summary.trim()) setSummary(cached.summary);
    return () => clearTimeout(timer.current);
  }, [cacheKey, profile]);

  const hasData = digest.checkinCount > 0 || digest.symptomCount > 0;

  async function runAgent() {
    if (!profile || !cacheKey || !hasData || busy.current) return;
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      const currentProfile = await permission();
    const system =
      "You are Jess, a UK-based women's wellness companion drafting a clinical-tone summary the user " +
      "can share with their GP or nurse. Output rules: " +
      "(1) two or three sentences, max 380 characters total; " +
      "(2) neutral clinical register — third person, plain English, no first person, no exclamation marks; " +
      "(3) report only what is in the data — counts, averages, frequencies; " +
      "(4) never name or imply a diagnosis, never recommend treatment, never give medical advice; " +
      "(5) do not use the word 'cycle' alone — say 'menstrual cycle' if needed; " +
      "(6) end with a sentence pointing the clinician to the data sections below; " +
      "(7) no preambles, no sign-offs, no quotation marks.";

    const userPrompt =
      `Life stage: ${currentProfile?.life_stage || "reproductive"}.\n` +
      `Conditions on file: ${(currentProfile?.condition_flags || []).join(", ") || "none recorded"}.\n` +
      `Last 7 days digest:\n` +
      `- check-ins logged: ${digest.checkinCount}\n` +
      `- symptom events logged: ${digest.symptomCount}\n` +
      `- top symptoms by frequency: ${digest.topSym.join(", ") || "none"}\n` +
      `- average mood: ${digest.mood == null ? "N/A (not logged)" : `${digest.mood}/5`}\n` +
      `- average energy: ${digest.energy == null ? "N/A (not logged)" : `${digest.energy}/5`}\n` +
      `- average sleep: ${digest.sleep == null ? "N/A (not logged)" : `${digest.sleep} hours`}\n\n` +
      `Draft the summary.`;

      const { text, error: failure } = await callJessAgent({ system, user: userPrompt, guard });
      await permission();
      const cleaned = text?.trim().replace(/^["']|["']$/g, "");
      if (failure || !cleaned) throw new Error("Summary unavailable");
      setSummary(cleaned);
      if (allowsJessMemory(currentProfile)) saveDailyCache(cacheKey, { summary: cleaned });
    } catch {
      if (active()) setError("We couldn’t confirm this summary. Please try again.");
    } finally {
      busy.current = false;
      if (active()) setLoading(false);
    }
  }

  async function handleCopy() {
    if (!summary || !profile) return;
    setCopied(false);
    setError("");
    try {
      await permission();
      await withTimeout(navigator.clipboard.writeText(`${summary}\n\nNot medical advice. Generated by FemWell.`), 5000, "Clipboard");
      await guard();
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      if (active()) setError("We couldn’t confirm the copy. Please try again.");
    }
  }

  if (!profile || !hasData) return null;
  return (
    <article style={{
      background: "var(--surface, #FBF6E6)",
      border: "1px solid var(--border, #E8E2D2)",
      borderLeft: "3px solid #D4AF37",
      borderRadius: 14,
      padding: "14px 14px 12px",
      marginBottom: 16,
      display: "flex", flexDirection: "column", gap: 10,
    }}>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Sparkles size={14} style={{ color: "#A6862B" }} aria-hidden />
          <p style={{
            margin: 0, fontSize: 10, fontWeight: 700,
            letterSpacing: "0.16em", textTransform: "uppercase",
            color: "#A6862B", }}>Jess · Summary for your clinician</p>
        </div>
        <button
          type="button"
          onClick={runAgent}
          disabled={loading}
          aria-label={summary ? "Regenerate summary" : "Generate summary"}
          style={{
            width: 28, height: 28, borderRadius: 9999,
            background: "transparent",
            border: "1px solid rgba(166,134,43,0.40)",
            color: "#A6862B", cursor: loading ? "default" : "pointer",
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            padding: 0, opacity: loading ? 0.55 : 1,
          }}
        >
          <RefreshCw
            size={13}
            style={loading ? { animation: "jess-summary-spin 900ms linear infinite" } : undefined}
          />
        </button>
      </div>
      <p style={{
        margin: 0, fontSize: 14, color: "var(--plum, #3A2C1A)",
        lineHeight: 1.55,
      }}>
        {loading && !summary ? (
          <span style={{ color: "#9B8B7A", fontStyle: "italic" }}>
            Drafting your 7-day summary…
          </span>
        ) : (summary || "Ask Jess to prepare a 7-day summary.")}
      </p>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        gap: 8,
      }}>
        <button
          type="button"
          onClick={handleCopy}
          disabled={!summary || loading}
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "8px 14px", borderRadius: 9999,
            background: "#3A2C1A", color: "#F4EDDB",
            border: "none", cursor: summary && !loading ? "pointer" : "default",
            fontSize: 13, fontWeight: 600,
            opacity: summary && !loading ? 1 : 0.55,
          }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy to clipboard"}
        </button>
        <p style={{
          margin: 0, fontSize: 10, color: "#9B8B7A", fontStyle: "italic",
          textAlign: "right",
        }}>Not medical advice.</p>
      </div>
      <style>{`
        @keyframes jess-summary-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </article>
  );
}
