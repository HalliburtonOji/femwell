import { Link } from "react-router-dom";
import { format } from "date-fns";
import { base44 } from "@/api/base44Client";
import { C, CLEAN_SHADOW, PHASE_CLEAN } from "@/components/brand/cleanTokens";
import { validDate, verifyOwner } from "@/components/trends/trendData";
import { withTimeout } from "@/utils/safeEntity";
import { usePulseCardRows } from "./usePulseCardRows";

const SOURCE_LABELS = {
  symptom_pattern: "Symptom pattern",
  skin_cycle_engine: "Skin insight",
  period_prediction: "Period prediction",
};

function currentCard(row, today, now) {
  if (!Object.hasOwn(SOURCE_LABELS, row.source)) return false;
  if (typeof row.title !== "string" || !row.title.trim() ||
    typeof row.insight_text !== "string" || !row.insight_text.trim()) return false;
  const date = row.insight_date || row.created_date;
  if (date && (typeof date !== "string" || !validDate(date.slice(0, 10)) || date.slice(0, 10) > today)) return false;
  if (!row.expires_at) return true;
  if (validDate(row.expires_at)) return row.expires_at >= today;
  return typeof row.expires_at === "string" && Date.parse(row.expires_at) > now;
}

async function readPatterns(owner) {
  const now = new Date();
  const today = format(now, "yyyy-MM-dd");
  const cards = [];
  const seen = new Set();
  const limit = 100;
  const query = { user_id: owner, source: { $in: Object.keys(SOURCE_LABELS) } };
  // Keep the existing 30-card display limit after removing expired cards,
  // so unrelated or older rows cannot crowd out current patterns.
  for (;;) {
    const page = await withTimeout(base44.entities.InsightCards.filter(query, "-insight_date", limit, seen.size));
    if (!Array.isArray(page) || page.length > limit) throw new Error("Patterns unavailable");
    for (const row of page) {
      if (!row?.id || row.user_id !== owner || seen.has(row.id)) throw new Error("Unverified pattern");
      seen.add(row.id);
      if (currentCard(row, today, now)) cards.push(row);
    }
    if (page.length < limit || cards.length >= 30) return cards.slice(0, 30);
    await verifyOwner(owner);
  }
}

function internalRoute(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") ||
      /[\u0000-\u0020\\]/.test(value)) return null;
  return value;
}

export default function PatternInsightCards({ userId }) {
  const { owner, rows, failed, retry } = usePulseCardRows(userId, readPatterns);
  if (!owner) return <p role="status">Sign in to see your patterns.</p>;
  if (failed) return (
    <div role="alert">We couldn’t load your patterns.{" "}
      <button className="min-h-11 underline" onClick={retry}>Try again</button>
    </div>
  );
  if (!rows) return <p role="status">Checking your patterns…</p>;
  if (!rows.length) return <p>No current pattern insights to show.</p>;

  return (
    <section className="mb-4">
      <h3 className="mb-3 font-semibold text-lg" style={{ color: C.ink }}>Your patterns</h3>
      <div className="pattern-scroll flex gap-3 overflow-x-auto pb-2" style={{ scrollSnapType: "x mandatory" }}>
        {rows.map(card => {
          const phase = typeof card.cycle_phase === "string" ? card.cycle_phase.toLowerCase() : "";
          const route = internalRoute(card.recommended_action_route);
          return (
            <article key={card.id} className="shrink-0 rounded-[20px] p-4" style={{
              width: 240, maxWidth: "100%", overflowWrap: "anywhere", scrollSnapAlign: "start",
              background: C.surface, border: "1px solid " + C.hair, boxShadow: CLEAN_SHADOW,
            }}>
              {Object.hasOwn(PHASE_CLEAN, phase) && (
                <p className="capitalize mb-2 font-semibold text-sm" style={{ color: C.ink, borderLeft: "3px solid " + PHASE_CLEAN[phase], paddingLeft: 8 }}>
                  {phase}
                </p>
              )}
              <p className="text-sm mb-2" style={{ color: C.slate }}>{SOURCE_LABELS[card.source]}</p>
              <h4 className="font-semibold mb-2">{card.title}</h4>
              <p className="text-sm leading-relaxed" style={{ color: C.ink }}>{card.insight_text}</p>
              {route && (
                <Link to={route} className="inline-flex min-h-11 items-center text-sm font-semibold underline"
                  style={{ color: C.ink }}>Learn more →</Link>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
