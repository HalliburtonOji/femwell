import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Flame, Heart } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW, PHASE_CLEAN } from "@/components/brand/cleanTokens";
import { withTimeout } from "@/utils/safeEntity";

const card = {
  background: C.surface, border: "1px solid " + C.hair, boxShadow: CLEAN_SHADOW,
  borderRadius: 20, padding: 20,
};
const text = value => typeof value === "string" && value.trim() ? value : null;

export default function PartnerView() {
  const { search } = useLocation();
  const tokens = new URLSearchParams(search).getAll("token");
  const token = tokens.length === 1 && tokens[0].trim() === tokens[0] ? tokens[0] : "";
  return (
    <main className="fw-clean min-h-screen px-4 py-10" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS}</style>
      <div className="mx-auto max-w-md" style={{ overflowWrap: "anywhere" }}>
        <header className="text-center mb-6">
          <Heart className="mx-auto" size={22} color={C.crimson} aria-hidden="true" />
          <p className="mt-1 text-sm" style={{ color: C.slate }}>FemWell Partner View</p>
          <h1 className="fw-display">Partner</h1>
        </header>
        {token ? <PartnerSnapshot key={token} token={token} /> : (
          <p role="alert" className="text-center">This link is incomplete. Ask the sender for a fresh partner link.</p>
        )}
      </div>
    </main>
  );
}

function PartnerSnapshot({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const result = await withTimeout(
          base44.functions.invoke("getPartnerView", { access_token: token }), 15000, "Partner view",
        );
        const payload = result.data;
        if (payload?.success !== true || payload.error || !payload.data ||
            typeof payload.data !== "object" || Array.isArray(payload.data)) {
          throw new Error("Unverified partner link");
        }
        if (active) setData(payload.data);
      } catch {
        if (active) setError(true);
      }
    }
    load();
    return () => { active = false; };
  }, [token, attempt]);

  if (error) return (
    <div className="text-center">
      <h2 className="fw-heading">Link unavailable</h2>
      <p role="alert" className="mt-2">We couldn’t open this view. Try again or ask the sender for a fresh link.</p>
      <button className="rounded-full min-h-11 mt-4 px-5" style={{ background: C.ink, color: C.surface }}
        onClick={() => { setError(false); setAttempt(n => n + 1); }}>Try again</button>
    </div>
  );
  if (!data) return <p role="status" className="text-center">Checking this link…</p>;

  const phase = data.phase_info;
  const hasPhase = text(phase?.label) && text(phase.description);
  const mood = text(data.mood_emoji);
  const energy = text(data.energy_emoji);
  const programme = data.active_program;
  const hasProgramme = text(programme?.title);
  const hasProgress = hasProgramme && Number.isInteger(programme.current_day) &&
    Number.isInteger(programme.duration_days) && programme.current_day > 0 && programme.duration_days > 0;
  const weekly = text(data.weekly_message);

  return (
    <div className="space-y-4">
      {!hasPhase && !mood && !energy && !hasProgramme && !weekly && (
        <p className="text-center">Nothing is shared here right now.</p>
      )}
      {hasPhase && (
        <section style={{ ...card, borderLeft: "3px solid " + (PHASE_CLEAN[data.phase] || C.hair) }}>
          <p className="text-sm" style={{ color: C.slate }}>Right now</p>
          <h2 className="mt-1 font-semibold text-lg">{text(phase.emoji)} {phase.label}</h2>
          <p className="mt-2 leading-relaxed">{phase.description}</p>
        </section>
      )}
      {(mood || energy) && (
        <section style={card} className="flex gap-4">
          {mood && <div className="flex-1 text-center"><p className="text-3xl">{mood}</p><p className="mt-2">Mood today</p></div>}
          {energy && <div className="flex-1 text-center"><p className="text-3xl">{energy}</p><p className="mt-2">Energy today</p></div>}
        </section>
      )}
      {hasProgramme && (
        <section style={card}>
          <p className="text-sm" style={{ color: C.slate }}>Active programme</p>
          <h2 className="font-semibold mt-1">{programme.title}</h2>
          <div className="flex flex-wrap gap-2 text-sm mt-2" style={{ color: C.slate }}>
            {hasProgress && <span>Day {programme.current_day} of {programme.duration_days}</span>}
            {Number.isInteger(programme.streak) && programme.streak > 0 && (
              <span className="flex items-center gap-1"><Flame size={14} aria-hidden="true" /> {programme.streak}-day streak</span>
            )}
          </div>
          {hasProgress && (
            <div aria-hidden="true" className="h-1.5 rounded-full mt-3 overflow-hidden" style={{ background: C.hair }}>
              <div className="h-full rounded-full" style={{
                width: Math.min(100, programme.current_day / programme.duration_days * 100) + "%", background: C.crimson,
              }} />
            </div>
          )}
        </section>
      )}
      {weekly && (
        <section style={card}>
          <h2 className="font-semibold mb-2">This week</h2>
          <p className="leading-relaxed">{weekly}</p>
        </section>
      )}
      <p className="text-sm text-center" style={{ color: C.slate }}>Shared via FemWell.</p>
    </div>
  );
}
