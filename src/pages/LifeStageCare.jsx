import { useCallback } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { readSettingsProfile } from "@/components/profile/profileData";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import PregnancySupportTab from "@/components/lifestages/PregnancySupportTab";
import MenopauseSupportTab from "@/components/lifestages/MenopauseSupportTab";
import StageStatus from "@/components/lifestages/StageStatus";
import { stageRows, useStageRead } from "@/components/lifestages/stageData";
import { isValid, parseISO } from "date-fns";

const stages = { pregnancy: "Pregnancy", menopause: "Menopause" };
const menus = {
  pregnancy: ["first", "second", "third", "postpartum"],
  menopause: ["perimenopause", "menopause", "postmenopause"],
};

function initialStage(search, profile) {
  const requested = search.get("tab") || search.get("stage");
  if (requested === "pregnancy" || requested === "menopause") return requested;
  return ["perimenopause", "menopause", "post-menopause", "postmenopause"].includes(profile?.life_stage)
    ? "menopause" : "pregnancy";
}

export default function LifeStageCare() {
  const { user } = useAuth();
  if (!user?.id) return <p role="status">Sign in to open life stage care.</p>;
  return <CarePage key={user.id} user={user} />;
}

function CarePage({ user }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useSearchParams();
  const load = useCallback(() => readSettingsProfile(user.id), [user.id]);
  const account = useStageRead(user.id, load);
  const stage = initialStage(search, account.data);
  const section = search.get("section") || search.get("tool") || "overview";
  const change = (tab, tool) => {
    setSearch({ tab, section: tool }, { replace: true, state: location.state });
  };
  const back = () => {
    // The shared loggers also open this page with normal links, which begin
    // a new router history at index zero.
    const source = document.referrer ? new URL(document.referrer) : null;
    const fromApp = source?.origin === window.location.origin && source.pathname !== location.pathname;
    if (window.history.state?.idx > 0 || (fromApp && window.history.length > 1)) navigate(-1);
    else navigate("/Profile", { replace: true });
  };
  const circle = stage === "pregnancy" ? "Pregnancy" : "Menopause & after";

  return <main className="fw-clean fw-stage" style={{ ...CLEAN_BG, minHeight: "100vh" }}>
    <style>{CLEAN_CSS}{stageCSS}</style>
    <div className="fw-stage-content">
      <header>
        <button type="button" onClick={back} className="fw-stage-back" aria-label="Back"><ChevronLeft size={20} /></button>
        <h1>Life stage care</h1>
      </header>
      <nav aria-label="Life stage" className="fw-stage-tabs">
        {Object.entries(stages).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={stage === key} onClick={() => change(key, "overview")}>
            {label}
          </button>
        ))}
      </nav>
      {account.loading || account.failed ? <StageStatus state={account} label="profile" /> : (
        <StagePanel key={stage} user={user} accountProfile={account.data} stage={stage}
          section={section} onSection={tool => change(stage, tool)} />
      )}
      <Link className="fw-stage-circle" to={"/Community?circle=" + stage}>
        <span>{circle} circle in Community · 18+</span>
        <ArrowRight size={18} aria-hidden="true" />
      </Link>
    </div>
  </main>;
}

function StagePanel({ user, accountProfile, stage, section, onSection }) {
  const load = useCallback(async () => {
    const name = stage === "pregnancy" ? "Pregnancy" : "Menopause";
    const [profiles, logs] = await Promise.all([
      stageRows(name + "Profile", user.id, {}, "-created_date", 2),
      stageRows(name + "DailyLog", user.id, {}, "-date", 30),
    ]);
    const profile = profiles[0] || null;
    const field = stage === "pregnancy" ? "trimester" : "stage";
    if (profiles.length > 1 || (profile?.[field] && !menus[stage].includes(profile[field])) ||
        (profile?.care_focus != null && !Array.isArray(profile.care_focus)) ||
        new Set(logs.map(log => log.date)).size !== logs.length ||
        logs.some(log => !/^\d{4}-\d{2}-\d{2}$/.test(log.date) || !isValid(parseISO(log.date)))) {
      throw new Error("Care records unavailable");
    }
    return { profile, logs };
  }, [stage, user.id]);
  const state = useStageRead(user.id, load);
  if (!state.data) return <StageStatus state={state} />;
  const Tab = stage === "pregnancy" ? PregnancySupportTab : MenopauseSupportTab;
  return <Tab user={user} accountProfile={accountProfile} initial={state.data} section={section} onSection={onSection} />;
}

const stageCSS = `
.fw-stage {
  --ivory: ${C.sunk}; --surface: ${C.surface}; --plum: ${C.ink}; --mauve: ${C.slate};
  --border: ${C.hair}; --ivory-dark: #F2F0EB; --rose-dust: #7C475D;
  --rose-dust-light: #E7D4DC; --rose-dust-subtle: #F9F4F6;
  --sage: #456F5B; --shadow-sm: none;
}
.fw-stage-content { width: min(100%, 540px); margin: auto; padding: max(18px, env(safe-area-inset-top)) 16px calc(108px + env(safe-area-inset-bottom)); }
.fw-stage-content > header, .fw-stage-circle { display: flex; align-items: center; gap: 12px; }
.fw-stage h1 { font: 500 30px/1.2 'FemWell Editorial', Georgia, serif; color: ${C.ink}; margin: 0; }
.fw-stage button, .fw-stage-circle { min-height: 44px; }
.fw-stage .fw-stage-back { min-width: 44px; display: grid; place-items: center; background: white; border-radius: 50%; border: 1px solid ${C.hair}; }
.fw-stage-tabs,.fw-stage-tools { display: flex; gap: 6px; margin: 16px 0; }
.fw-stage-tabs button,.fw-stage-tools button { padding: 8px 14px; font-size: 14px; font-weight: 600; border-radius: 16px; background: white; border: 1px solid ${C.hair}; color: ${C.ink}; }
.fw-stage-tabs button { flex: 1; }
.fw-stage-tools { overflow-x: auto; scrollbar-width: thin; padding: 3px; }
.fw-stage-tools button { flex-shrink: 0; }
.fw-stage button[aria-pressed="true"] { background: #51444e; color: white; }
.fw-stage .fw-stage-circle { justify-content: space-between; margin-top: 20px; color: ${C.ink}; font-size: 14px; }
.fw-stage input:not([type="range"]), .fw-stage textarea, .fw-stage select { font-size: 16px !important; min-height: 44px; min-width: 0; }
.fw-stage input[type="range"] { width: 100%; min-height: 36px; accent-color: #51444e; }
.fw-stage [role="alert"] { color: #8a352c; margin: 12px 0; }
.fw-stage [role="alert"] button { text-decoration: underline; }
.fw-stage :focus-visible { outline: 2px solid ${C.ink} !important; outline-offset: 2px; }
`;
