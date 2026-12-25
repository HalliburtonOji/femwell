import GardenArt from "@/components/garden-elite/GardenArt";
// BloomprintCard — her PERSONAL FLORA IDENTITY, shown on her own pages (Profile · Garden).
// Self-contained: loads its own data (companion + milestones + chapters + tier) so a surface
// only drops it in. Shows her SIGNATURE (her flower × her fingerprint colourway, carrying a
// meaning), her earned shelf (rare blooms + seasons kept), and the 3-tier disclosure control
// that persists via the existing meadow opt-in (CompanionShare) — veiled by default. NO new
// entity. Reversible + additive; nothing private ever shown.
import { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { T, SERIF, UI, Heart } from "@/components/journal/Editorial";
import { OXBLOOD } from "@/components/brand/SliderKit";
import { RichBloomV2 } from "@/components/brand/flora";
import { Star, Sprout, EyeOff, Flower2, User as UserIcon } from "lucide-react";
import { getCompanion, loadCompanionState } from "@/components/nurture/companion";
import { bloomprintSignature, TIER_LABEL, TIER_SUB } from "@/components/nurture/bloomprint";
import { localMilestones, loadMilestones } from "@/components/nurture/milestones";
import { loadGardenChapters, currentChapterKey, seasonOf } from "@/components/nurture/garden";
import { loadShareTier, optIntoSharedGarden, optOutOfSharedGarden } from "@/components/nurture/companionShare";

const SCRIPT = '"Ephesis","Pinyon Script",cursive';
// RichBloomV2 renders lush heads; map the 2 companion forms it doesn't support (keeps meaning).
const LUSH = { foxglove: "cosmos", fern: "camellia" };
const lush = (k) => LUSH[k] || k || "peony";

// a one-line signature caption for compact surfaces (Today's "Your garden" card).
export function BloomprintLine({ userId: userIdProp = null }) {
  const [id, setId] = useState(userIdProp);
  useEffect(() => {
    if (userIdProp) return;
    let alive = true;
    base44.auth.me().then((me) => { if (alive && me?.id) setId(me.id); }).catch(() => {});
    return () => { alive = false; };
  }, [userIdProp]);
  if (!id) return null;
  const s = bloomprintSignature(id);
  return (
    <span style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontStyle: "italic", fontSize: 13, color: s.cw.accent }}>
      {s.cw.label} {s.formName.toLowerCase()} · {s.cw.meaning}
    </span>
  );
}

export default function BloomprintCard({ userId: userIdProp = null, garden = null }) {
  const [userId, setUserId] = useState(userIdProp);
  const [localCompanion, setCompanion] = useState(null);
  const [localRareCount, setRareCount] = useState(0);
  const [localSeasons, setSeasons] = useState(0);
  const [localTier, setLocalTier] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const companion = garden ? garden.companion : localCompanion;
  const rareCount = garden ? garden.milestones.length : localRareCount;
  const seasons = garden ? garden.chapters.length : localSeasons;
  const tier = garden ? garden.tier : localTier;
  const setTier = garden ? garden.setTier : setLocalTier;
  const owner = garden?.user?.id || userId;
  const managed = Boolean(garden);
  useEffect(() => {
    if (managed) return;
    let alive = true;
    setLocalTier(null);
    setError("");
    (async () => {
      let id = userIdProp;
      if (!id) { const me = await base44.auth.me().catch(() => null); id = me?.id || null; }
      if (!id || !alive) return;
      setUserId(id);
      loadShareTier(id).then(value => { if (alive) setLocalTier(value); })
        .catch(() => { if (alive) setError("Sharing status unavailable."); });
      await loadCompanionState(id).catch(() => {});
      if (!alive) return;
      setCompanion(getCompanion(id));
      setRareCount(localMilestones(id).length);
      loadMilestones(id).then(() => { if (alive) setRareCount(localMilestones(id).length); }).catch(() => {});
      loadGardenChapters(id).then(ch => { if (alive) setSeasons(ch.length); }).catch(() => {});
    })();
    return () => { alive = false; };
  }, [userIdProp, managed]);

  const sig = bloomprintSignature(owner);
  const cw = sig.cw;
  const name = companion?.name || sig.name || `${cw.label} ${sig.formName}`;

  const setTierP = async selected => {
    if (!owner || busy) return;
    setBusy(true);
    setError("");
    const snap = { form_key: sig.form, stage_key: "blooming", accent: companion?.accent || cw.petal,
      season: seasonOf(currentChapterKey()), display_name: companion?.name || "" };
    try {
      const confirmed = selected === "veiled" ? await optOutOfSharedGarden(owner)
        : await optIntoSharedGarden(owner, snap, selected === "named");
      setTier(confirmed);
    } catch {
      setError("We couldn’t confirm that sharing choice.");
      setTier(null);
    } finally {
      setBusy(false);
    }
  };
  const refreshTier = async () => {
    if (!owner || busy) return;
    setBusy(true);
    try {
      setTier(await loadShareTier(owner));
      setError("");
    } catch {
      setError("Sharing status unavailable.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.hair}`, borderLeft: `4px solid ${cw.petal}`, borderRadius: 18, padding: "16px 15px", boxShadow: CLEAN_SHADOW, position: "relative", overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <span style={{ position: "relative", width: 84, height: 84, borderRadius: "50%", display: "grid", placeItems: "center", flexShrink: 0, background: `radial-gradient(circle, ${cw.petal}22 0%, ${cw.petal}0C 55%, transparent 72%)`, border: `1px solid ${cw.petal}55` }}>
          <GardenArt width={76} height={80}><RichBloomV2 form={lush(sig.form)} color={cw.petal} color2={cw.tip} accent={cw.accent} size={76} soft={false} headOnly animate={!garden} openness={0.95} idx="bpcard" /></GardenArt>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 800, letterSpacing: ".14em", textTransform: "uppercase", color: "#51444e", display: "flex", alignItems: "center", gap: 6 }}><Heart size={11} /> Your Bloomprint</div>
          <div style={{ fontFamily: SCRIPT, fontSize: 34, lineHeight: 1.05, color: OXBLOOD, margin: "1px 0 1px" }}>{name}</div>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, lineHeight: 1.35 }}>{sig.formName} · {cw.label.toLowerCase()} for <b style={{ color: cw.accent, fontStyle: "normal" }}>{cw.meaning}</b></div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 7 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.inkSoft }}><Star size={13} color={T.gold} fill={T.gold} /> {rareCount} rare {rareCount === 1 ? "bloom" : "blooms"}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.inkSoft }}><Sprout size={13} color={T.sage} /> {seasons} {seasons === 1 ? "season" : "seasons"} kept</span>
          </div>
        </div>
      </div>

      {/* 3-tier disclosure control — veiled by default; persists via the meadow opt-in */}
      <div style={{ marginTop: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
          {[
            { k: "veiled", Icon: EyeOff },
            { k: "my-flower", Icon: Flower2 },
            { k: "named", Icon: UserIcon },
          ].map((t) => {
            const on = tier === t.k;
            return (
              <button key={t.k} aria-pressed={on} disabled={busy || !tier} onClick={() => setTierP(t.k)} style={{ flex: "1 1 94px", minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 6px", borderRadius: 12, cursor: "pointer", background: on ? "#51444e" : C.sunk, border: `1px solid ${on ? cw.petal : T.paperDeep}`, boxShadow: on ? `0 0 0 1px ${cw.petal}` : "none", fontFamily: UI, fontSize: 12, fontWeight: 700, color: on ? C.surface : C.ink }}>
                <t.Icon size={13} /> {TIER_LABEL[t.k]}
              </button>
            );
          })}
        </div>
        <div style={{ fontFamily: SERIF, fontSize: 12.5, color: T.inkSoft, lineHeight: 1.4, marginTop: 8 }} role="status">{busy ? "Checking your sharing choice…" : tier ? TIER_SUB[tier] : "Sharing status unavailable."}</div>
        {(error || !tier) && <p role="alert" style={{ font: "500 14px/1.5 system-ui", color: C.ink }}>
          {error} <button disabled={busy} onClick={refreshTier} style={{ minHeight: 44 }}>Try again</button>
        </p>}
      </div>
    </div>
  );
}
