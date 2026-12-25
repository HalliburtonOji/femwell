import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Sparkles, RefreshCw } from "lucide-react";
import { careInsight, useStageAction } from "./stageData";
import { hasAiConsent } from "@/utils/consent";

import AiDisclaimer from "@/components/compliance/AiDisclaimer";

export default function SupportInsightCard({ mode, profile, logs, user, accountProfile }) {
  const [summary, setSummary] = useState("");
  const { saving: loading, run, error } = useStageAction(user.id, "We couldn’t confirm your AI settings or load the summary. Please try again.");
  const canGenerate = hasAiConsent(accountProfile) && accountProfile.consent_health_data === true;

  const generate = () => run(check => {
    const recent = logs.slice(0, 10);
    if ((profile && (!profile.id || profile.user_id !== user.id)) ||
        recent.some(log => !log.id || log.user_id !== user.id)) throw new Error("Unverified care records");
    const stage = mode === "pregnancy" ? profile?.trimester : profile?.stage;
    const ratings = recent.map(log => {
      const fields = ["sleep_quality", "hot_flashes", "night_sweats", "nausea"];
      return Object.fromEntries(fields.filter(field => Number.isInteger(log[field]) &&
        log[field] >= 1 && log[field] <= 5).map(field => [field, log[field]]));
    });
    const prompt = `Write a short, supportive reflection for ${mode}. Use these recorded ratings only.
Stage: ${stage || "not provided"}. Recent ratings: ${JSON.stringify(ratings)}.
Use three sections: Wins, Patterns, Gentle next step. If a field is missing, leave it out.
Avoid medical claims, diagnosis and treatment advice. Do not infer unrecorded patterns.`;
    return careInsight(user.id, prompt, check);
  }, setSummary);

  return (
    <div className="rounded-2xl p-4" style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)", boxShadow: "var(--shadow-sm)" }}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: "var(--rose-dust-subtle)" }}>
            <Sparkles style={{ width: 16, height: 16, color: "var(--rose-dust)" }} />
          </div>
          <div>
            <p className="text-sm font-bold" style={{ color: "var(--plum)" }}>AI Support Guide</p>
            <p className="text-xs" style={{ color: "var(--mauve)" }}>Supportive reflection for your recent {mode} pattern.</p>
          </div>
        </div>
        <button onClick={generate} aria-label="Refresh support summary" disabled={loading || !canGenerate} className="w-9 h-9 rounded-full flex items-center justify-center transition-colors"
          style={{ backgroundColor: "var(--rose-dust-subtle)", border: "none", cursor: "pointer" }}>
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} style={{ color: "var(--rose-dust)" }} />
        </button>
      </div>

      {error && <p role="alert">{error}</p>}
      {!canGenerate && <p>Enable AI insights and Health data in Settings to use this tool.</p>}
      {canGenerate && !summary && !loading && (
        <button onClick={generate} className="w-full py-2.5 rounded-xl text-sm font-medium transition-all"
          style={{ backgroundColor: "var(--ivory-dark)", color: "var(--mauve)", border: "none", cursor: "pointer" }}>
          Generate support summary
        </button>
      )}

      {loading && (
        <div className="flex items-center gap-2 py-3 text-sm" style={{ color: "var(--mauve)" }}>
          <div className="w-4 h-4 rounded-full animate-spin" style={{ border: "2px solid var(--rose-dust-light)", borderTopColor: "var(--rose-dust)" }} />
          Reading your recent patterns...
        </div>
      )}

      {!!summary && (
        <div className="prose prose-sm max-w-none prose-p:my-1.5 text-sm" style={{ color: "var(--mauve)" }}>
          <ReactMarkdown skipHtml disallowedElements={["a", "img"]} unwrapDisallowed>{summary}</ReactMarkdown>
        </div>
      )}

      {/* Sprint C C1 — MHRA-aligned disclaimer (canonical wording). */}
      {!!summary && <AiDisclaimer />}
    </div>
  );
}
