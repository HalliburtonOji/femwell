import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { readExportRows } from "@/utils/readExportRows";
import { useAuth } from "@/lib/AuthContext";
import { readSettingsProfile, saveSettingsProfile, settingsAccount } from "@/components/profile/profileData";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import {
  ArrowLeft, User as UserIcon, Bell, Lock, Database, Info,
  Download, FileText, ChevronRight, Heart, Check,
} from "lucide-react";
import SettingsCard from "../components/settings/SettingsCard";
import SettingsToggle from "../components/settings/SettingsToggle";
import NotificationSheet from "@/components/notifications/NotificationSheet";
import {
  downloadBlob, todayStamp, toCsv, cycleDayFor, withinLastMonths,
} from "@/lib/settingsExport";

const SETTINGS_CSS = `
#main-content > .fw-settings { background-image: none !important; }
.fw-settings {
  --surface: ${C.surface}; --plum: ${C.ink}; --mauve: ${C.slate}; --rose-dust: #813147;
  --ivory: ${C.surface}; --border: ${C.hair}; --shadow-sm: ${CLEAN_SHADOW};
}
.fw-settings :is(button, a, [role="switch"]) { min-height: 44px; }
.fw-settings :is(button, a, input, textarea, [role="switch"]):focus-visible { outline: 2px solid ${C.ink}; outline-offset: 2px; }
.fw-settings input, .fw-settings textarea { font-size: 16px !important; background: ${C.sunk} !important; }
.fw-settings section { background: ${C.surface} !important; border-color: ${C.hair} !important; box-shadow: ${CLEAN_SHADOW} !important; }
.fw-settings section > :is(header, footer) { background: ${C.surface} !important; border-color: ${C.hair} !important; }
.fw-settings section p { font-size: 14px !important; line-height: 1.45; }
.fw-settings nav button[aria-current] { background: #504252 !important; color: ${C.surface} !important; }
.fw-settings nav button { justify-content: center; }
@media (max-width: 767px) {
  .fw-settings nav { display: flex; flex-wrap: wrap; gap: 4px; }
  .fw-settings nav button { width: auto !important; flex: 1 1 30%; gap: 5px !important; padding: 8px 5px !important; }
  .fw-settings nav button svg:last-child:not(:first-child) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .fw-settings *, .fw-settings *::before, .fw-settings *::after { transition: none !important; animation: none !important; }
}
`;

const APP_VERSION = "1.9.0";

const SECTIONS = [
  { id: "account",       label: "Account",       icon: UserIcon },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "privacy",       label: "Privacy",       icon: Lock },
  { id: "data",          label: "Data",          icon: Database },
  { id: "about",         label: "About",         icon: Info },
];

const DEFAULT_NOTIFS = {
  daily_checkin_reminder:      true,
  cycle_prediction_alerts:     true,
  educational_content_weekly:  true,
  community_replies:           true,
  marketing_emails:            false,
};

// ── Shared styles ────────────────────────────────────────────────────────────
const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "1.5px solid var(--border)",
  fontSize: 14,
  color: "var(--plum)",
  backgroundColor: "var(--surface)",
  outline: "none",
  boxSizing: "border-box",
};
const labelStyle = {
  display: "block",
  fontSize: 11,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.1em",
  color: "var(--mauve)",
  marginBottom: 6,
};
const primaryBtn = {
  padding: "9px 18px",
  borderRadius: 9999,
  backgroundColor: "var(--rose-dust)",
  color: "white",
  fontSize: 13,
  fontWeight: 700,
  border: "none",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};
const secondaryBtn = {
  ...primaryBtn,
  backgroundColor: "var(--surface)",
  color: "var(--rose-dust)",
  border: "1.5px solid var(--border)",
};

// ── Nav sidebar ──────────────────────────────────────────────────────────────
function SettingsSidebar({ active, onSelect }) {
  return (
    <nav
      aria-label="Settings sections"
      style={{
        backgroundColor: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 16,
        padding: 8,
        boxShadow: "var(--shadow-sm)",
        position: "sticky",
        top: 90,
      }}
    >
      {SECTIONS.map(({ id, label, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            onClick={() => onSelect(id)}
            aria-current={isActive ? "page" : undefined}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              width: "100%",
              padding: "10px 12px",
              borderRadius: 10,
              border: "none",
              cursor: "pointer",
              marginBottom: 2,
              backgroundColor: isActive ? "var(--plum)" : "transparent",
              color: isActive ? "var(--ivory)" : "var(--plum)",
              fontSize: 13,
              fontWeight: 600,
              textAlign: "left",
            }}
          >
            <Icon className="w-4 h-4" />
            <span style={{ flex: 1 }}>{label}</span>
            {!isActive && <ChevronRight className="w-3.5 h-3.5" style={{ opacity: 0.4 }} />}
          </button>
        );
      })}
    </nav>
  );
}

function SettingsSave({ user, profile, onProfileChange, patch, onSavingChange }) {
  const [status, setStatus] = useState("");
  const lock = useRef(null);
  const savedPatch = useRef(null);
  const timer = useRef(null);
  useLayoutEffect(() => () => {
    lock.current = null;
    clearTimeout(timer.current);
  }, []);

  const save = async () => {
    if (!user || lock.current) return;
    const request = {};
    const active = () => lock.current === request;
    lock.current = request;
    onSavingChange?.(true);
    clearTimeout(timer.current);
    setStatus("saving");
    try {
      const saved = await saveSettingsProfile(user, profile, patch, active);
      if (!active()) return;
      onProfileChange(saved);
      window.dispatchEvent(new CustomEvent("femwell:profile-updated", { detail: { ownerId: user.id } }));
      savedPatch.current = JSON.stringify(patch);
      setStatus("saved");
      timer.current = setTimeout(() => setStatus(""), 2200);
    } catch {
      if (active()) setStatus("failed");
    } finally {
      if (active()) {
        lock.current = null;
        onSavingChange?.(false);
      }
    }
  };

  return <>
    {status === "failed" && <span role="alert">Couldn’t confirm your changes. Try again.</span>}
    {status === "saved" && savedPatch.current === JSON.stringify(patch) && <span role="status"><Check size={16} /> Saved</span>}
    <button onClick={save} disabled={status === "saving"} style={primaryBtn}>
      {status === "saving" ? "Saving…" : "Save Changes"}
    </button>
  </>;
}

// ── Account section ──────────────────────────────────────────────────────────
function AccountSection({ user, profile, onProfileChange }) {
  const [form, setForm] = useState({
    display_name:   profile?.display_name || "",
    birthday:       profile?.birthday || "",
    location_city:  profile?.location_city || "",
    bio:            profile?.bio || "",
  });

  useEffect(() => {
    setForm({
      display_name:   profile?.display_name || "",
      birthday:       profile?.birthday || "",
      location_city:  profile?.location_city || "",
      bio:            profile?.bio || "",
    });
  }, [profile?.id]);

  return (
    <SettingsCard
      title="Account"
      description="Your basic profile information."
      footer={<SettingsSave user={user} profile={profile} onProfileChange={onProfileChange} patch={form} />}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <label style={labelStyle} htmlFor="st-display">Display name</label>
          <input
            id="st-display"
            value={form.display_name}
            onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
            placeholder="How should we call you?"
            style={inputStyle}
          />
        </div>

        <div>
          <label style={labelStyle} htmlFor="st-email">Email (read-only)</label>
          <input
            id="st-email"
            value={user?.email || ""}
            readOnly
            style={{ ...inputStyle, backgroundColor: "var(--surface)", color: "var(--mauve)", cursor: "not-allowed" }}
          />
        </div>

        <div>
          <label style={labelStyle} htmlFor="st-bday">Birthday</label>
          <input
            id="st-bday"
            type="date"
            value={form.birthday}
            onChange={(e) => setForm((f) => ({ ...f, birthday: e.target.value }))}
            style={inputStyle}
          />
        </div>

        <div>
          <label style={labelStyle} htmlFor="st-city">Location</label>
          <input
            id="st-city"
            value={form.location_city}
            onChange={(e) => setForm((f) => ({ ...f, location_city: e.target.value }))}
            placeholder="City"
            style={inputStyle}
          />
        </div>

        <div>
          <label style={labelStyle} htmlFor="st-bio">Bio</label>
          <textarea
            id="st-bio"
            value={form.bio}
            onChange={(e) => e.target.value.length <= 200 && setForm((f) => ({ ...f, bio: e.target.value }))}
            rows={3}
            placeholder="A short bio (max 200 chars)"
            style={{ ...inputStyle, resize: "vertical" }}
          />
          <p style={{ fontSize: 11, color: "var(--mauve)", textAlign: "right", marginTop: 4 }}>
            {form.bio.length}/200
          </p>
        </div>
      </div>
    </SettingsCard>
  );
}

// ── Notifications section ────────────────────────────────────────────────────
function notificationPrefs(profile) {
  let value = profile?.notification_preferences;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  const prefs = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
  for (const [key, fallback] of Object.entries(DEFAULT_NOTIFS)) {
    if (typeof prefs[key] !== "boolean") prefs[key] = fallback;
  }
  return prefs;
}

function NotificationsSection({ user, profile, onProfileChange }) {
  const [inboxOpen, setInboxOpen] = useState(false);
  const inboxButton = useRef(null);
  const reminderLink = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigationType();
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState(() => notificationPrefs(profile));

  useEffect(() => {
    setPrefs(notificationPrefs(profile));
  }, [profile?.id, user.id]);

  useLayoutEffect(() => {
    if (navigation !== "POP") return;
    if (location.state?.reminderReturn === user.id) {
      reminderLink.current?.focus({ preventScroll: true });
    } else if (location.state?.notificationReturn === user.id) {
      // WebKit can still be releasing the sheet's focus trap during a fast Back.
      const frame = requestAnimationFrame(() => {
        if (document.activeElement === document.body && inboxButton.current?.isConnected) {
          inboxButton.current.focus({ preventScroll: true });
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [location.state, navigation, user.id]);

  function rememberLauncher(key) {
    navigate(location, { replace: true, state: { ...location.state, reminderReturn: null, notificationReturn: null, [key]: user.id } });
  }

  const toggles = [
    ["daily_checkin_reminder",     "Daily check-in reminder",   "A reminder to log how you’re feeling."],
    ["cycle_prediction_alerts",    "Cycle prediction alerts",   "Heads-up before your period or fertile window."],
    ["educational_content_weekly", "Weekly educational content", "New articles and programs matched to your phase."],
    ["community_replies",          "Community replies",         "Get notified when someone replies to your posts."],
    ["marketing_emails",           "Marketing emails",          "Occasional product news and offers."],
  ];

  return (
    <SettingsCard
      title="Notifications"
      description="Choose what you want to hear from us."
      footer={<SettingsSave user={user} profile={profile} onProfileChange={onProfileChange}
        onSavingChange={setSaving} patch={{ notification_preferences: prefs }} />}
    >
      <button ref={inboxButton} type="button" onClick={() => setInboxOpen(true)}
        aria-haspopup="dialog" aria-expanded={inboxOpen} style={{ ...primaryBtn, minHeight: 44, marginBottom: 16 }}>
        <Bell size={16} aria-hidden /> View notifications
      </button>
      <NotificationSheet open={inboxOpen} userId={user?.id} opener={inboxButton.current}
        onNavigate={() => rememberLauncher("notificationReturn")}
        onClose={() => setInboxOpen(false)} />
      <Link ref={reminderLink} to="/Settings?section=privacy&panel=reminders" state={{ ...location.state, fromNotifications: true }}
        onClick={event => {
          if (!event.defaultPrevented && !event.button && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
            rememberLauncher("reminderReturn");
          }
        }}
        style={{ color: C.ink, display: "flex", alignItems: "center", gap: 8, minHeight: 44, marginBottom: 8 }}>
        Set reminder times <ChevronRight size={17} aria-hidden />
      </Link>
      <fieldset disabled={saving} style={{ display: "flex", flexDirection: "column", border: 0, padding: 0, minWidth: 0, gap: 2 }}>
        {toggles.map(([key, label, desc]) => (
          <SettingsToggle
            key={key}
            label={label}
            description={desc}
            checked={prefs[key] ?? DEFAULT_NOTIFS[key]}
            onChange={(v) => setPrefs((p) => ({ ...p, [key]: v }))}
          />
        ))}
      </fieldset>
    </SettingsCard>
  );
}

// ── Privacy section ──────────────────────────────────────────────────────────
// Sprint C C2 + C4 — consent settings card and real cascade-deletion
// component plug into this section directly.
import ConsentSettingsCard from "@/components/compliance/ConsentSettingsCard";
import AccountDeletionCard from "@/components/compliance/AccountDeletionCard";
import DataExportCard from "@/components/DataExportCard";
import RemindersCard from "@/components/RemindersCard";
import AnalyticsConsentCard from "@/components/compliance/AnalyticsConsentCard";

function PrivacySection({ user, profile, onProfileChange, focusReminders }) {
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState({
    profile_is_public:               !!profile?.profile_is_public,
    allow_anonymous_community_posts: profile?.allow_anonymous_community_posts ?? true,
    show_in_circle_finder:           !!profile?.show_in_circle_finder,
  });

  useEffect(() => {
    setPrefs({
      profile_is_public:               !!profile?.profile_is_public,
      allow_anonymous_community_posts: profile?.allow_anonymous_community_posts ?? true,
      show_in_circle_finder:           !!profile?.show_in_circle_finder,
    });
  }, [profile?.id]);

  return (
    <>
      <SettingsCard
        title="Privacy"
        description="Control what others can see and how your data is used."
        footer={<SettingsSave user={user} profile={profile} onProfileChange={onProfileChange} patch={prefs} onSavingChange={setSaving} />}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <SettingsToggle
            label="Public profile"
            disabled={saving}
            description="Allow other members to see your display name and bio."
            checked={prefs.profile_is_public}
            onChange={(v) => setPrefs((p) => ({ ...p, profile_is_public: v }))}
          />
          <SettingsToggle
            label="Anonymous community posts"
            disabled={saving}
            description="Keep your name hidden when you post anonymously."
            checked={prefs.allow_anonymous_community_posts}
            onChange={(v) => setPrefs((p) => ({ ...p, allow_anonymous_community_posts: v }))}
          />
          <SettingsToggle
            label="Show in Circle Finder"
            disabled={saving}
            description="Appear as a match suggestion for support circles."
            checked={prefs.show_in_circle_finder}
            onChange={(v) => setPrefs((p) => ({ ...p, show_in_circle_finder: v }))}
          />
        </div>
      </SettingsCard>

      {/* Sprint 12 batch 1 — analytics opt-out + privacy contact line. */}
      <AnalyticsConsentCard user={user} profile={profile} onProfileChange={onProfileChange} />

      {/* Sprint C C2 — six GDPR consent toggles, persisted to UserProfile. */}
      <ConsentSettingsCard user={user} profile={profile} onChange={onProfileChange} />

      {/* V3 sprint Task 7 — notification preferences + scheduling. */}
      <RemindersCard user={user} profile={profile} onProfileChange={onProfileChange} focusOnMount={focusReminders} />

      {/* Account export with a companion HTML summary. */}
      <DataExportCard user={user} />

      <AccountDeletionCard key={profile?.id || user.id} user={user} profile={profile} />
    </>
  );
}

// ── Data section ─────────────────────────────────────────────────────────────
function DataSection({ user, profile }) {
  const [busy, setBusy] = useState(null);

  const [error, setError] = useState("");
  const lock = useRef(null);
  useLayoutEffect(() => {
    setBusy(null);
    setError("");
    return () => { lock.current = null; };
  }, [user?.id]);

  const runExport = async format => {
    if (!user?.id || lock.current) return;
    const request = {};
    lock.current = request;
    setError("");
    setBusy(format);
    try {
      await settingsAccount(user.id);
      if (profile && profile.user_id !== user.id) throw new Error("Account changed");
      if (lock.current !== request) return;
      const entities = ["CycleEvents", "DailyCheckins", "SymptomLogs"];
      if (format === "json") entities.push("HabitLogs", "MedicationLogs");
      const rows = await Promise.all(entities.map(name => readExportRows(name, user.id, () => lock.current === request)));
      if (lock.current !== request) return;
      const latest = await readSettingsProfile(user.id);
      if (lock.current !== request) return;
      const account = await settingsAccount(user.id);
      if (lock.current !== request) return;
      if (format === "json") exportJson(rows, latest, account);
      else exportCsv(rows, latest);
    } catch {
      if (lock.current === request) setError("Couldn’t prepare your file. Try again when you’re connected.");
    } finally {
      if (lock.current === request) {
        lock.current = null;
        setBusy(null);
      }
    }
  };

  const exportJson = ([cycles, dailyCheckins, symptomLogs, habitLogs, medLogs], profile, account) => {
    const payload = {
      exported_at: new Date().toISOString(),
      app_version: APP_VERSION,
      user: {
        id:    account.id,
        email: account.email,
        display_name: profile?.display_name || null,
      },
      profile: profile || null,
      cycles,
      daily_checkins: dailyCheckins,
      symptom_logs:   symptomLogs,
      habit_logs:     habitLogs,
      medication_logs: medLogs,
      completed_sessions: profile?.completed_sessions || [],
      favorite_sessions:  profile?.favorite_sessions  || [],
    };

    downloadBlob(
      JSON.stringify(payload, null, 2),
      `femwell-data-${todayStamp()}.json`,
      "application/json",
    );
  };

  const exportCsv = ([cycles, checkins, symptomLogs], profile) => {
    const recentCheckins  = withinLastMonths(checkins, 12, "date");
    const recentCycles    = withinLastMonths(cycles, 12, "date");
    const recentSymptoms  = withinLastMonths(symptomLogs, 12, "date");

    // Build an index: date -> { flow, mood, energy, symptoms[] }
    const byDate = {};
    const upsert = (date) => {
      if (!byDate[date]) byDate[date] = { date, cycle_day: "", flow: "", mood: "", energy: "", symptoms: "" };
      return byDate[date];
    };

    recentCycles.forEach((c) => {
      const row = upsert(c.date);
      if (c.flow_level) row.flow = c.flow_level;
    });
    recentCheckins.forEach((c) => {
      const row = upsert(c.date);
      if (c.mood   != null) row.mood   = c.mood;
      if (c.energy != null) row.energy = c.energy;
    });
    const symptomsByDate = {};
    recentSymptoms.forEach((s) => {
      if (!symptomsByDate[s.date]) symptomsByDate[s.date] = [];
      symptomsByDate[s.date].push(s.symptom_type);
    });
    Object.entries(symptomsByDate).forEach(([date, list]) => {
      const row = upsert(date);
      row.symptoms = list.join("; ");
    });

    // Fill cycle_day
    const cycleLen = Number(profile?.cycle_avg_length) || 28;
    const lastPeriod = profile?.last_period_start_date || null;
    Object.values(byDate).forEach((r) => {
      const day = cycleDayFor(r.date, lastPeriod, cycleLen);
      if (Number.isFinite(day) && day > 0) r.cycle_day = day;
    });

    const rows = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
    const csv = toCsv(rows, ["date", "cycle_day", "flow", "mood", "energy", "symptoms"]);
    downloadBlob(csv, `femwell-logs-${todayStamp()}.csv`, "text/csv");
  };

  return (
    <SettingsCard
      title="Data"
      description="Download your account and activity records."
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {error && <p role="alert">{error}</p>}
        <button onClick={() => runExport("json")} disabled={!!busy} style={{ ...primaryBtn, justifyContent: "center", width: "100%", opacity: busy === "json" ? 0.6 : 1 }}>
          <Download className="w-4 h-4" /> {busy === "json" ? "Preparing…" : "Export to JSON"}
        </button>
        <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: -2, marginBottom: 4 }}>
          Profile, cycles, check-ins, symptoms, habits, medication and sessions.
        </p>

        <button onClick={() => runExport("csv")} disabled={!!busy} style={{ ...secondaryBtn, justifyContent: "center", width: "100%", opacity: busy === "csv" ? 0.6 : 1 }}>
          <FileText className="w-4 h-4" /> {busy === "csv" ? "Preparing…" : "Export to CSV"}
        </button>
        <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: -2 }}>
          Last 12 months — date, cycle day, flow, mood, energy, symptoms.
        </p>
      </div>
    </SettingsCard>
  );
}

// ── About section ────────────────────────────────────────────────────────────
function AboutSection() {
  return (
    <SettingsCard title="About" description="App information and legal.">
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 13, color: "var(--plum)", fontWeight: 600 }}>App version</span>
          <span style={{ fontSize: 12, color: "var(--mauve)", }}>{APP_VERSION}</span>
        </div>

        <Link to="/terms"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderRadius: 12, backgroundColor: "var(--surface)", border: "1px solid var(--border)", textDecoration: "none" }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--plum)", }}>Terms of Service</span>
          <ChevronRight className="w-4 h-4" style={{ color: "var(--rose-dust)" }} />
        </Link>

        <Link to="/privacy"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderRadius: 12, backgroundColor: "var(--surface)", border: "1px solid var(--border)", textDecoration: "none" }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--plum)", }}>Privacy Policy</span>
          <ChevronRight className="w-4 h-4" style={{ color: "var(--rose-dust)" }} />
        </Link>

        <p style={{ fontSize: 12, color: "var(--mauve)", textAlign: "center", marginTop: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
          Made with <Heart className="w-3.5 h-3.5" style={{ color: "var(--rose-dust)", fill: "var(--rose-dust)" }} /> for women everywhere
        </p>
      </div>
    </SettingsCard>
  );
}

// ── Main Settings page ───────────────────────────────────────────────────────
export default function Settings() {
  const { user } = useAuth();
  if (!user?.id) return <p role="alert">Sign in to open Settings.</p>;
  return <AccountSettings key={user.id} ownerId={user.id} />;
}

function AccountSettings({ ownerId }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const section = params.get("section");
  const focusReminders = section === "reminders" || (section === "privacy" && params.get("panel") === "reminders");
  const active = focusReminders ? "privacy" : SECTIONS.some(s => s.id === section) ? section : "account";
  const setActive = id => navigate({ pathname: location.pathname, search: "?section=" + id },
    { replace: true, state: location.state });

  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setFailed(false);
    setUser(null);
    setProfile(null);
    (async () => {
      try {
        const account = await settingsAccount(ownerId);
        if (!current) return;
        const selected = await readSettingsProfile(account.id);
        if (!current) return;
        setUser(account);
        setProfile(selected);
      } catch {
        if (current) setFailed(true);
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => { current = false; };
  }, [attempt, ownerId]);

  const back = () => location.state?.fromProfile || location.state?.fromNotifications ? navigate(-1) : navigate("/Profile");

  return (
    <div className="min-h-screen pb-28 fw-clean fw-settings" style={CLEAN_BG}>
      <style>{CLEAN_CSS}{SETTINGS_CSS}</style>
      <header className="max-w-4xl mx-auto px-4" style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 54 }}>
        <button onClick={back} aria-label={location.state?.fromNotifications ? "Back to notifications" : "Back to Profile"} style={{ display: "grid", placeItems: "center", width: 44, borderRadius: 24, background: C.surface, color: C.ink }}>
          <ArrowLeft size={18} />
        </button>
        <h1 style={{ fontSize: 28, margin: 0 }}>Settings</h1>
      </header>
      <div className="max-w-4xl mx-auto px-4 pt-5">
        {failed ? (
          <div role="alert">Your settings couldn’t load. <button onClick={() => setAttempt(n => n + 1)}>Try again</button></div>
        ) : loading ? (
          <div className="flex justify-center py-10">
            <div className="w-7 h-7 rounded-full border-2 border-t-transparent animate-spin"
              style={{ borderColor: "var(--border)", borderTopColor: "var(--rose-dust)" }} />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[220px,1fr] gap-4">
            {/* Mobile section selector */}
            <div className="md:hidden" style={{ marginBottom: 8 }}>
              <SettingsSidebar active={active} onSelect={setActive} />
            </div>
            <div className="hidden md:block">
              <SettingsSidebar active={active} onSelect={setActive} />
            </div>

            {/* Content pane */}
            <div>
              {active === "account" && (
                <AccountSection user={user} profile={profile} onProfileChange={setProfile} />
              )}
              {active === "notifications" && (
                <NotificationsSection user={user} profile={profile} onProfileChange={setProfile} />
              )}
              {active === "privacy" && (
                <PrivacySection
                  focusReminders={focusReminders}
                  user={user}
                  profile={profile}
                  onProfileChange={setProfile}
                />
              )}
              {active === "data" && (
                <DataSection user={user} profile={profile} />
              )}
              {active === "about" && <AboutSection />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
