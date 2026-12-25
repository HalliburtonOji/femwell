// EchoWall — the Community-side Echo Wall surface (Phase 3).
//
// Everyone's live echoes are eligible; the feed is WEIGHTED toward the viewer's
// phase sisters (a soft boost in ranking, never a hard filter). Reactions are a
// fixed lexicon (held / me too) with no replies and no free text. Echoes fade
// 48h after they go live. Reports auto-hide an echo past a threshold. The author
// sees their own still-cooling echoes with a "pull it back" control, and their
// own expired echoes are auto-unposted on load.
//
// Editorial cream/ink system, Lucide icons only, no emoji, UK voice.

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Waves, HeartHandshake, Users, Ear, Bookmark, Flag, Undo2, Clock } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useEchoAccess } from "./useEchoAccess";
import { submitReport } from "@/components/community/communityReport";
import { withTimeout } from "@/utils/safeEntity";
import { computeCycleDay } from "@/hooks/useCycleDay";
import {
  InkFilter, T, UI, Script, Hand, Eyebrow, Rule, useEditorialFonts,
} from "../Editorial";
import { rankFeed, isCooling, isExpired, hoursLeft } from "./echoSafety";
import {
  authorHash, hasReacted, markReacted, markReported, forgetMine, visibleEchoes,
} from "./echoAnon";
import { REACTIONS, PHASE_COHORT } from "./echoConfig";

const REACTION_ICON = { same: Users, hold: HeartHandshake, hearyou: Ear, saved: Bookmark };

function liveCohortLine(echoes, viewerPhase) {
  const n = echoes.filter((e) => viewerPhase && e.phase === viewerPhase).length;
  const cohort = PHASE_COHORT[viewerPhase] || PHASE_COHORT.unknown;
  if (n <= 0) return `Lines held across the cycle, this window.`;
  if (n === 1) return `One of ${cohort} left a line in this window.`;
  return `${n} of ${cohort} left a line in this window.`;
}

function fadeLabel(echo) {
  const h = hoursLeft(echo);
  if (h <= 1) return "fades within the hour";
  if (h < 24) return `fades in ${Math.round(h)}h`;
  return `fades in ${Math.round(h / 24)}d`;
}

export default function EchoWall(props) {
  return <EchoBoundary key={props.user?.id} {...props} />;
}

function EchoBoundary(props) {
  const { allowed, blocked, check } = useEchoAccess(props.user?.id);
  if (!allowed) return <p role="status">Check your Community access to open the Echo Wall.</p>;
  return <OwnerWall {...props} blockedAuthors={new Set([...blocked, ...(props.blockedAuthors || [])])} check={check} />;
}

async function changeEcho(owner, echoId, action, details, check) {
  await check();
  const response = await withTimeout(base44.functions.invoke("postEcho", {
    user_id: owner, echo_id: echoId, action, ...details,
  }), 10000, "Update echo");
  const data = response?.data ?? response;
  if (data?.ok !== true || data.error || data.success === false) throw new Error("Update unconfirmed");
  await check();
  return data;
}

function OwnerWall({ user, profile, phase = null, lifeStage = null, onShare = null, blockedAuthors, check }) {
  const owner = user?.id;
  const request = useRef(0);
  const pending = useRef(new Set());
  const [busy, setBusy] = useState(new Set());
  const [failed, setFailed] = useState(false);
  const [reportConfirmed, setReportConfirmed] = useState(false);
  useEditorialFonts();
  const [raw, setRaw] = useState([]);
  const [myHash, setMyHash] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const viewerPhase = useMemo(() => {
    if (phase) return phase;
    try { return profile?.last_period_start_date ? computeCycleDay(profile).phase : null; } catch { return null; }
  }, [phase, profile]);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(false);
    setRaw([]);
    setMyHash(null);
    try {
      await check();
      const hash = await authorHash(owner).catch(() => null);
      if (current !== request.current) return;
      await check();
      const rows = await withTimeout(base44.entities.Echo.filter(
        { hidden: false }, "-created_date", 200,
      ), 8000, "Echo Wall");
      if (!Array.isArray(rows)) throw new Error("Echo Wall unavailable");
      await check();
      if (current !== request.current) return;
      const list = rows.filter(row => row?.hidden === false && row.visibility === "all" &&
        typeof row.id === "string" && row.id.trim() && typeof row.author_hash === "string" &&
        row.author_hash.trim() && typeof row.body === "string" && row.body.trim() &&
        Date.parse(row.expires_at) > Date.parse(row.live_at));
      setMyHash(hash);
      setRaw(list);
      for (const row of list) {
        if (hash && row.author_hash === hash && isExpired(row)) {
          changeEcho(owner, row.id, "retract", { author_hash: hash }, check)
            .then(() => forgetMine(row.id, owner)).catch(() => {});
        }
      }
    } catch {
      if (current === request.current) setError(true);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [owner, check]);

  useEffect(() => {
    load();
    return () => { request.current += 1; };
  }, [load]);

  const visible = visibleEchoes(raw, owner, blockedAuthors);
  const feed = rankFeed(visible, { viewerPhase, viewerLifeStage: lifeStage });
  const myCooling = myHash ? visible.filter(e => e.author_hash === myHash && isCooling(e)) : [];

  const runAction = async (echo, send, confirm) => {
    const current = request.current;
    if (pending.current.has(echo.id)) return;
    pending.current.add(echo.id);
    setBusy(new Set(pending.current));
    setFailed(false);
    try {
      await send();
      if (current !== request.current) return;
      confirm();
    } catch {
      if (current === request.current) setFailed(true);
    } finally {
      pending.current.delete(echo.id);
      if (current === request.current) setBusy(new Set(pending.current));
    }
  };

  const handleReact = (echo, kind, field) => runAction(echo, async () => {
    const result = await changeEcho(owner, echo.id, "react", { field }, check);
    if (result.field !== field || !Number.isSafeInteger(result.count) || result.count < 1) {
      throw new Error("Reaction unconfirmed");
    }
  }, () => markReacted(echo.id, kind, owner));

  const handleReport = echo => runAction(echo, async () => {
    await submitReport(user, "echo", echo.id, async () => {
      await check();
      const response = await base44.functions.invoke("postEcho", {
        action: "report", user_id: owner, echo_id: echo.id,
      });
      const data = response?.data ?? response;
      await check();
      if (typeof data?.hidden !== "boolean") throw new Error("Report unconfirmed");
      return data;
    });
    await check();
  }, () => {
    markReported(echo.id, owner);
    setReportConfirmed(true);
    setRaw(rows => rows.filter(row => row.id !== echo.id));
  });

  const handleRetract = echo => {
    if (!myHash || echo.author_hash !== myHash) return;
    runAction(echo, () => changeEcho(owner, echo.id, "retract", { author_hash: myHash }, check), () => {
      forgetMine(echo.id, owner);
      setRaw(rows => rows.filter(row => row.id !== echo.id));
    });
  };

  // ── loading ──
  if (loading) return (
    <div style={{ display: "flex", justifyContent: "center", padding: "60px 0" }}>
      <div className="w-7 h-7 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: "rgba(168,137,63,0.25)", borderTopColor: T.gold }} />
    </div>
  );

  // ── error ──
  if (error) return (
    <div role="alert" style={{ textAlign: "center", padding: "50px 20px" }}>
      <Eyebrow mb={8}>The Echo Wall</Eyebrow>
      <Hand size={20} color={T.inkSoft}>The wall couldn{"’"}t open just now. Check your connection and try again.</Hand>
      <button onClick={load} style={pullBack}>Try again</button>
    </div>
  );

  return (
    <div>
      <InkFilter />
      {/* Header */}
      <header style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Waves size={20} style={{ color: T.gold }} />
          <Script size={40} style={{ width: "auto" }}>The Echo Wall</Script>
        </div>
        <Hand size={19} color={T.inkSoft} style={{ marginTop: 6 }}>
          {liveCohortLine(feed, viewerPhase)}
        </Hand>
        <Hand size={16} color={T.muted} carve={false} style={{ marginTop: 4 }}>
          Anonymous. Held, never replied to. Each line fades in two days.
        </Hand>
        {onShare && (
          <button onClick={onShare} style={{
            marginTop: 14, display: "inline-flex", alignItems: "center", gap: 8, background: T.crimson, color: "#F4EFE3",
            border: "none", borderRadius: 12, padding: "11px 18px", cursor: "pointer",
            fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase",
          }}>
            <Waves size={14} /> Leave a line
          </button>
        )}
        <Rule mt={16} />
      </header>

      {reportConfirmed && <div role="status" style={{ fontFamily: UI, color: T.inkSoft }}>
        Your report was received. This echo is hidden from your wall.
        <button type="button" onClick={() => setReportConfirmed(false)} style={{ minHeight: 44, padding: "0 12px" }}>Dismiss</button>
      </div>}
      {failed && <p role="alert" style={{ fontFamily: UI, color: T.inkSoft }}>
        We couldn’t confirm that change. Tap the same control to try again.
      </p>}

      {/* Your own cooling echoes — pull back before they go up */}
      {myCooling.length > 0 && (
        <section style={{ marginBottom: 22 }}>
          <Eyebrow mb={8}>Still cooling · only you can see these</Eyebrow>
          {myCooling.map((e) => (
            <div key={e.id} style={{ ...card, borderStyle: "dashed", display: "flex", gap: 12, alignItems: "flex-start" }}>
              <Clock size={15} style={{ color: T.gold, marginTop: 4, flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <Hand size={20} color={T.ink} carve={false}>{"“"}{e.body}{"”"}</Hand>
                <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 14 }}>
                  <span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>
                    goes up {new Date(e.live_at).toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}
                  </span>
                  <button disabled={busy.has(e.id)} onClick={() => handleRetract(e)} style={pullBack}>
                    <Undo2 size={13} /> Pull it back
                  </button>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Empty */}
      {feed.length === 0 && (
        <div style={{ textAlign: "center", padding: "44px 20px" }}>
          <Script size={32} style={{ marginBottom: 8 }}>Quiet, for now</Script>
          <Hand size={19} color={T.inkSoft}>
            No echoes in this window yet. If something is true for you, you can leave the first.
          </Hand>
          {onShare && (
            <button onClick={onShare} style={{
              marginTop: 16, display: "inline-flex", alignItems: "center", gap: 8, background: T.crimson, color: "#F4EFE3",
              border: "none", borderRadius: 12, padding: "11px 18px", cursor: "pointer",
              fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase",
            }}>
              <Waves size={14} /> Leave the first line
            </button>
          )}
        </div>
      )}

      {/* The feed */}
      {feed.map((e) => {
        const sister = viewerPhase && e.phase === viewerPhase;
        return (
          <div key={e.id} style={card}>
            <Hand size={23} color={T.ink} style={{ lineHeight: 1.42 }}>{"“"}{e.body}{"”"}</Hand>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {sister && (
                <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", color: T.gold, border: `1px solid ${T.gold}`, borderRadius: 999, padding: "2px 8px" }}>
                  your phase
                </span>
              )}
              <span style={{ fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.3 }}>{fadeLabel(e)}</span>
              <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
                {REACTIONS.map((r) => {
                  const Icon = REACTION_ICON[r.id];
                  const reacted = hasReacted(e.id, r.id, owner);
                  // No counts (no scoreboard) — a kind reaction is a soft glow back to the
                  // author, never a tally. Reacted = gold fill; that's the whole signal.
                  return (
                    <button key={r.id} onClick={() => handleReact(e, r.id, r.field)} disabled={reacted || busy.has(e.id)} style={{
                      display: "inline-flex", alignItems: "center", gap: 5, cursor: reacted ? "default" : "pointer",
                      background: reacted ? T.paperHi : "transparent", border: `1px solid ${reacted ? T.gold : T.paperDeep}`,
                      borderRadius: 999, padding: "4px 10px", fontFamily: UI, fontSize: 12, fontWeight: 600,
                      color: reacted ? T.ink : T.muted,
                    }}>
                      <Icon size={13} style={{ color: reacted ? T.gold : T.muted }} />
                      {r.label}
                    </button>
                  );
                })}
                <button onClick={() => handleReport(e)} disabled={busy.has(e.id)} aria-label="Report this echo" style={{
                  background: "transparent", border: "none", cursor: busy.has(e.id) ? "default" : "pointer", padding: 4, opacity: busy.has(e.id) ? 0.4 : 1,
                }}>
                  <Flag size={13} style={{ color: T.muted }} />
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, textAlign: "center", marginTop: 26, lineHeight: 1.6 }}>
        No handles, no threads, no replies. If a line worries you, use the flag to report it and hide it from your view.
      </p>
    </div>
  );
}

const card = {
  background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 3,
  padding: "16px 18px", marginBottom: 12,
};
const pullBack = {
  display: "inline-flex", alignItems: "center", gap: 5, background: "transparent",
  border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "4px 10px", cursor: "pointer",
  fontFamily: UI, fontSize: 12, fontWeight: 600, color: T.inkSoft,
};
