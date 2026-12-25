import GardenArt from "@/components/garden-elite/GardenArt";
// ─────────────────────────────────────────────────────────────────────────────
// GrowthLive.jsx — the REAL-ENTITY-WIRED growth features (Phase 0), baked into
// existing pages additively. Approved by Halli (2026-06-21): build live.
//
// Reads/writes REAL base44 entities — Intention · Goal · BucketItem — scoped by
// user_id (base44.auth.me().id), plus rides the existing HabitLogs dispatcher for
// tiny-mission completion and PersonalTasks for "save a day-off". NO new base44
// function. Reuses the pure visuals + seed data from the demo growthKit
// (GrowGlyph · QuickActionSheet · StageLegend · GrowthStyles + the copy banks) so
// the live build matches the approved demos exactly. Does NOT touch flora.jsx /
// BRAND_IDENTITY.md.
//
// HELD (NOT built — gated, awaiting Halli's safety dials: moderation · 18+ · no
// location): any 1:1 connection (sealed-letter pen-pal, matching, DMs). Only Tier 0
// ANONYMOUS connection (resonance + async prompt rooms, no contact) is in scope.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useRef } from "react";
import GardenSheet from "@/components/garden-elite/GardenSheet";
import { checkGardenOwner, readGardenRecords, saveGardenRecord } from "@/components/garden-elite/gardenRecords";
import { withTimeout } from "@/utils/safeEntity";
import { settingsAccount } from "@/components/profile/profileData";
import { C } from "@/components/brand/cleanTokens";
import { Sprout, Flower2, TreePine, Heart, Sun, Plus, Check, MapPin, Compass } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { T, UI, SERIF } from "@/components/journal/Editorial";
import { FwCard, FwCardCTA, FwCardRow } from "@/components/brand/Card";
import { RichBloomV2, FlowerGlyph } from "@/components/brand/flora";
import {
  GrowthStyles, GrowGlyph, StageLegend, QuickActionSheet,
  INTENTION_SUGGESTIONS, LINES_OF_DAY, TINY_MISSIONS, DAYOFF_ACTIVITIES, RESONANCE,
  pickDaily, daySeed,
} from "@/components/demos/growthKit";

const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const STAGE_LABEL = { seed: "Seed", sprout: "Sprouting", budding: "In bud", bloom: "Blooming", sapling: "Taking root", tree: "A standing tree", orchard: "Your orchard" };
const DOMAINS = ["Career", "Money", "Friendship", "Love", "Creativity", "Travel", "Learn", "Joy", "Identity", "Home"];

// Resolve the logged-in user id once (fail-open).
export function useMe() {
  const [id, setId] = useState(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    base44.auth.me().then((m) => { if (alive) { setId(m?.id || null); setReady(true); } }).catch(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);
  return { id, ready };
}

// The day and owner are part of the identity. Never interpret a malformed
// response as an empty day, or use an acknowledgement from a different account.
async function readDailyRecord(entity, userId, identity) {
  const query = { user_id: userId, ...identity };
  const rows = await withTimeout(base44.entities[entity].filter(query, "-created_date", 2), 6000, entity);
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row =>
    !row?.id || Object.entries(query).some(([key, value]) => row[key] !== value))) {
    throw new Error("Couldn’t verify the record");
  }
  await settingsAccount(userId);
  return rows[0] || null;
}

function useDailyScope() {
  const mounted = useRef(false);
  const requests = useRef(new Map());
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return { mounted, requests };
}

// A lost reply may still have created the record. Check first on every tap,
// and share a timed-out request until the service actually settles it.
async function createDailyRecord(entity, userId, identity, fields, scope) {
  await settingsAccount(userId);
  if (!scope.mounted.current) throw new Error("Reader closed");
  const existing = await readDailyRecord(entity, userId, identity);
  const key = JSON.stringify(identity);
  const matches = row => row && Object.entries(fields).every(([name, value]) => row[name] === value);
  if (existing) {
    if (!matches(existing)) throw new Error("A different entry already exists");
    scope.requests.current.delete(key);
    return existing;
  }
  if (!scope.mounted.current || dayKey() !== (identity.day_key || identity.date)) throw new Error("Day changed");
  let request = scope.requests.current.get(key);
  if (!request) {
    request = base44.entities[entity].create({ user_id: userId, ...identity, ...fields });
    scope.requests.current.set(key, request);
    request.catch(() => scope.requests.current.delete(key));
  }
  const receipt = await withTimeout(request, 6000, "Save");
  if (receipt?.error || receipt?.ok === false || receipt?.success === false ||
      (receipt?.user_id && receipt.user_id !== userId)) {
    scope.requests.current.delete(key);
    throw new Error("Save unconfirmed");
  }
  const saved = await readDailyRecord(entity, userId, identity);
  if (!matches(saved) || (receipt?.id && saved.id !== receipt.id)) throw new Error("Save unconfirmed");
  scope.requests.current.delete(key);
  return saved;
}

// ═══════════════════════════ DAILY INTENTION (live) ═════════════════════════
export function IntentionLive({ userId }) {
  const day = dayKey();
  return <DailyIntention key={JSON.stringify([userId, day])} userId={userId} dk={day} />;
}

function DailyIntention({ userId, dk }) {
  const [rec, setRec] = useState(null);          // today's Intention entity (or null)
  const [loaded, setLoaded] = useState(false);
  const [setOpen, setSetOpen] = useState(false);
  const [reflectOpen, setReflectOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const scope = useDailyScope();
  const opener = useRef(null);
  const result = useRef(null);
  const accent = T.crimson;

  useEffect(() => {
    if (!userId) { setLoaded(true); return; }
    let alive = true;
    setError("");
    setLoaded(false);
    readDailyRecord("Intention", userId, { day_key: dk }).then(row => {
      if (!alive) return;
      if (row && (typeof row.text !== "string" || !row.text.trim() ||
          (row.reflection && !["bloomed", "half", "rested"].includes(row.reflection)))) {
        throw new Error("Intention unavailable");
      }
      setRec(row);
    }).catch(() => {
      if (alive) setError("We couldn’t check today’s intention.");
    }).finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [userId, dk, attempt]);

  const plant = async (text, source) => {
    if (!text.trim() || busy || !userId) return;
    setBusy(true);
    setError("");
    try {
      const created = await createDailyRecord("Intention", userId, { day_key: dk },
        { text: text.trim(), source, reflection: "" }, scope);
      if (!scope.mounted.current) return;
      opener.current = result.current;
      setRec(created);
      setSetOpen(false);
      setDraft("");
    } catch {
      if (scope.mounted.current) setError("We couldn’t confirm your intention. Try again.");
    } finally { if (scope.mounted.current) setBusy(false); }
  };
  const reflect = async (value) => {
    if (!rec || busy || !userId) return;
    setBusy(true);
    setError("");
    try {
      const identity = { day_key: dk, id: rec.id };
      const before = await readDailyRecord("Intention", userId, identity);
      if (!scope.mounted.current || before?.text !== rec.text || dayKey() !== dk) throw new Error("Intention changed");
      if (before.reflection && before.reflection !== value) throw new Error("Already reflected");
      if (before.reflection !== value) {
        const updated = await withTimeout(base44.entities.Intention.update(rec.id, { reflection: value }));
        if (updated?.error || updated?.success === false || (updated?.id && updated.id !== rec.id) ||
          (updated?.user_id && updated.user_id !== userId)) throw new Error("Reflection unavailable");
      }
      const confirmed = await readDailyRecord("Intention", userId, identity);
      if (confirmed?.text !== rec.text || confirmed.reflection !== value) throw new Error("Reflection unconfirmed");
      if (!scope.mounted.current) return;
      opener.current = result.current;
      setRec(confirmed);
      setReflectOpen(false);
    } catch {
      if (scope.mounted.current) setError("We couldn’t confirm your reflection. Try again.");
    } finally { if (scope.mounted.current) setBusy(false); }
  };

  const reflectionMsg = { bloomed: "Lovely. That one's flowering in your garden now.", half: "Half is growth. Plants don't open in a day.", rested: "Some seeds wait for better weather. No ledger here — plant it again tomorrow if it still matters." };

  return (
    <FwCard accent={accent} Icon={Sprout} eyebrow={rec ? "Today, you're tending" : "Plant the day"} flower="poppy" snap={false} width="100%" minHeight={0} idx="intent-live"
      title={rec ? null : "What do you want to plant today?"}
      line={rec ? null : "A 10-second morning ritual — a value, not a to-do. It rides your day as a quiet compass."}>
      {rec && (
        <div>
          <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 20, color: T.ink, margin: "0 0 8px", lineHeight: 1.25, overflowWrap: "anywhere" }}>“{rec.text}”</p>
          {rec.reflection
            ? <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}><FlowerGlyph variant="poppy" size={26} color={accent} idx="intent-done" /><span style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft }}>{reflectionMsg[rec.reflection]}</span></div>
            : <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, marginBottom: 12 }}>Carried all day. Tonight, you can water it — no pass or fail.</p>}
        </div>
      )}
      <div ref={result} tabIndex={-1} style={{ marginTop: "auto", paddingTop: 6 }}>
        {!loaded ? <p role="status">Checking today’s intention…</p>
          : !userId ? <p role="status">Sign in to set your intention.</p>
          : error && !setOpen && !reflectOpen ? <p role="alert">{error} <button style={{ minHeight: 44 }} onClick={() => setAttempt(n => n + 1)}>Try again</button></p>
          : !rec ? <FwCardCTA accent={accent} onClick={event => { opener.current = event.currentTarget; setSetOpen(true); }} icon={Sprout}>Set today's intention</FwCardCTA>
          : !rec.reflection ? <FwCardCTA accent={accent} onClick={event => { opener.current = event.currentTarget; setReflectOpen(true); }} icon={Flower2}>Reflect tonight</FwCardCTA>
          : <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: "#3f6b3f", display: "inline-flex", alignItems: "center", gap: 6 }}><Check size={15} /> Tended today</span>}
      </div>

      {setOpen && <GardenSheet opener={opener} busy={busy} onClose={() => { setSetOpen(false); setError(""); }} eyebrow="Set · plant a seed" title="What do you want to plant today?">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 12 }}>
          {INTENTION_SUGGESTIONS.map((s) => <button key={s} disabled={busy} onClick={() => plant(s, "suggestion")} style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, minHeight: 44, padding: "7px 12px", borderRadius: 999, background: T.paper, border: `1px solid ${T.paperDeep}`, color: T.inkSoft, cursor: "pointer" }}>{s}</button>)}
        </div>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} readOnly={busy} aria-label="Your intention" placeholder="…or write your own" style={{ width: "100%", boxSizing: "border-box", background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 11, padding: "11px 13px", fontFamily: SERIF, fontSize: 16, color: T.ink }} />
        {error && <p role="alert">{error}</p>}
        <button onClick={() => plant(draft, "freetext")} disabled={!draft.trim() || busy} style={{ width: "100%", marginTop: 12, background: draft.trim() ? accent : T.paperDeep, color: "#fff", border: "none", borderRadius: 12, padding: "13px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: draft.trim() ? "pointer" : "default" }}>{busy ? "Planting…" : "Plant it"}</button>
      </GardenSheet>}

      {reflectOpen && <GardenSheet opener={opener} busy={busy} onClose={() => { setReflectOpen(false); setError(""); }} eyebrow="Reflect · water it" title={`How did “${rec.text}” grow today?`}>
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Saving your reflection…</p>}
        {[["bloomed", "It bloomed", reflectionMsg.bloomed], ["half", "It half-grew", reflectionMsg.half], ["rested", "It rested", reflectionMsg.rested]].map(([val, opt, msg]) => (
          <button key={val} disabled={busy} onClick={() => reflect(val)} style={{ display: "block", width: "100%", textAlign: "left", background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "12px 14px", marginBottom: 8, cursor: "pointer" }}>
            <span style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: T.ink, display: "block" }}>{opt}</span>
            <span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>{msg}</span>
          </button>
        ))}
      </GardenSheet>}
    </FwCard>
  );
}

// ═══════════════════════════ LINE OF THE DAY (live-read) ════════════════════
// Pure render from her signals (daily-seeded); no write. (The full engine layers
// her phase/goal/intention in the app; here it rotates the soulful bank.)
export function LineOfDayLive() {
  const [open, setOpen] = useState(false);
  const lod = pickDaily(LINES_OF_DAY, "lod");
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  return (
    <FwCard accent={T.gold} Icon={Sun} eyebrow="The line of the day" flower="daffodil" snap={false} width="100%" minHeight={0} idx="lod-live" title={null} line={null}>
      <div style={{ fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: "0.06em", marginBottom: 6 }}>{today}</div>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 20, color: T.crimson, lineHeight: 1.4, margin: "0 0 10px" }}>{lod.line}</p>
      <button onClick={() => setOpen(true)} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "transparent", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.muted, padding: 0 }}>Why this line?</button>
      <QuickActionSheet open={open} onClose={() => setOpen(false)} eyebrow="Today's reading" title="Why this line?" accent={T.gold} doneLabel="Lovely" onDone={() => setOpen(false)}>
        <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.55, margin: "0 0 10px" }}>{lod.why}</p>
        <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.5 }}>Honest by design: with no real signal it's a gentle seasonal line — never a fake "big things coming." Assembled front-end from your own signals; no new function.</p>
      </QuickActionSheet>
    </FwCard>
  );
}

// ═══════════════════════════ TINY MISSION (live) ════════════════════════════
// Rides the existing HabitLogs dispatcher: completing logs habit_type=mission:<id>.
export function TinyMissionLive({ userId, garden = false }) {
  const m = pickDaily(TINY_MISSIONS, "mission");
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const dk = dayKey();

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const missionKey = `mission:${m.id}`;
  const opener = useRef(null);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    setLoading(true);
    readGardenRecords("HabitLogs", userId, { date: dk, habit_type: missionKey }, 1)
      .then(rows => {
        if (alive) {
          setDone(rows.some(row => row.completed || row.is_completed));
          setError("");
        }
      }).catch(() => { if (alive) setError("Couldn’t check today’s mission."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [userId, dk, missionKey, attempt]);

  const complete = async () => {
    if (busy || !userId) return;
    setBusy(true);
    const identity = { date: dk, habit_type: missionKey, completed: true };
    try {
      await saveGardenRecord("HabitLogs", { user_id: userId, ...identity, habit_category: "mindfulness", amount: 1, unit: "mission" }, identity);
      setError("");
      setDone(true);
      setOpen(false);
    } catch {
      setError("We couldn’t confirm your mission. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const missionText = <>
    <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.55, margin: "0 0 10px" }}>Do it now, or tick it once you have. When you do, {m.reward} — the garden notices.</p>
    {error && <p role="alert">{error}</p>}
  </>;
  return (
    <FwCard accent={m.accent} Icon={m.icon} eyebrow={`Today's tiny mission · ${m.domain}`} flower={m.flower} snap={false} width="100%" minHeight={0} idx={`tm-live-${m.id}`}
      title={done ? null : m.text}
      line={done ? null : "One small thing. Optional, always. Skip it and it's just soil resting — never a broken streak."}>
      {done && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "8px 0" }}>
          <RichBloomV2 form={m.flower} color={m.accent} accent={T.gold} size={92} animate soft idx={`tm-live-done-${m.id}`} />
          <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, color: T.inkSoft, textAlign: "center", margin: 0 }}>Done — {m.reward}. Lovely work.</p>
        </div>
      )}
      {skipped && !done && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, color: T.muted }}>No mission today, then. That's soil resting, not a streak broken — it'll keep.</p>}
      {!open && error && <p role="alert">{error} <button onClick={() => setAttempt(n => n + 1)}>Try again</button></p>}
      {loading && <p role="status">Checking today’s mission…</p>}
      {!done && !skipped && !loading && !error && (
        <div style={{ marginTop: "auto", paddingTop: 6, display: "flex", gap: 8 }}>
          <FwCardCTA accent={garden ? "#51444e" : m.accent} onClick={event => { opener.current = event.currentTarget; setOpen(true); }} icon={Check}>Do it</FwCardCTA>
          <button onClick={() => setSkipped(true)} style={{ background: "transparent", border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "0 14px", fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.muted, cursor: "pointer", whiteSpace: "nowrap" }}>Not today</button>
        </div>
      )}
      {garden ? open && <GardenSheet title={m.text} eyebrow={`Tiny mission · ${m.domain}`} busy={busy}
        onClose={() => setOpen(false)} opener={opener}>
        {missionText}
        <button onClick={complete} disabled={busy} style={{ width: "100%", background: "#51444e", color: C.surface, borderRadius: 14, padding: 12 }}>
          {busy ? "Saving…" : error ? "Try again" : "I did it"}
        </button>
      </GardenSheet> : <QuickActionSheet open={open} onClose={() => setOpen(false)} eyebrow={`Tiny mission · ${m.domain}`} title={m.text} accent={m.accent} doneLabel={busy ? "Saving…" : "I did it"} onDone={complete}>
        {missionText}
      </QuickActionSheet>}
    </FwCard>
  );
}

// ═══════════════════════════ GOALS (live) ═══════════════════════════════════
function AddGoalPopup({ open, onClose, userId, onCreated }) {
  const [title, setTitle] = useState(""); const [type, setType] = useState("short"); const [domain, setDomain] = useState(""); const [busy, setBusy] = useState(false);
  const accent = "#51444e";
  const [error, setError] = useState("");
  const save = async () => {
    if (!title.trim() || busy) return; setBusy(true);
    try {
      const g = await saveGardenRecord("Goal", { user_id: userId, title: title.trim(), type, domain, stage: type === "long" ? "sapling" : "seed", status: "active", flower: type === "long" ? "magnolia" : "sunflower", accent: type === "long" ? "#8E6E8E" : T.gold, next_action: "" }, { title: title.trim(), domain, type });
      onCreated(g); setTitle(""); setDomain(""); onClose();
    } catch { setError("We couldn’t confirm your goal. Your draft is still here."); } finally { setBusy(false); }
  };
  return (
    open && <GardenSheet busy={busy} onClose={onClose} eyebrow="A new goal" title="Plant a goal">
      <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Framed as identity, not output: “I'm becoming someone who makes things,” not “write 50,000 words.”</p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Goal" autoFocus placeholder="I'm becoming someone who…" style={{ width: "100%", boxSizing: "border-box", background: C.sunk, border: `1px solid ${C.hair}`, borderRadius: 11, padding: "11px 13px", fontFamily: SERIF, fontSize: 16, color: T.ink, outline: "none", marginBottom: 12 }} />
      <div style={{ display: "flex", gap: 7, marginBottom: 12 }}>
        {[["short", "This season (annual)"], ["long", "Life-direction (perennial)"]].map(([v, l]) => (
          <button key={v} aria-pressed={type === v} onClick={() => setType(v)} style={{ flex: 1, fontFamily: UI, fontSize: 13, fontWeight: 700, padding: "9px 10px", borderRadius: 10, background: type === v ? `${accent}1F` : C.sunk, border: `1px solid ${type === v ? accent : T.paperDeep}`, color: type === v ? accent : T.inkSoft, cursor: "pointer" }}>{l}</button>
        ))}
      </div>
      <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: accent, marginBottom: 8 }}>Which part of life?</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 14 }}>
        {DOMAINS.map((d) => <button key={d} aria-pressed={domain === d} onClick={() => setDomain(d)} style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "6px 11px", borderRadius: 999, background: domain === d ? `${accent}1F` : C.sunk, border: `1px solid ${domain === d ? accent : T.paperDeep}`, color: domain === d ? accent : T.inkSoft, cursor: "pointer" }}>{d}</button>)}
      </div>
      {error && <p role="alert">{error}</p>}
      <button onClick={save} disabled={!title.trim() || busy} style={{ width: "100%", background: title.trim() ? accent : T.paperDeep, color: "#fff", border: "none", borderRadius: 12, padding: "13px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: title.trim() ? "pointer" : "default" }}>{busy ? "Planting…" : "Plant it"}</button>
    </GardenSheet>
  );
}

export function GoalsLive({ userId, goals, setGoals }) {
  const [addOpen, setAddOpen] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const tend = async g => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await checkGardenOwner(userId);
      const update = { progress_note: "tended just now" };
      const saved = await withTimeout(base44.entities.Goal.update(g.id, update), 6000, "Goal");
      const confirmed = saved?.id === g.id && saved.user_id === userId && saved.progress_note === update.progress_note
        ? saved : (await readGardenRecords("Goal", userId, { id: g.id }, 1))[0];
      if (confirmed?.progress_note !== update.progress_note) throw new Error("Unconfirmed");
      await checkGardenOwner(userId);
      setGoals(gs => gs.map(x => x.id === g.id ? { ...x, ...confirmed } : x));
    } catch {
      setError(g.id);
    } finally {
      setSaving(false);
    }
  };
  const items = [...(goals || []), { _add: true }];
  return (
    <>
      <FwCardRow label="What you're growing — goals" Icon={Flower2} accent={T.gold} items={items}
        render={(g) => g._add
          ? <FwCard key="add-goal" accent={T.gold} Icon={Plus} eyebrow="A new goal" flower="primrose" title="Plant a goal"
              line="“I'm becoming someone who…” — a perennial for life-direction, or an annual for this season." idx="add-goal"
              action={<FwCardCTA accent={T.gold} onClick={() => setAddOpen(true)} icon={Plus}>Add a goal</FwCardCTA>} />
          : <FwCard key={g.id} accent={g.accent || T.gold} Icon={g.type === "long" ? TreePine : Flower2}
              eyebrow={`${g.type === "long" ? "Long-term · a perennial" : "This season · an annual"}${g.domain ? " · " + g.domain : ""}`} flower={g.flower || "sunflower"} title={g.title} line={null} idx={`goal-${g.id}`}
              action={<FwCardCTA accent={g.accent || T.gold} onClick={() => tend(g)} icon={Check}>{g.next_action ? `Tend: ${g.next_action}` : "Tend this"}</FwCardCTA>}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "2px 0 10px" }}>
                <GardenArt width={56} height={Math.round(56 * 1.05)}><GrowGlyph stage={g.stage || "seed"} size={56} flower={g.flower || "sunflower"} accent={g.accent || T.gold} color={T.sage} /></GardenArt>
                <div>
                  <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: g.accent || T.gold }}>{STAGE_LABEL[g.stage] || "Seed"}</div>
                  <div style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft }}>{g.progress_note || "newly planted"}</div>
                  {error === g.id && <p role="alert">Couldn’t confirm. Try again.</p>}
                </div>
              </div>
            </FwCard>} />
      <AddGoalPopup open={addOpen} onClose={() => setAddOpen(false)} userId={userId} onCreated={(g) => setGoals(gs => [g, ...gs.filter(item => item.id !== g.id)])} />
    </>
  );
}

// ═══════════════════════════ BUCKET LIST (live) ═════════════════════════════
function AddBucketPopup({ open, onClose, userId, onCreated }) {
  const [title, setTitle] = useState(""); const [why, setWhy] = useState(""); const [domain, setDomain] = useState(""); const [busy, setBusy] = useState(false);
  const accent = "#51444e";
  const [error, setError] = useState("");
  const save = async () => {
    if (!title.trim() || busy) return; setBusy(true);
    try { const b = await saveGardenRecord("BucketItem", { user_id: userId, title: title.trim(), why: why.trim(), domain, stage: "seed", status: "dreaming", steps: [], flower: "marigold", accent: "#E08A6A" }, { title: title.trim(), domain, why: why.trim() }); onCreated(b); setTitle(""); setWhy(""); setDomain(""); onClose(); }
    catch { setError("We couldn’t confirm your quest. Your draft is still here."); } finally { setBusy(false); }
  };
  return (
    open && <GardenSheet busy={busy} onClose={onClose} eyebrow="A new quest" title="Add a big-life mission">
      <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Dream big and specific — “Go to Spain.” A tree, not a to-do: it grows across seasons, no deadline, no guilt.</p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Quest" autoFocus placeholder="One day, I want to…" style={{ width: "100%", boxSizing: "border-box", background: C.sunk, border: `1px solid ${C.hair}`, borderRadius: 11, padding: "11px 13px", fontFamily: SERIF, fontSize: 16, color: T.ink, outline: "none", marginBottom: 10 }} />
      <input value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Why it matters" placeholder="why it matters (optional)" style={{ width: "100%", boxSizing: "border-box", background: C.sunk, border: `1px solid ${C.hair}`, borderRadius: 11, padding: "11px 13px", fontFamily: SERIF, fontSize: 16, color: T.ink, outline: "none", marginBottom: 12 }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 14 }}>
        {DOMAINS.map((d) => <button key={d} aria-pressed={domain === d} onClick={() => setDomain(d)} style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "6px 11px", borderRadius: 999, background: domain === d ? `${accent}1F` : C.sunk, border: `1px solid ${domain === d ? accent : T.paperDeep}`, color: domain === d ? accent : T.inkSoft, cursor: "pointer" }}>{d}</button>)}
      </div>
      {error && <p role="alert">{error}</p>}
      <button onClick={save} disabled={!title.trim() || busy} style={{ width: "100%", background: title.trim() ? accent : T.paperDeep, color: "#fff", border: "none", borderRadius: 12, padding: "13px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: title.trim() ? "pointer" : "default" }}>{busy ? "Planting…" : "Plant the tree"}</button>
    </GardenSheet>
  );
}

export function BucketLive({ userId, items, setItems }) {
  const [addOpen, setAddOpen] = useState(false);
  const [openId, setOpenId] = useState(null);
  const rows = [...(items || []), { _add: true }];
  return (
    <>
      <FwCardRow label="Big-life missions — your bucket list" Icon={MapPin} accent="#E08A6A" items={rows}
        render={(b) => b._add
          ? <FwCard key="add-bucket" accent="#E08A6A" Icon={Plus} eyebrow="A new quest" flower="marigold" title="Add a big-life mission"
              line="“Go to Spain.” “Learn one whole song.” A tree, not a to-do — long-horizon, no deadline." idx="add-bucket"
              action={<FwCardCTA accent="#E08A6A" onClick={() => setAddOpen(true)} icon={Plus}>Add a quest</FwCardCTA>} />
          : <FwCard key={b.id} accent={b.accent || "#E08A6A"} Icon={MapPin} eyebrow={`Bucket list${b.domain ? " · " + b.domain : ""}`} flower={b.flower || "marigold"} title={b.title} line={b.why || null} idx={`bucket-${b.id}`}
              action={<FwCardCTA accent={b.accent || "#E08A6A"} onClick={() => setOpenId(b.id)} icon={Compass}>See the path</FwCardCTA>}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "2px 0 10px" }}>
                <GardenArt width={58} height={Math.round(58 * 1.05)}><GrowGlyph stage={b.stage || "seed"} size={58} flower={b.flower || "marigold"} accent={b.accent || "#E08A6A"} color="#8FAF8F" /></GardenArt>
                <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: b.accent || "#E08A6A" }}>{STAGE_LABEL[b.stage] || "Seed"}</div>
              </div>
              {openId === b.id && <GardenSheet onClose={() => setOpenId(null)} eyebrow={`Bucket list${b.domain ? " · " + b.domain : ""}`} title={b.title}>
                <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.55, margin: "0 0 12px" }}>{b.why || "A big mission is a tree, not a to-do — it grows across seasons, and each small step is a bud on the way up."}</p>
                {(b.steps && b.steps.length > 0) && <>
                  <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: b.accent || "#E08A6A", marginBottom: 8 }}>The little steps</div>
                  {b.steps.map((s, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: C.sunk, border: `1px solid ${C.hair}`, borderRadius: 11, padding: "10px 12px", marginBottom: 7 }}><span style={{ width: 22, height: 22, borderRadius: 999, background: `${b.accent || "#E08A6A"}22`, color: b.accent || "#E08A6A", display: "grid", placeItems: "center", fontFamily: UI, fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{i + 1}</span><span style={{ fontFamily: SERIF, fontSize: 16, color: T.ink }}>{s.text || s}</span></div>)}
                </>}
                <button style={{ width: "100%", background: "#51444e", color: C.surface, borderRadius: 14 }} onClick={() => setOpenId(null)}>Keep tending</button>
              </GardenSheet>}
            </FwCard>} />
      <AddBucketPopup open={addOpen} onClose={() => setAddOpen(false)} userId={userId} onCreated={(b) => setItems(items => [b, ...items.filter(item => item.id !== b.id)])} />
    </>
  );
}

// ═══════════════════════════ GARDEN GROWTH SECTION ══════════════════════════
// The flagship live view — appended BELOW the NurtureGarden companion (additive;
// the companion is untouched). Goals + bucket list as living flora; a tiny mission
// that waters the garden; the stage-legend key.
export function GardenGrowth({ ownerId }) {
  return ownerId ? <GrowthSection key={ownerId} id={ownerId} ready /> : <StandaloneGrowth />;
}

function StandaloneGrowth() {
  const { id, ready } = useMe();
  return <GrowthSection key={id} id={id} ready={ready} />;
}

function GrowthSection({ id, ready }) {
  const [goals, setGoals] = useState([]);
  const [bucket, setBucket] = useState([]);
  const [failed, setFailed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) {
      if (ready) setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    checkGardenOwner(id).then(() => {
      if (!alive) return [];
      return Promise.allSettled([
        readGardenRecords("Goal", id),
        readGardenRecords("BucketItem", id),
      ]);
    }).then(async ([goalsResult, bucketResult]) => {
      if (!alive) return;
      await checkGardenOwner(id);
      if (!alive) return;
      if (goalsResult.status === "fulfilled") setGoals(goalsResult.value);
      if (bucketResult.status === "fulfilled") setBucket(bucketResult.value);
      setFailed([goalsResult.status === "rejected" && "goals", bucketResult.status === "rejected" && "quests"].filter(Boolean));
      setLoading(false);
    }).catch(() => {
      if (!alive) return;
      setGoals([]);
      setBucket([]);
      setFailed(["account"]);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [id, ready, attempt]);

  return (
    <div style={{ marginTop: 30 }}>
      <GrowthStyles />
      <div style={{ textAlign: "center", marginBottom: 4 }}>
        <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase", color: T.gold }}>Your whole life, growing</div>
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, color: T.muted, margin: "6px auto 0", maxWidth: 360, lineHeight: 1.5 }}>Intentions are seeds, short goals bloom, long goals and big-life quests grow into trees. The stage is the meaning — and rest is a season, never a failure.</p>
      </div>
      <StageLegend Art={GardenArt} />
      {loading && <p role="status">Opening your goals and quests…</p>}
      {failed.length > 0 && <div role="alert">Couldn’t load your {failed.join(" and ")}. <button disabled={loading} onClick={() => setAttempt(n => n + 1)}>Try again</button></div>}
      {!loading && id && !failed.includes("account") && !failed.includes("goals") && <GoalsLive userId={id} goals={goals} setGoals={setGoals} />}
      {!loading && id && !failed.includes("account") && !failed.includes("quests") && <BucketLive userId={id} items={bucket} setItems={setBucket} />}
      <div style={{ maxWidth: 600, margin: "8px auto 0", padding: "0 16px" }}>
        {!loading && id && !failed.includes("account") && <TinyMissionLive userId={id} garden />}
        <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.5, marginTop: 10, textAlign: "center" }}>Each kept intention, goal step and finished mission feeds this garden — the companion above grows from all of it. {ready && !id ? "Sign in to grow your own." : ""}</p>
      </div>
    </div>
  );
}

// ═══════════════════════════ DAY OFF (live-save) ════════════════════════════
// Solo day-off picks (Lifestyle "A day for you"). "Save it for the day" creates a
// PersonalTask (existing entity) so it lands in her planner — a real persisted write.
export function DayOffLive({ userId, wide = false }) {
  const day = dayKey();
  return <DayOffCard key={JSON.stringify([userId, day])} userId={userId} wide={wide} day={day} />;
}

function DayOffCard({ userId, wide, day }) {
  const [i, setI] = useState(daySeed("dayoff") % DAYOFF_ACTIVITIES.length);
  const [saved, setSaved] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scope = useDailyScope();
  const a = DAYOFF_ACTIVITIES[i];
  const save = async () => {
    if (busy || !userId) return;
    setBusy(true);
    setError("");
    try {
      await createDailyRecord("PersonalTasks", userId, {
        date: day, title: `A day for you: ${a.title}`, category: "personal",
      }, { completed: false, notes: a.why }, scope);
      if (scope.mounted.current) setSaved(previous => new Set(previous).add(a.id));
    } catch {
      if (scope.mounted.current) setError("We couldn’t confirm your plan. Try again.");
    } finally { if (scope.mounted.current) setBusy(false); }
  };
  return (
    <FwCard accent={a.accent} Icon={Sun} eyebrow={`A day for you · ${a.kind}`} flower={a.flower} idx={`do-live-${a.id}`}
      {...(wide ? { snap: false, width: "100%", minHeight: 0 } : {})}
      title={a.title} line={a.why}
      action={<>
        {!userId ? <p role="status">Sign in to save this plan.</p> : saved.has(a.id)
          ? <span role="status" style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: "#3f6b3f", display: "inline-flex", alignItems: "center", gap: 6 }}><Check size={15} /> Saved for the day</span>
          : <FwCardCTA accent={a.accent} onClick={save} icon={Heart}>{busy ? "Saving…" : error ? "Try again" : "Save it for the day"}</FwCardCTA>}
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={busy} style={{ minHeight: 44, color: T.inkSoft, fontWeight: 600 }}
          onClick={() => { setI((i + 1) % DAYOFF_ACTIVITIES.length); setError(""); }}>Show me another</button>
      </>} />
  );
}

// ═══════════════════════════ RESONANCE (Tier 0, read-only) ══════════════════
export function ResonanceLive({ wide = false }) {
  const r = pickDaily(RESONANCE, "resonance");
  return (
    <FwCard accent="#8FAF8F" Icon={Heart} eyebrow="Someone like you" flower="clover" idx="reso-live"
      {...(wide ? { snap: false, width: "100%", minHeight: 0 } : {})}
      title={r.line} line={r.sub}
      action={<span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>Anonymous · no contact · just company</span>} />
  );
}

// ═══════════════════════════ TODAY GROWTH STRIP ═════════════════════════════
// Additive surfacing for the live Today page: the daily loop in one block.
export function TodayGrowth() {
  const { id } = useMe();
  return (
    <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      <GrowthStyles />
      <IntentionLive userId={id} />
      <LineOfDayLive />
      <TinyMissionLive userId={id} />
      <DayOffLive userId={id} wide />
      <ResonanceLive wide />
    </div>
  );
}
