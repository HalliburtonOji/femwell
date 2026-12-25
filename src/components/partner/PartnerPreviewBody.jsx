import { Heart, Moon, Calendar, Sparkles } from "lucide-react";

import { C as clean, CLEAN_SHADOW, PHASE_CLEAN } from "@/components/brand/cleanTokens";

const C = {
  cream: clean.ground,
  paperHi: clean.surface,
  espresso: clean.ink,
  espressoDk: clean.ink,
  muted: clean.slate,
  sage: "#517457",
  blush: clean.crimson,
  border: clean.hair,
};

const PHASE_COLORS = {
  ...PHASE_CLEAN,
  ovulatory: "#806634",
  perimenopause: "#93566F",
  menopause: "#806634",
  "post-menopause": "#517457",
  unknown: clean.slate,
};

const PHASE_BLURBS = {
  menstrual:
    "Her period is here. Energy is naturally lower, and rest is what helps most. Be gentle.",
  follicular:
    "Energy is building back. She may feel more outgoing, optimistic, and up for plans.",
  ovulatory:
    "She's at her social peak — confident, expressive, often most physically energetic.",
  luteal:
    "The lead-up to her period. Emotions and energy can dip. Patience and quiet matter more here.",
  perimenopause:
    "Hormones are fluctuating. Symptoms come and go unpredictably — patience and listening go a long way.",
  menopause:
    "Periods have stopped. Sleep, mood, and temperature can shift on their own timeline. Steady support helps.",
  "post-menopause":
    "Many symptoms ease, but bone, heart, and sleep still need attention. Steady, ongoing support.",
  unknown:
    "Every body is different. Ask, listen, and follow her lead.",
};

const PHASE_LABEL = {
  menstrual:        "Menstrual phase",
  follicular:       "Follicular phase",
  ovulatory:        "Ovulatory phase",
  luteal:           "Luteal phase",
  perimenopause:    "Perimenopause",
  menopause:        "Menopause",
  "post-menopause": "Post-menopause",
  unknown:          "Today",
};

const SUPPORT_TIPS = {
  menstrual: [
    "Rest is what helps most — encourage it without making it a thing.",
    "Hot water bottle, warm tea, the comfort food she likes. Small + warm.",
    "Don't take quiet moods personally — they pass.",
  ],
  follicular: [
    "Plan the date, the walk, the thing — her energy is up for it.",
    "Great window for trying something new together.",
    "Match her enthusiasm. She wants to be met where she is.",
  ],
  ovulatory: [
    "She's at her social peak — be present, ask about her day.",
    "Confidence is high — celebrate her wins, big or small.",
    "Physical affection lands especially well this week.",
  ],
  luteal: [
    "She may need more quiet time — don't take it personally.",
    "Ask what kind of support she needs rather than assuming.",
    "Small gestures like a cup of tea can mean a lot right now.",
  ],
  perimenopause: [
    "Hot flashes are involuntary — don't joke about them. Just offer water.",
    "Sleep disruptions can make mornings hard. Patience over coffee.",
    "Brain fog is real. Repeating yourself kindly costs you nothing.",
  ],
  menopause: [
    "Temperature swings aren't drama — keep the bedroom cool.",
    "Mood shifts can be hormonal, not relational. Don't escalate.",
    "Affection without expectation matters most right now.",
  ],
  "post-menopause": [
    "Bone health matters — invite her on walks, lift things together.",
    "Sleep is still a thing. Protect her wind-down time.",
    "She's not broken — this is a new chapter, not a problem.",
  ],
  unknown: [
    "Ask how she's feeling today — and listen.",
    "Small acts of care matter more than grand gestures.",
    "Patience is the strongest love language.",
  ],
};

const MOOD_LABEL = {
  1: "very low",
  2: "low",
  3: "okay",
  4: "good",
  5: "bright",
};

const ENERGY_LABEL = {
  1: "very low",
  2: "low",
  3: "steady",
  4: "lively",
  5: "peak",
};

// The caller verifies the owner, link and enabled fields before passing a snapshot.
export default function PartnerPreviewBody({ settings, phase, mood, energy }) {
  const phaseKey = settings.show_phase && Object.hasOwn(PHASE_LABEL, phase) ? phase : "unknown";
  const phaseColor = PHASE_COLORS[phaseKey] || PHASE_COLORS.unknown;
  const phaseLabel = PHASE_LABEL[phaseKey] || PHASE_LABEL.unknown;
  const phaseBlurb = PHASE_BLURBS[phaseKey] || PHASE_BLURBS.unknown;
  const tips = SUPPORT_TIPS[phaseKey] || SUPPORT_TIPS.unknown;

  const moodLabel = Number.isInteger(mood) ? MOOD_LABEL[mood] : null;
  const energyLabel = Number.isInteger(energy) ? ENERGY_LABEL[energy] : null;

  const show = {
    mood_energy: settings.show_mood_energy === true,
    phase: settings.show_phase === true,
    tips: settings.show_tips === true,
  };

  return (
    <div style={{
      background: C.cream, color: C.espresso,
      padding: "20px 18px 32px",
      maxWidth: 560, margin: "0 auto",
    }}>
      <header style={{ textAlign: "center", marginBottom: 22 }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, color: C.blush, marginBottom: 6 }}>
          <Heart size={16} />
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", color: C.muted }}>
            FemWell · Partner View
          </span>
        </div>
        <h2 style={{
          margin: 0, fontSize: 22, fontWeight: 600,
          color: C.espressoDk,
          lineHeight: 1.18,
        }}>A little about today</h2>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
          A snapshot of what she’s chosen to share.
        </p>
      </header>

      {!show.mood_energy && !show.phase && !show.tips && <p className="text-center">Nothing is shared here right now.</p>}

      {/* Card 1 — Today's mood */}
      {show.mood_energy && (
        <article style={card}>
          <header style={cardHeader(C.blush)}>
            <span style={iconChip(C.blush)}><Moon size={16} /></span>
            <p style={cardTitle}>How she's feeling</p>
          </header>
          {moodLabel || energyLabel ? (
            <>
              {moodLabel && (
                <p style={cardBody}>
                  Today she's feeling <strong style={{ color: C.espressoDk }}>{moodLabel}</strong>.
                </p>
              )}
              {energyLabel && (
                <p style={{ ...cardBody, margin: "6px 0 0" }}>
                  Energy is <strong style={{ color: C.espressoDk }}>{energyLabel}</strong>.
                </p>
              )}
            </>
          ) : (
            <p style={cardBody}>No mood or energy shared for today.</p>
          )}
        </article>
      )}

      {/* Card 2 — Phase / life stage */}
      {show.phase && (
        <article style={card}>
          <header style={cardHeader(phaseColor)}>
            <span style={iconChip(phaseColor)}><Calendar size={16} /></span>
            <p style={cardTitle}>Where she is right now</p>
          </header>
          <div style={{
            display: "inline-block",
            padding: "4px 10px", borderRadius: 999,
            background: phaseColor + "22",
            color: C.espresso,
            fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase",
            marginBottom: 8,
          }}>{phaseLabel}</div>
          <p style={cardBody}>{phaseBlurb}</p>
        </article>
      )}

      {/* Card 3 — Support tips */}
      {show.tips && (
        <article style={card}>
          <header style={cardHeader(C.sage)}>
            <span style={iconChip(C.sage)}><Sparkles size={16} /></span>
            <p style={cardTitle}>Ways to show up</p>
          </header>
          <ul style={{ margin: 0, padding: "0 0 0 18px", color: C.espresso, fontSize: 14, lineHeight: 1.55 }}>
            {tips.map((t, i) => (<li key={i} style={{ marginBottom: 6 }}>{t}</li>))}
          </ul>
        </article>
      )}

      <footer style={{
        textAlign: "center", marginTop: 22, padding: "0 12px",
        color: C.muted, fontSize: 11.5, lineHeight: 1.55,
      }}>
        FemWell helps women track their health across every life stage.
        Learn more at <span style={{ color: C.espresso, fontWeight: 600 }}>femwells.com</span>.
        <br />
        <span style={{ fontStyle: "italic" }}>Not medical advice — for understanding only.</span>
      </footer>
    </div>
  );
}

const card = {
  background: C.paperHi,
  boxShadow: CLEAN_SHADOW,
  border: `1px solid ${C.border}`,
  borderRadius: 18,
  padding: "16px 16px 14px",
  margin: "0 0 12px",
};
function cardHeader(accent) {
  return {
    display: "flex", alignItems: "center", gap: 10,
    marginBottom: 10,
    borderLeft: `3px solid ${accent}`,
    paddingLeft: 8, marginLeft: -8,
  };
}
function iconChip(accent) {
  return {
    width: 30, height: 30, borderRadius: 10,
    background: accent + "22",
    color: C.espresso,
    display: "inline-flex", alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  };
}
const cardTitle = {
  margin: 0,
  fontSize: 15, fontWeight: 600,
  color: C.espressoDk,
};
const cardBody = {
  margin: 0, fontSize: 14, color: C.espresso, lineHeight: 1.55,
};
