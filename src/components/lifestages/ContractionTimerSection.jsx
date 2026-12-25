import { useState } from "react";
import { format } from "date-fns";
import { useStageWriter } from "./stageData";
import { toast } from "sonner";

function fmtSecs(s) {
  if (!s && s !== 0) return "—";
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function ContractionTimerSection({ user }) {
  const [contractions, setContractions] = useState([]);
  const [currentStart, setCurrentStart] = useState(null);
  const [timing, setTiming] = useState(false);
  const { saving, error, save } = useStageWriter(user.id);

  const startContraction = () => {
    setCurrentStart(Date.now());
    setTiming(true);
  };

  const endContraction = () => {
    if (!currentStart) return;
    const end = Date.now();
    const duration = Math.round((end - currentStart) / 1000);
    const prev = contractions[contractions.length - 1];
    const interval = prev ? Math.round((currentStart - new Date(prev.end).getTime()) / 1000) : null;
    setContractions(c => [...c, {
      start: new Date(currentStart).toISOString(),
      end: new Date(end).toISOString(),
      duration_seconds: duration,
      interval_seconds: interval,
    }]);
    setCurrentStart(null);
    setTiming(false);
  };

  const saveSession = async () => {
    if (!contractions.length || !user?.id) return;
    save("ContractionSession", {
      day_key: format(new Date(contractions[0].start), "yyyy-MM-dd"),
      started_at: contractions[0].start,
      ended_at: contractions[contractions.length - 1].end,
      contractions: contractions.map(c => ({
        started_at: c.start,
        ended_at: c.end,
        duration_seconds: c.duration_seconds,
        intensity: 0,
      })),
    }, () => {
      toast.success("Contraction session saved");
      setContractions([]);
    });
  };

  const last5 = contractions.slice(-5);
  const intervals = contractions.map(c => c.interval_seconds).filter(Boolean);
  const avgInterval = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : null;
  const isRegular = intervals.length >= 3 && avgInterval && avgInterval < 360 &&
    intervals.every(i => Math.abs(i - avgInterval) < 90);

  const card = { backgroundColor: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 16, boxShadow: "var(--shadow-sm)" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={card}>
        <p style={{ fontSize: "0.6rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--rose-dust)", marginBottom: 12, }}>Contraction timer</p>
        <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
          <button onClick={startContraction} disabled={timing || saving || !!error}
            style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: timing ? "var(--border)" : "var(--rose-dust)", color: timing ? "var(--mauve)" : "white", border: "none", cursor: timing ? "default" : "pointer", fontSize: 13, fontWeight: 600, }}>
            {timing ? "Timing..." : "Start contraction"}
          </button>
          <button onClick={endContraction} disabled={!timing}
            style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: !timing ? "var(--border)" : "var(--plum)", color: !timing ? "var(--mauve)" : "white", border: "none", cursor: !timing ? "default" : "pointer", fontSize: 13, fontWeight: 600, }}>
            End contraction
          </button>
        </div>

        {isRegular && (
          <div style={{ backgroundColor: "#FFF8EE", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
            <p style={{ fontSize: 12, fontWeight: 700, color: "#7A5A20", }}>Pattern: Regular — approx every {Math.round(avgInterval / 60)} mins</p>
            <p style={{ fontSize: 11, color: "#7A5A20", marginTop: 2, }}>Contractions are becoming regular. Consider contacting your maternity unit.</p>
          </div>
        )}

        {last5.length > 0 && (
          <div>
            <p style={{ fontSize: 11, fontWeight: 600, color: "var(--mauve)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.08em", }}>Last {last5.length} contraction{last5.length !== 1 ? "s" : ""}</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {last5.map((c, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", backgroundColor: "var(--ivory)", borderRadius: 10, padding: "8px 12px" }}>
                  <span style={{ fontSize: 12, color: "var(--plum)", }}>Duration: {fmtSecs(c.duration_seconds)}</span>
                  <span style={{ fontSize: 12, color: "var(--mauve)", }}>Gap: {c.interval_seconds ? fmtSecs(c.interval_seconds) : "first"}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && <p role="alert">{error}</p>}
        {contractions.length > 0 && (
          <button onClick={saveSession} disabled={saving || timing}
            style={{ width: "100%", marginTop: 12, padding: 11, borderRadius: 9999, backgroundColor: "var(--plum)", color: "white", border: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, }}>
            {saving ? "Saving..." : "Save session"}
          </button>
        )}
      </div>

      <div style={{ backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)", borderRadius: 16, padding: 14 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: "var(--rose-dust)", marginBottom: 8, }}>When to contact your maternity unit</p>
        {[
          "Contractions every 5 minutes, lasting 45-60 seconds, for at least 1 hour",
          "Your waters break",
          "You have heavy bleeding",
          "Baby's movements significantly reduce or stop",
          "You have a severe headache, visual changes, or sudden swelling",
        ].map((item, i) => (
          <p key={i} style={{ fontSize: 12, color: "var(--plum)", lineHeight: 1.65, }}>• {item}</p>
        ))}
        <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: 8, fontStyle: "italic", }}>Based on NHS guidance. When in doubt, always call.</p>
      </div>
    </div>
  );
}
