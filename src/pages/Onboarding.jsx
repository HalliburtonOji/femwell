import { useState, useEffect, useRef } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { loadOnboarding, saveOnboarding } from "../components/onboarding/onboardingSave";
import GuideVoiceMode from "../components/guide/GuideVoiceMode";
import { hasAiConsent } from "@/utils/consent";
import { settingsAccount } from "@/components/profile/profileData";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import CycleBasicsStep from "../components/onboarding/CycleBasicsStep";

const GOALS = [
  { id: "calm",             label: "Calm"             },
  { id: "sleep",            label: "Sleep"            },
  { id: "energy",           label: "Energy"           },
  { id: "fitness",          label: "Fitness"          },
  { id: "nutrition",        label: "Nutrition"        },
  { id: "hormone_support",  label: "Hormone support"  },
  { id: "relationships",    label: "Relationships"    },
  { id: "confidence",       label: "Confidence"       },
];

const INTERESTS = [
  "Womens Health", "Relationships", "Career & Money", "Beauty",
  "Fitness", "Food", "Mental Wellness", "Culture", "Parenting",
  "Sex Education", "Menopause", "PCOS", "PMS",
];

const TONES = [
  { id: "gentle",   label: "Gentle",       description: "Soft, warm, and encouraging"    },
  { id: "straight", label: "Straight talk", description: "Clear, practical, and direct"   },
  { id: "minimal",  label: "Minimal",       description: "Short, calm, and to the point"  },
];

const BODY_GOALS = [
  { id: "",                label: "Skip for now"     },
  { id: "fat_loss",        label: "Fat loss"         },
  { id: "tone",            label: "Tone"             },
  { id: "energy",          label: "More energy"      },
  { id: "hormone_support", label: "Hormone support"  },
  { id: "postpartum",      label: "Postpartum"       },
  { id: "menopause",       label: "Menopause"        },
];

const STEPS = ["welcome", "cycle_basics", "display_name", "goals", "location", "interests", "preferences", "life_stage", "conditions", "setup", "skin_profile", "assistant_intro", "done"];

// Re-enable the invitation after the Realtime model and WebRTC session contract migrate together.
const GUIDE_VOICE_AVAILABLE = false;

// Sprint 5 BUILD 5 — conditions multi-select. Keys match plannerAdapter
// CONDITION_OVERRIDES where present; unknown keys fall through the 'other'
// no-op so persistence works without crashing.
const CONDITION_OPTIONS = [
  { key: "pcos",                label: "PCOS" },
  { key: "endo",                label: "Endometriosis" },
  { key: "fibroids",            label: "Fibroids" },
  { key: "thyroid",             label: "Thyroid disorder" },
  { key: "pmdd",                label: "PMDD" },
  { key: "diabetes",            label: "Diabetes" },
  { key: "hypertension",        label: "Hypertension" },
  { key: "anxiety-depression",  label: "Anxiety / Depression" },
];
const NONE_KEY = "none";
const SUPPORTED_STAGES = ["none", "pregnancy", "menopause", "ttc"];
const CYCLE_FIELDS = ["birthday", "last_period_start_date", "cycle_avg_length", "period_length"];

const PREG_FOCUSES = ["Sleep", "Nausea", "Movement", "Nutrition", "Birth prep", "Calm", "Pelvic health"];
const MENO_FOCUSES = ["Sleep", "Hot flashes", "Mood", "Energy", "Brain fog", "Joint comfort", "Weight balance"];

const SKIN_TYPES = [
  { value: "dry",         label: "Dry",         desc: "Feels tight, rough, or flaky"           },
  { value: "oily",        label: "Oily",         desc: "Shiny, large pores, prone to breakouts" },
  { value: "combination", label: "Combination",  desc: "Oily T-zone, drier cheeks"              },
  { value: "normal",      label: "Normal",       desc: "Balanced, rarely reactive"              },
  { value: "sensitive",   label: "Sensitive",    desc: "Easily irritated or reactive"           },
];

const sLabel = {
  fontSize: "0.6rem", fontWeight: 600, textTransform: "uppercase",
  letterSpacing: "0.12em", color: "var(--mauve)",
  };

const card = {
  backgroundColor: "var(--surface)", border: "1px solid var(--border)",
  borderRadius: "20px", boxShadow: "var(--shadow-sm)",
};

export default function Onboarding() {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const modes = new URLSearchParams(location.search).getAll("mode");
  const mode = modes.length === 1 ? modes[0] : "";
  if (!["signup", "redo"].includes(mode)) return <Navigate to="/Today" replace />;
  if (!isAuthenticated || !user?.id) return <p role="status">Sign in to set up FemWell.</p>;
  return <OnboardingStart key={user.id + mode} owner={user.id} mode={mode} />;
}

function OnboardingStart({ owner, mode }) {
  const [initial, setInitial] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadOnboarding(owner).then(data => {
      if (active) setInitial(data);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [owner, attempt]);
  if (!initial) return (
    <div style={CLEAN_BG} className="min-h-screen flex flex-col items-center justify-center gap-4 px-6">
      {error ? <>
        <p role="alert">We couldn’t check your profile. Please try again.</p>
        <button className="btn-primary min-h-11" onClick={() => { setError(false); setAttempt(n => n + 1); }}>Try again</button>
      </> : <p role="status">Checking your profile…</p>}
    </div>
  );
  if (mode === "signup" && initial.profile?.onboarding_complete) return <Navigate to="/Today" replace />;
  return <OnboardingFlow owner={owner} initial={initial} />;
}

function OnboardingFlow({ owner, initial }) {
  const navigate = useNavigate();
  const location = useLocation();
  const session = useRef(Date.now());
  const step = location.state?.session === session.current ? location.state.onboardingStep : 0;
  const current = STEPS[step];
  const profile = useRef(initial.profile);
  const original = initial.profile || {};
  const details = initial.details || {};
  const [goals, setGoals] = useState(Array.isArray(original.goals) ? original.goals : []);
  const [interests, setInterests] = useState(Array.isArray(original.followed_categories) ? original.followed_categories : []);
  const [tone, setTone] = useState(original.tone_preference || "gentle");
  const [notificationTime, setNotificationTime] = useState("morning");
  const [hydrationTarget, setHydrationTarget] = useState(original.hydration_target_ml || 2000);
  const [bodyGoal, setBodyGoal] = useState("");
  const [cycleTrackingEnabled, setCycleTrackingEnabled] = useState(
    Array.isArray(original.modules_enabled) ? original.modules_enabled.includes("cycle") : true
  );
  const [skinType, setSkinType] = useState(original.skin_type || "");
  const [saving, setSaving] = useState(false);
  const [locationCity, setLocationCity] = useState(original.location_city || "");
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoFound, setGeoFound] = useState("");
  const [geoError, setGeoError] = useState(false);
  const locationRequest = useRef(null);
  // Life stage
  const [lifeStage, setLifeStage] = useState(original.life_stage || "none");
  const [lifeStageFocus, setLifeStageFocus] = useState(
    Array.isArray(original.life_stage_focus) ? original.life_stage_focus : details.care_focus || []
  );
  // Keep existing condition selections and save through the supported flags field.
  const [conditions, setConditions] = useState(() => {
    const stored = Array.isArray(original.conditions) ? original.conditions : original.condition_flags || [];
    return stored.filter(value => CONDITION_OPTIONS.some(option => option.key === value));
  });
  const [pregDueDate, setPregDueDate] = useState(details.due_date || "");
  const [pregWeek, setPregWeek] = useState(details.pregnancy_week || "");
  const [pregTrimester, setPregTrimester] = useState(details.trimester || "first");
  const [menoStage, setMenoStage] = useState(details.stage || "menopause");
  const toggleLifeStageFocus = (v) => setLifeStageFocus(c => c.includes(v) ? c.filter(i => i !== v) : [...c, v]);
  const [displayName, setDisplayName] = useState(original.display_name || "");
  const [assistantName, setAssistantName] = useState(original.ai_assistant_name || "Guide");
  const [cycleBasics, setCycleBasics] = useState(() =>
    Object.fromEntries(CYCLE_FIELDS.filter(key => original[key] != null).map(key => [key, original[key]]))
  );
  const confirmedCycle = useRef(null);
  const [cycleSaving, setCycleSaving] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const voiceTimerRef = useRef(null);
  const pending = useRef(false);
  const active = useRef(false);
  const currentStep = useRef(step);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearTimeout(voiceTimerRef.current);
      locationRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    currentStep.current = step;
    setSaveError(false);
    if (current !== "assistant_intro") {
      setShowVoice(false);
      clearTimeout(voiceTimerRef.current);
    }
    if (current !== "location") {
      locationRequest.current?.abort();
      locationRequest.current = null;
      setGeoLoading(false);
      setGeoError(false);
    }
  }, [step, current]);

  function next() {
    if (currentStep.current !== step || !active.current) return;
    window.scrollTo(0, 0);
    navigate(location.pathname + location.search, {
      state: { session: session.current, onboardingStep: step + 1 },
    });
  }

  const handleUseMyLocation = async () => {
    if (locationRequest.current) return;
    const request = new AbortController();
    locationRequest.current = request;
    const currentRequest = () => active.current && currentStep.current === step && !request.signal.aborted;
    setGeoError(false);
    setGeoLoading(true);
    const timeout = setTimeout(() => {
      if (!currentRequest()) return;
      request.abort();
      locationRequest.current = null;
      setGeoLoading(false);
      setGeoError(true);
    }, 20000);
    try {
      await settingsAccount(owner);
      if (!currentRequest()) return;
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000, enableHighAccuracy: false });
      });
      if (!currentRequest()) return;
      const { latitude, longitude } = position.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        throw new Error("Invalid location");
      }
      await settingsAccount(owner);
      if (!currentRequest()) return;
      const url = `https://nominatim.openstreetmap.org/reverse?lat=${latitude.toFixed(2)}&lon=${longitude.toFixed(2)}&format=json&zoom=10`;
      const res = await fetch(url, { signal: request.signal, credentials: "omit" });
      if (!res.ok) throw new Error("Location unavailable");
      const { address } = await res.json();
      const city = address?.city || address?.town || address?.village || address?.county;
      if (typeof city !== "string" || !city.trim()) throw new Error("Location unavailable");
      await settingsAccount(owner);
      if (currentRequest()) {
        setGeoFound(city.trim());
        setLocationCity(city.trim());
      }
    } catch {
      if (currentRequest()) setGeoError(true);
    } finally {
      clearTimeout(timeout);
      if (currentRequest()) {
        locationRequest.current = null;
        setGeoLoading(false);
      }
    }
  };

  const toggleValue = (value, setter) => {
    setter((current) => (current.includes(value) ? current.filter((item) => item !== value) : [...current, value]));
  };

  const canSaveStage = SUPPORTED_STAGES.includes(lifeStage) || lifeStage === original.life_stage;
  const invalidWeek = lifeStage === "pregnancy" && pregWeek !== "" &&
    (!Number.isInteger(Number(pregWeek)) || Number(pregWeek) < 1 || Number(pregWeek) > 42);

  async function saveCycleBasics(payload) {
    if (pending.current) return;
    pending.current = true;
    setCycleSaving(true);
    setSaveError(false);
    try {
      const row = await saveOnboarding(owner, profile.current?.id, payload, {
        active: () => active.current && currentStep.current === step,
      });
      if (!active.current) return;
      profile.current = row;
      confirmedCycle.current = payload;
      setCycleBasics(previous => ({ ...previous, ...payload }));
      next();
    } catch {
      if (active.current && currentStep.current === step) setSaveError(true);
    } finally {
      pending.current = false;
      if (active.current) setCycleSaving(false);
    }
  }

  async function handleFinish() {
    if (pending.current || !canSaveStage || invalidWeek) return;
    pending.current = true;
    setSaving(true);
    setSaveError(false);
    try {
      const legacyFlags = (original.condition_flags || []).filter(flag =>
        !["pregnancy", "menopause", NONE_KEY].includes(flag) && !CONDITION_OPTIONS.some(option => option.key === flag)
      );
      const conditionFlags = [...legacyFlags, ...conditions.filter(value => value !== NONE_KEY)];
      if (lifeStage === "pregnancy" || lifeStage === "menopause") conditionFlags.push(lifeStage);
      const modules = Array.isArray(original.modules_enabled) ? original.modules_enabled.filter(value => value !== "cycle") : [];
      if (cycleTrackingEnabled) modules.push("cycle");
      const fields = {
        goals, tone_preference: tone, modules_enabled: modules,
        ...(displayName.trim() ? { display_name: displayName.trim() } : {}),
        ...(skinType ? { skin_type: skinType } : {}),
        followed_categories: interests,
        hydration_target_ml: hydrationTarget,
        ...(SUPPORTED_STAGES.includes(lifeStage) ? { life_stage: lifeStage } : {}),
        life_stage_focus: lifeStageFocus,
        condition_flags: conditionFlags,
        ai_assistant_name: assistantName.trim() || "Guide",
        ...(locationCity.trim() ? { location_city: locationCity.trim() } : {}),
        onboarding_complete: true,
      };
      let stage;
      if (lifeStage === "pregnancy") {
        stage = {
          trimester: pregTrimester, care_focus: lifeStageFocus,
          ...(pregDueDate ? { due_date: pregDueDate } : {}),
          ...(pregWeek ? { pregnancy_week: Number(pregWeek) } : {}),
        };
      } else if (lifeStage === "menopause") {
        stage = { stage: menoStage, care_focus: lifeStageFocus };
      }
      const saved = await saveOnboarding(owner, profile.current?.id, fields, {
        cycle: confirmedCycle.current, stage,
        active: () => active.current && currentStep.current === step,
      });
      if (!active.current) return;
      profile.current = saved;
      if (currentStep.current === step) navigate("/Today", { replace: true });
    } catch {
      if (active.current && currentStep.current === step) setSaveError(true);
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }

  const progress = (step / (STEPS.length - 1)) * 100;

  const petals = Array.from({ length: 14 }, (_, i) => i);

  return (
    <div className="fw-clean fw-onboarding min-h-screen flex flex-col" style={{ ...CLEAN_BG, position: "relative", color: C.ink }}>
      <style>{CLEAN_CSS}{`
        #main-content > .fw-onboarding { background-image: none !important; }
        .fw-onboarding :is(button, input) { min-height: 44px; }
        .fw-onboarding input { font-size: 16px !important; max-width: 100%; }
        .fw-onboarding :is(button, input):focus-visible { outline: 2px solid ${C.ink}; outline-offset: 3px; }
        @media (prefers-reduced-motion: reduce) {
          .fw-onboarding * { animation: none !important; transition: none !important; }
          .fw-onboarding .ob-petal { display: none; }
        }
        @keyframes kenburns {
          0%   { transform: scale(1.0) translate(0%, 0%); }
          50%  { transform: scale(1.10) translate(-2%, -1%); }
          100% { transform: scale(1.0) translate(0%, 0%); }
        }
        @keyframes petal-fall {
          0%   { transform: translateY(-10vh) translateX(0px) rotate(0deg); opacity: 0; }
          10%  { opacity: 0.7; }
          90%  { opacity: 0.4; }
          100% { transform: translateY(110vh) translateX(60px) rotate(540deg); opacity: 0; }
        }
        .ob-bg-img {
          position: fixed; inset: 0; width: 100%; height: 100%;
          object-fit: cover; opacity: 0.14; z-index: 0; pointer-events: none;
          animation: kenburns 22s ease-in-out infinite;
          transform-origin: center center;
        }
        .ob-petal {
          position: fixed; z-index: 0; pointer-events: none;
          width: 8px; height: 12px; border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
          background: rgba(196,132,154,0.35);
          animation: petal-fall linear infinite;
        }
      `}</style>

      {/* Ken Burns background */}
      <img
        src="https://images.unsplash.com/photo-1490750967868-88df5691cc2b?w=900&q=80"
        alt=""
        loading="lazy"
        className="ob-bg-img"
        onError={e => { e.target.style.display = "none"; }}
      />

      {/* Falling petals */}
      {petals.map(i => (
        <div key={i} className="ob-petal" style={{
          left: `${5 + (i * 7) % 90}%`,
          animationDuration: `${8 + (i * 1.3) % 10}s`,
          animationDelay: `${(i * 0.9) % 9}s`,
          width: `${6 + (i % 4)}px`,
          height: `${9 + (i % 5)}px`,
          opacity: 0.3 + (i % 4) * 0.1,
        }} />
      ))}

      <div style={{ position: "fixed", inset: 0, background: "linear-gradient(to top, rgba(250,247,244,0.88) 0%, transparent 60%)", zIndex: 0, pointerEvents: "none" }} />

      {step > 0 && step < STEPS.length - 1 && (
        <div style={{ padding: "48px 24px 8px", position: "relative", zIndex: 1 }}>
          <p style={{ ...sLabel, color: C.slate }} className="mb-2">Step {step} of {STEPS.length - 2}</p>
          <div style={{ height: "3px", borderRadius: "9999px", backgroundColor: "var(--border)", overflow: "hidden" }}>
            <div style={{ height: "100%", borderRadius: "9999px", backgroundColor: "var(--rose-dust)", width: `${progress}%`, transition: "width 0.4s ease" }} />
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 w-full mx-auto" style={{ maxWidth: "448px", position: "relative", zIndex: 1 }}>

        {current === "welcome" && (
          <div className="space-y-8 text-center w-full">
            <div style={{
              width: "80px", height: "80px", borderRadius: "24px", margin: "0 auto",
              display: "flex", alignItems: "center", justifyContent: "center",
              backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)"
            }}>
              <span style={{ fontSize: "36px", fontWeight: 700, color: "var(--rose-dust)" }}>F</span>
            </div>
            <div>
              <h1 style={{ fontSize: "28px", fontWeight: 700, lineHeight: 1.1, color: "var(--plum)", letterSpacing: "-0.02em" }}>
                Welcome to FemWell
              </h1>
              <p style={{ fontSize: "15px", lineHeight: 1.6, color: "var(--mauve)", marginTop: "8px" }}>
                Let's shape your feed, guidance style, and daily rhythm in under a minute.
              </p>
            </div>
            <button className="btn-primary w-full" onClick={() => next()}>
              Get started
            </button>
          </div>
        )}

        {current === "cycle_basics" && (
          <>
            <CycleBasicsStep
              initial={cycleBasics}
              saving={cycleSaving}
              onSave={saveCycleBasics}
              onSkip={() => { if (!pending.current) next(); }}
            />
            {saveError && <p className="mt-4" role="alert">We couldn’t confirm your cycle details. Try again.</p>}
          </>
        )}

        {current === "display_name" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                What should we call you?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>
                Just your first name is perfect.
              </p>
            </div>
            <input
              type="text"
              aria-label="Your first name"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="e.g. Maya, Ava, Jo"
              style={{
                width: "100%", padding: "14px 16px", borderRadius: 16,
                border: "1.5px solid var(--border)",
                backgroundColor: "var(--surface)",
                fontSize: 16, color: "var(--plum)",
                outline: "none", boxSizing: "border-box",
              }}
              onFocus={e => e.target.style.borderColor = "var(--rose-dust-light)"}
              onBlur={e => e.target.style.borderColor = "var(--border)"}
            />
            <p style={{ fontSize: 11, color: "var(--mauve)", }}>You can skip this — we will use your email if blank.</p>
          </div>
        )}

        {current === "goals" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                What do you want more of?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>
                Pick everything that matters right now.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {GOALS.map((goal) => (
                <button key={goal.id} aria-pressed={goals.includes(goal.id)} onClick={() => toggleValue(goal.id, setGoals)}
                  style={{
                    borderRadius: "16px", padding: "14px 16px", textAlign: "left",
                    border: goals.includes(goal.id) ? "2px solid var(--rose-dust)" : "1.5px solid var(--border)",
                    backgroundColor: goals.includes(goal.id) ? "var(--rose-dust-subtle)" : "var(--surface)",
                    transition: "all 0.15s", cursor: "pointer"
                  }}>
                  <p style={{ fontSize: "13px", fontWeight: 600, color: goals.includes(goal.id) ? "var(--rose-dust)" : "var(--plum)", }}>
                    {goal.label}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {current === "location" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                Where are you based?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>
                Used to show local events and personalise your feed.
              </p>
            </div>
            <p id="location-info" style={{ fontSize: 13, color: "var(--mauve)", lineHeight: 1.6 }}>
              Using your location shares approximate coordinates with OpenStreetMap’s Nominatim service to find your city. You can type it instead.
            </p>
            <button
              aria-describedby="location-info"
              onClick={handleUseMyLocation}
              disabled={geoLoading}
              style={{
                width: "100%", padding: "14px 16px", borderRadius: 16,
                border: "1.5px solid var(--rose-dust-light)",
                backgroundColor: geoFound ? "var(--sage-subtle)" : "var(--rose-dust-subtle)",
                cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
                fontSize: 14, fontWeight: 600, color: geoFound ? "var(--sage)" : "var(--rose-dust)",
              }}
            >
              {geoLoading ? "Finding location..." : geoFound ? `Found: ${geoFound}` : "Use my location"}
            </button>
            {geoError && <p role="alert">We couldn’t find your city. Try again or type it below.</p>}
            <div>
              <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", marginBottom: "8px" }}>Or type your city</p>
              <input
                type="text"
                aria-label="Your city"
                value={locationCity}
                onChange={e => {
                  locationRequest.current?.abort();
                  locationRequest.current = null;
                  setGeoLoading(false);
                  setGeoFound("");
                  setGeoError(false);
                  setLocationCity(e.target.value);
                }}
                placeholder="e.g. London, Manchester, Bristol..."
                style={{
                  width: "100%", padding: "14px 16px", borderRadius: 16,
                  border: "1.5px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  fontSize: 14, color: "var(--plum)",
                  outline: "none", boxSizing: "border-box",
                }}
                onFocus={e => e.target.style.borderColor = "var(--rose-dust-light)"}
                onBlur={e => e.target.style.borderColor = "var(--border)"}
              />
            </div>
            <p style={{ fontSize: 11, color: "var(--mauve)", }}>You can skip this and set it later in your profile.</p>
          </div>
        )}

        {current === "interests" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                Your lifestyle interests
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>
                Pick what you’d like to see more of.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {INTERESTS.map((interest) => (
                <button key={interest} aria-pressed={interests.includes(interest)} onClick={() => toggleValue(interest, setInterests)}
                  style={{
                    borderRadius: "9999px", padding: "8px 16px",
                    fontSize: "13px", fontWeight: 500, border: interests.includes(interest) ? "1.5px solid var(--rose-dust)" : "1.5px solid var(--border)",
                    backgroundColor: interests.includes(interest) ? "var(--rose-dust-subtle)" : "var(--surface)",
                    color: interests.includes(interest) ? "var(--rose-dust)" : "var(--plum)",
                    transition: "all 0.15s", cursor: "pointer"
                  }}>
                  {interest}
                </button>
              ))}
            </div>
          </div>
        )}

        {current === "preferences" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                How should FemWell show up?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>
                Choose your guidance style.
              </p>
            </div>
            <div className="space-y-3">
              {TONES.map((item) => (
                <button key={item.id} aria-pressed={tone === item.id} onClick={() => setTone(item.id)} className="w-full text-left"
                  style={{
                    borderRadius: "16px", padding: "14px 16px", cursor: "pointer",
                    border: tone === item.id ? "2px solid var(--rose-dust)" : "1.5px solid var(--border)",
                    backgroundColor: tone === item.id ? "var(--rose-dust-subtle)" : "var(--surface)",
                    transition: "all 0.15s"
                  }}>
                  <p style={{ fontSize: "14px", fontWeight: 600, color: tone === item.id ? "var(--rose-dust)" : "var(--plum)", }}>{item.label}</p>
                  <p style={{ fontSize: "12px", color: "var(--mauve)", marginTop: "3px" }}>{item.description}</p>
                </button>
              ))}
            </div>
            <div>
              <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", marginBottom: "6px" }}>Name your assistant</p>
              <input
                type="text"
                aria-label="Name your assistant"
                value={assistantName}
                onChange={e => setAssistantName(e.target.value)}
                placeholder="e.g. Guide, Sage, Luna"
                style={{
                  width: "100%", padding: "12px 16px", borderRadius: 14,
                  border: "1.5px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  fontSize: 14, color: "var(--plum)",
                  outline: "none", boxSizing: "border-box",
                }}
                onFocus={e => e.target.style.borderColor = "var(--rose-dust-light)"}
                onBlur={e => e.target.style.borderColor = "var(--border)"}
              />
              <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: 5, marginBottom: 14 }}>You can change it later.</p>
            </div>
            <div>
              <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", marginBottom: "8px" }}>Reminder time</p>
              <div className="grid grid-cols-2 gap-3">
                {[{ id: "morning", label: "Morning" }, { id: "evening", label: "Evening" }].map((item) => (
                  <button key={item.id} aria-pressed={notificationTime === item.id} onClick={() => setNotificationTime(item.id)} className="text-left"
                    style={{
                      borderRadius: "14px", padding: "12px 16px", cursor: "pointer",
                      border: notificationTime === item.id ? "2px solid var(--rose-dust)" : "1.5px solid var(--border)",
                      backgroundColor: notificationTime === item.id ? "var(--rose-dust-subtle)" : "var(--surface)",
                      transition: "all 0.15s"
                    }}>
                    <p style={{ fontSize: "13px", fontWeight: 600, color: notificationTime === item.id ? "var(--rose-dust)" : "var(--plum)", }}>{item.label}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {current === "setup" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                A few more details
              </h2>
            </div>

            <div style={{ ...card, padding: "16px" }}>
              <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", marginBottom: "4px" }}>Daily hydration target</p>
              <p style={{ fontSize: "22px", fontWeight: 700, color: "var(--rose-dust)", marginBottom: "12px" }}>
                {(hydrationTarget / 1000).toFixed(1)}L
              </p>
              <input aria-label="Daily hydration target" type="range" min="1000" max="4000" step="250" value={hydrationTarget}
                onChange={(e) => setHydrationTarget(Number(e.target.value))}
                style={{ width: "100%", accentColor: "var(--rose-dust)" }} />
              <div className="flex justify-between" style={{ marginTop: "4px" }}>
                <span style={{ fontSize: "11px", color: "var(--mauve)", }}>1.0L</span>
                <span style={{ fontSize: "11px", color: "var(--mauve)", }}>4.0L</span>
              </div>
            </div>

            <div style={{ ...card, padding: "16px" }}>
              <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", marginBottom: "10px" }}>Body goal (optional)</p>
              <div className="grid grid-cols-2 gap-2">
                {BODY_GOALS.map((item) => (
                  <button key={item.id} aria-pressed={bodyGoal === item.id} onClick={() => setBodyGoal(item.id)} className="text-left"
                    style={{
                      borderRadius: "12px", padding: "10px 12px", cursor: "pointer",
                      border: bodyGoal === item.id ? "1.5px solid var(--rose-dust)" : "1.5px solid var(--border)",
                      backgroundColor: bodyGoal === item.id ? "var(--rose-dust-subtle)" : "var(--surface)",
                      transition: "all 0.15s"
                    }}>
                    <p style={{ fontSize: "12px", fontWeight: 600, color: bodyGoal === item.id ? "var(--rose-dust)" : "var(--plum)", }}>{item.label}</p>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ ...card, padding: "16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", }}>Cycle tracking</p>
                <p style={{ fontSize: "11px", color: "var(--mauve)", marginTop: "2px" }}>
                  Turn on for phase-aware tips and trends.
                </p>
              </div>
              <button type="button" role="switch" aria-label="Cycle tracking" aria-checked={cycleTrackingEnabled} onClick={() => setCycleTrackingEnabled(!cycleTrackingEnabled)}
                style={{
                  width: "46px", height: "44px", borderRadius: "9999px",
                  position: "relative", border: "none", cursor: "pointer",
                  backgroundColor: cycleTrackingEnabled ? "var(--rose-dust)" : "var(--border)",
                  transition: "background-color 0.2s", flexShrink: 0
                }}>
                <div style={{
                  position: "absolute", top: "12px",
                  left: cycleTrackingEnabled ? "23px" : "3px",
                  width: "20px", height: "20px", borderRadius: "9999px",
                  backgroundColor: "white", transition: "left 0.2s",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.2)"
                }} />
              </button>
            </div>
          </div>
        )}

        {current === "skin_profile" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                What is your skin type?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>
                Helps us tailor your skin guidance from the start.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3">
              {SKIN_TYPES.map((item) => (
                <button key={item.value} aria-pressed={skinType === item.value} onClick={() => setSkinType(item.value)} className="text-left"
                  style={{
                    borderRadius: "16px", padding: "14px 16px", cursor: "pointer",
                    border: skinType === item.value ? "2px solid var(--rose-dust)" : "1.5px solid var(--border)",
                    backgroundColor: skinType === item.value ? "var(--rose-dust-subtle)" : "var(--surface)",
                    transition: "all 0.15s"
                  }}>
                  <p style={{ fontSize: "14px", fontWeight: 600, color: skinType === item.value ? "var(--rose-dust)" : "var(--plum)", }}>{item.label}</p>
                  <p style={{ fontSize: "12px", color: "var(--mauve)", marginTop: "2px" }}>{item.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {current === "life_stage" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                Are you in a life stage we should know about?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px" }}>Helps personalise care, logging, and recommendations.</p>
            </div>
            <div className="space-y-3">
              {[
                { id: "none",             label: "Not now",          desc: "Skip — you can set this anytime from Profile" },
                { id: "teen",             label: "Teen",             desc: "Still learning your pattern · educational + body-neutral" },
                { id: "reproductive",     label: "Reproductive years", desc: "Standard cycle tracking · phases · daily plan" },
                { id: "pre-ttc",          label: "Pre-TTC",          desc: "Thinking about it · baseline + folic acid + AMH" },
                { id: "ttc",              label: "Trying to conceive", desc: "Clinical view · BBT · OPK · fertile window" },
                { id: "pregnancy", label: "Pregnancy", desc: "Add your trimester and optional details" },
                { id: "pregnant-t1",      label: "Pregnant — T1",    desc: "First trimester · cycle paused · NHS-aligned" },
                { id: "pregnant-t2",      label: "Pregnant — T2",    desc: "Second trimester · anomaly scan · movement" },
                { id: "pregnant-t3",      label: "Pregnant — T3",    desc: "Third trimester · kick counter · bag-by-36" },
                { id: "postpartum",       label: "Postpartum",       desc: "Recovery · sleep · pelvic floor · mood watch" },
                { id: "perimenopause",    label: "Perimenopause",    desc: "Symptoms over predictions · HRT log · patterns" },
                { id: "menopause",        label: "Menopause",        desc: "12+ months no period · long-term health focus" },
                { id: "post-menopause",   label: "Post-menopause",   desc: "Cycle no longer relevant · bone · heart · cognition" },
              ].map(item => (
                <button key={item.id} aria-pressed={lifeStage === item.id} onClick={() => {
                  if (item.id === lifeStage) return;
                  setLifeStage(item.id);
                  setLifeStageFocus([]);
                  if (item.id === "menopause") setMenoStage("menopause");
                }} className="w-full text-left"
                  style={{ borderRadius: "16px", padding: "14px 16px", cursor: "pointer", border: lifeStage === item.id ? "2px solid var(--rose-dust)" : "1.5px solid var(--border)", backgroundColor: lifeStage === item.id ? "var(--rose-dust-subtle)" : "var(--surface)", transition: "all 0.15s" }}>
                  <p style={{ fontSize: "14px", fontWeight: 600, color: lifeStage === item.id ? "var(--rose-dust)" : "var(--plum)", }}>{item.label}</p>
                  <p style={{ fontSize: "12px", color: "var(--mauve)", marginTop: "3px" }}>{item.desc}</p>
                </button>
              ))}
            </div>
            <p style={{ fontSize: "11px", color: "var(--mauve)", marginTop: "10px", fontStyle: "italic", lineHeight: 1.5 }}>
              This shapes every Planner surface, every Jess message, and every content card. You can change it any time from Profile.
            </p>
            {!canSaveStage && (
              <p role="status" style={{ color: C.ink }}>
                This stage isn’t available to save yet. Choose an available stage or Not now to continue.
              </p>
            )}
            {lifeStage === "pregnancy" && (
              <div style={{ ...card, padding: "16px" }} className="space-y-3">
                <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", }}>Pregnancy details (optional)</p>
                <div>
                  <p style={{ fontSize: "11px", color: "var(--mauve)", marginBottom: 4 }}>Due date</p>
                  <input aria-label="Due date" type="date" value={pregDueDate} onChange={e => setPregDueDate(e.target.value)} style={{ width: "100%", padding: "12px", borderRadius: 12, border: "1px solid var(--border)", backgroundColor: "var(--surface)", color: "var(--plum)", fontSize: 13, outline: "none", boxSizing: "border-box" }} />
                </div>
                <div>
                  <p style={{ fontSize: "11px", color: "var(--mauve)", marginBottom: 4 }}>Current week</p>
                  <input aria-label="Current week" type="number" min="1" max="42" placeholder="e.g. 20" value={pregWeek} onChange={e => setPregWeek(e.target.value)} style={{ width: "100%", padding: "12px", borderRadius: 12, border: "1px solid var(--border)", backgroundColor: "var(--surface)", color: "var(--plum)", fontSize: 13, outline: "none", boxSizing: "border-box" }} />
                </div>
                {invalidWeek && <p role="alert">Enter a whole week from 1 to 42.</p>}
                <Select value={pregTrimester} onValueChange={setPregTrimester}>
                  <SelectTrigger style={{ borderRadius: 12, border: "1px solid var(--border)", height: 44 }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="first">First trimester (Weeks 1–12)</SelectItem>
                    <SelectItem value="second">Second trimester (Weeks 13–26)</SelectItem>
                    <SelectItem value="third">Third trimester (Weeks 27–40)</SelectItem>
                    <SelectItem value="postpartum">Postpartum</SelectItem>
                  </SelectContent>
                </Select>
                <div>
                  <p style={{ fontSize: "11px", color: "var(--mauve)", marginBottom: 8 }}>Care focus areas</p>
                  <div className="flex flex-wrap gap-2">
                    {PREG_FOCUSES.map(f => (
                      <button key={f} onClick={() => toggleLifeStageFocus(f)} style={{ padding: "6px 14px", borderRadius: 9999, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "none", backgroundColor: lifeStageFocus.includes(f) ? "var(--rose-dust)" : "var(--ivory-dark)", color: lifeStageFocus.includes(f) ? "white" : "var(--mauve)" }}>{f}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {lifeStage === "menopause" && (
              <div style={{ ...card, padding: "16px" }} className="space-y-3">
                <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", }}>Menopause stage</p>
                <Select value={menoStage} onValueChange={setMenoStage}>
                  <SelectTrigger style={{ borderRadius: 12, border: "1px solid var(--border)", height: 44 }}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="perimenopause">Perimenopause</SelectItem>
                    <SelectItem value="menopause">Menopause</SelectItem>
                    <SelectItem value="postmenopause">Postmenopause</SelectItem>
                  </SelectContent>
                </Select>
                <div>
                  <p style={{ fontSize: "11px", color: "var(--mauve)", marginBottom: 8 }}>Care focus areas</p>
                  <div className="flex flex-wrap gap-2">
                    {MENO_FOCUSES.map(f => (
                      <button key={f} onClick={() => toggleLifeStageFocus(f)} style={{ padding: "6px 14px", borderRadius: 9999, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "none", backgroundColor: lifeStageFocus.includes(f) ? "var(--rose-dust)" : "var(--ivory-dark)", color: lifeStageFocus.includes(f) ? "white" : "var(--mauve)" }}>{f}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {current === "conditions" && (
          <div className="w-full space-y-6">
            <div>
              <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", marginTop: "4px", lineHeight: 1.2 }}>
                Any diagnosed conditions?
              </h2>
              <p style={{ fontSize: "13px", color: "var(--mauve)", marginTop: "6px", lineHeight: 1.5 }}>
                Select all that apply — this helps us personalize your plan. You can change this any time from Profile.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {CONDITION_OPTIONS.map((c) => {
                const on = conditions.includes(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => {
                      setConditions((cur) => {
                        // Toggling any real condition deselects 'None of the above'.
                        const cleaned = cur.filter((x) => x !== NONE_KEY);
                        if (cleaned.includes(c.key)) return cleaned.filter((x) => x !== c.key);
                        return [...cleaned, c.key];
                      });
                    }}
                    aria-pressed={on}
                    style={{
                      padding: "8px 16px",
                      borderRadius: 9999,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                      border: on ? "1px solid #8FAF8F" : "1px solid #3A2C1A",
                      background: on ? "#8FAF8F" : "#F4EDDB",
                      color: on ? "#FFFFFF" : "#3A2C1A",
                      transition: "background 120ms, color 120ms, border-color 120ms",
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
              {(() => {
                const on = conditions.includes(NONE_KEY);
                return (
                  <button
                    key={NONE_KEY}
                    type="button"
                    onClick={() => {
                      // 'None of the above' wipes all other selections.
                      setConditions((cur) => (cur.includes(NONE_KEY) ? [] : [NONE_KEY]));
                    }}
                    aria-pressed={on}
                    style={{
                      padding: "8px 16px",
                      borderRadius: 9999,
                      fontSize: 13,
                      fontWeight: 600,
                      fontStyle: "italic",
                      cursor: "pointer",
                      border: on ? "1px solid #8FAF8F" : "1px dashed #3A2C1A",
                      background: on ? "#8FAF8F" : "transparent",
                      color: on ? "#FFFFFF" : "#3A2C1A",
                      transition: "background 120ms, color 120ms, border-color 120ms",
                    }}
                  >
                    None of the above
                  </button>
                );
              })()}
            </div>
          </div>
        )}

        {current === "assistant_intro" && (
          <div className="w-full space-y-6 text-center">
            {showVoice && (
              <GuideVoiceMode
                ownerId={owner}
                guideName={assistantName || "Guide"}
                voiceId="shimmer"
                instructions={`You are ${assistantName || "Guide"}, a warm wellness assistant for FemWell. The user has just completed onboarding. Greet them warmly, then ask ONE question only: what they want to focus on first. Give a short answer of no more than two sentences, then say you will start them on their Today page with a plan. Keep the entire conversation under 60 seconds. Do not ask follow-up questions.`}
                onClose={() => {
                  clearTimeout(voiceTimerRef.current);
                  setShowVoice(false);
                  next();
                }}
              />
            )}
            {!showVoice && (
              <>
                <div style={{ width: 72, height: 72, borderRadius: 9999, margin: "0 auto", backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ fontSize: 28, fontWeight: 700, color: "var(--rose-dust)" }}>{(assistantName || "G")[0].toUpperCase()}</span>
                </div>
                <div>
                  <h2 style={{ fontSize: "22px", fontWeight: 700, color: "var(--plum)", lineHeight: 1.2 }}>Meet {assistantName || "your assistant"}</h2>
                  <p style={{ fontSize: "14px", color: "var(--mauve)", marginTop: 8, lineHeight: 1.6 }}>
                    {!GUIDE_VOICE_AVAILABLE
                      ? "Voice check-ins are temporarily unavailable. You can continue with setup now."
                      : hasAiConsent(profile.current)
                        ? "You can try a one-minute voice check-in. It uses your microphone and sends your voice to OpenAI."
                        : "Voice check-ins are available with AI insights enabled. You can continue with setup now."}
                  </p>
                </div>
                {GUIDE_VOICE_AVAILABLE && hasAiConsent(profile.current) && (
                  <button
                    className="btn-primary w-full"
                    onClick={() => {
                      setShowVoice(true);
                      voiceTimerRef.current = setTimeout(() => {
                        setShowVoice(false);
                        next();
                      }, 60000);
                    }}
                  >
                    Start voice check-in
                  </button>
                )}
                <button
                  onClick={() => next()}
                  style={{ background: "none", border: "none", cursor: "pointer", fontSize: 14, minHeight: 44, color: "var(--mauve)", textDecoration: "underline" }}
                >
                  Skip
                </button>
              </>
            )}
          </div>
        )}

        {current === "done" && (
          <div className="space-y-6 text-center w-full">
            <div style={{ width: 72, height: 72, borderRadius: 9999, margin: "0 auto", backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <span style={{ fontSize: 28, fontWeight: 700, color: "var(--rose-dust)" }}>F</span>
            </div>
            <div>
              <h2 style={{ fontSize: "26px", fontWeight: 700, color: "var(--plum)", lineHeight: 1.1 }}>Ready to save?</h2>
              <p style={{ fontSize: "14px", color: "var(--mauve)", marginTop: 8, lineHeight: 1.6 }}>
                {assistantName || "Guide"} is ready to support you. Save your choices to personalise your feed, guidance and daily rhythm.
              </p>
            </div>
            {/* Connectivity §6.9 — a Tier-0 day-one belonging signal (count-free, opt-in). */}
            <div style={{ ...card, padding: "16px", textAlign: "left" }}>
              <p style={{ fontSize: 13, fontWeight: 700, color: "var(--plum)", marginBottom: 6 }}>You're not doing this alone</p>
              <p style={{ fontSize: 13, color: "var(--plum)", lineHeight: 1.6 }}>
                Community is here when you want it. It’s 18+ and uses an alias; posts can be seen by other members. You can also just read.
              </p>
            </div>

            <div style={{ ...card, padding: "16px", textAlign: "left", background: "var(--rose-dust-subtle)", borderColor: "var(--rose-dust-light)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <p style={{ fontSize: 13, fontWeight: 700, color: "var(--plum)", }}>Meet {assistantName || "Guide"}</p>
              </div>
              <p style={{ fontSize: 13, color: "var(--plum)", lineHeight: 1.6, }}>Your personal wellness guide is waiting on the Today page. Tap the orb any time to ask for help, get phase insights, or just talk.</p>
            </div>
            <button className="btn-primary w-full" onClick={handleFinish} disabled={saving}
              style={{ fontSize: 16, padding: "16px" }}>
              {saving ? "Saving your choices..." : "Open FemWell →"}
            </button>
            {saveError && <p role="alert" style={{ fontSize: 14, color: C.ink, marginTop: 8 }}>We couldn’t confirm your choices. Try again.</p>}
          </div>
        )}

      </div>

      {step > 0 && !(["assistant_intro", "done", "welcome", "cycle_basics"].includes(current)) && (
        <div style={{ display: "flex", gap: "12px", padding: "0 24px 40px", maxWidth: "448px", width: "100%", margin: "0 auto" }}>
          <button onClick={() => navigate(-1)} className="btn-secondary flex items-center gap-1">
            <ChevronLeft className="h-4 w-4" /> Back
          </button>
          <button
            onClick={() => next()}
            className="btn-primary flex-1"
            disabled={
              (current === "goals" && goals.length === 0) ||
              (current === "interests" && interests.length === 0) ||
              (current === "conditions" && conditions.length === 0) ||
              (current === "life_stage" && (!canSaveStage || invalidWeek))
            }>
            Continue <ChevronRight className="ml-1 inline h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
