import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { format, isValid, parseISO } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { pickProfile } from "@/utils/userProfile";
import { readExportRows } from "@/utils/readExportRows";
import { safeWrite, withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import TeenSafetyNudge from "@/components/compliance/TeenSafetyNudge";

async function verifyOwner(expectedId) {
  const user = await withTimeout(base44.auth.me({ fresh: true }));
  if (!user?.id || (expectedId && user.id !== expectedId)) return null;
  return user.id;
}

async function readProfile(ownerId) {
  const rows = await readExportRows("UserProfile", ownerId);
  if (rows.some(row => row.error || row.success === false)) throw new Error("Profile unavailable");
  return (await verifyOwner(ownerId)) ? pickProfile(rows) : null;
}

const today = () => format(new Date(), "yyyy-MM-dd");
const validDate = value => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value)) && value <= today());
const validLength = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function matches(row, values) {
  return row.cycle_avg_length === values.cycle_avg_length &&
    row.period_length === values.period_length &&
    (row.last_period_start_date || null) === (values.last_period_start_date || null);
}

function LengthField({ id, label, min, max, value, onChange }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id}>{label}</label>
        <strong>{value} days</strong>
      </div>
      <input id={id} type="range" min={min} max={max} value={value}
        aria-valuetext={value + " days"} onChange={e => onChange(Number(e.target.value))}
        className="w-full" style={{ accentColor: C.crimson }} />
      <div className="flex justify-between text-sm" style={{ color: C.slate }} aria-hidden="true">
        <span>{min}</span><span>{max}</span>
      </div>
    </div>
  );
}

export default function CycleSettings() {
  const { user } = useAuth();
  return <CycleForm key={user?.id} ownerId={user?.id} />;
}

function CycleForm({ ownerId }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [profile, setProfile] = useState(null);
  const [cycleLength, setCycleLength] = useState(28);
  const [periodLength, setPeriodLength] = useState(5);
  const [lastPeriod, setLastPeriod] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("loading");
  const saving = useRef(false);
  const mounted = useRef(false);
  const pending = useRef(null);
  const invalidDate = !validDate(lastPeriod);
  const invalidLengths = !validLength(cycleLength, 21, 40) || !validLength(periodLength, 2, 10);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const verified = ownerId && await verifyOwner(ownerId);
        if (!active) return;
        const current = verified && await readProfile(verified);
        if (!active) return;
        if (!current) throw new Error("Profile unavailable");
        setProfile(current);
        setCycleLength(Number(current.cycle_avg_length || 28));
        setPeriodLength(Number(current.period_length || 5));
        const date = current.last_period_start_date || "";
        setLastPeriod(typeof date === "string" && isValid(parseISO(date)) ? date.slice(0, 10) : String(date));
        setStatus("ready");
      } catch {
        if (active) setStatus("loadError");
      }
    }
    load();
    return () => { active = false; };
  }, [attempt, ownerId]);

  useEffect(() => {
    if (status !== "saved") return;
    const timer = setTimeout(() => setStatus("ready"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  function back() {
    // Profile uses a router link. Older pages use same-origin document links.
    if (location.key !== "default" || window.history.state?.idx > 0 ||
        (window.history.length > 1 && document.referrer.startsWith(window.location.origin + "/"))) {
      navigate(-1);
    } else {
      navigate("/Profile", { replace: true });
    }
  }

  function resetProfile() {
    if (!mounted.current) return;
    pending.current = null;
    setProfile(null);
    setCycleLength(28);
    setPeriodLength(5);
    setLastPeriod("");
    setStatus("loadError");
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!profile || saving.current || status === "saved" || invalidLengths || invalidDate || !validDate(lastPeriod)) return;
    saving.current = true;
    setStatus("saving");
    const patch = {
      cycle_avg_length: cycleLength,
      period_length: periodLength,
      last_period_start_date: lastPeriod || null,
    };
    try {
      if (!await verifyOwner(ownerId)) return resetProfile();
      if (!mounted.current) return;
      let current = await readProfile(ownerId);
      if (!mounted.current) return;
      if (current?.id !== profile.id) return resetProfile();
      // A previous attempt may have reached the server before its response failed.
      if (!matches(current, patch)) {
        if (!matches(current, profile)) return resetProfile();
        if (!pending.current) {
          pending.current = base44.entities.UserProfile.update(profile.id, patch).catch(error => {
            pending.current = null;
            return { error };
          });
        }
        const result = await safeWrite(pending.current);
        if (!mounted.current) return;
        if (result?.error || result?.success === false) {
          pending.current = null;
          throw new Error("Save unconfirmed");
        }
        if ((result?.id && result.id !== profile.id) ||
            (result?.user_id && result.user_id !== ownerId)) return resetProfile();
        current = await readProfile(ownerId);
        if (!mounted.current) return;
        if (current?.id !== profile.id) return resetProfile();
        if (!matches(current, patch)) throw new Error("Save unconfirmed");
      }
      pending.current = null;
      setProfile(current);
      setStatus("saved");
      window.dispatchEvent(new Event("femwell:profile-updated"));
    } catch {
      if (mounted.current) {
        const verified = await verifyOwner(ownerId).catch(() => null);
        if (!verified) return resetProfile();
        if (mounted.current) setStatus("saveError");
      }
    } finally {
      saving.current = false;
    }
  }

  return (
    <div className="fw-clean fw-cycle-settings min-h-screen"
      style={{ ...CLEAN_BG, color: C.ink, paddingBottom: "calc(32px + env(safe-area-inset-bottom))" }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-cycle-settings :focus-visible { outline: 3px solid ${C.crimson}; outline-offset: 3px; }
        .fw-cycle-settings input[type=range] { height: 44px; background: transparent; }
        .fw-cycle-settings input[type=range]::-webkit-slider-runnable-track {
          height: 6px; background: ${C.slate}; border-radius: 3px;
        }
        .fw-cycle-settings input[type=range]::-webkit-slider-thumb {
          width: 28px; height: 28px; margin-top: -11px; background: ${C.crimson}; box-shadow: none;
        }
        .fw-cycle-settings input[type=date]::-webkit-date-and-time-value { text-align: left; }
      `}</style>
      <div className="max-w-md mx-auto px-4" style={{ paddingTop: "calc(24px + env(safe-area-inset-top))" }}>
        <header className="pb-6 flex items-center gap-3">
          <button type="button" aria-label="Back" onClick={back}
            className="w-11 h-11 shrink-0 rounded-full grid place-items-center"
            style={{ background: C.surface, border: "1px solid " + C.hair }}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <h1 className="fw-display" style={{ filter: "none" }}>Cycle Settings</h1>
        </header>

        <TeenSafetyNudge profile={profile} surface="cycle" />
        <div className="rounded-2xl p-5" style={{ background: C.surface, boxShadow: CLEAN_SHADOW }}>
          {status === "loading" && <p role="status">Loading your cycle settings…</p>}
          {status === "loadError" && (
            <div className="space-y-4">
              <p role="alert">We couldn’t open your cycle settings. Check your account and try again.</p>
              <button type="button" className="min-h-11 underline" onClick={() => {
                setStatus("loading");
                setAttempt(n => n + 1);
              }}>Try again</button>
            </div>
          )}
          {profile && (
            <form onSubmit={handleSave} onChange={() => setStatus("ready")}>
              <fieldset disabled={status === "saving"} className="min-w-0 space-y-5">
                <fieldset disabled={!!pending.current} className="min-w-0 space-y-5">
                  <LengthField id="cycle-length" label="Average cycle length" min={21} max={40}
                    value={cycleLength} onChange={setCycleLength} />
                  <LengthField id="period-length" label="Period duration" min={2} max={10}
                    value={periodLength} onChange={setPeriodLength} />
                  <div>
                    <label htmlFor="last-period" className="block mb-2">Last period start date</label>
                    <input id="last-period" type="date" value={lastPeriod} max={today()} aria-invalid={invalidDate}
                      onChange={e => setLastPeriod(e.target.value)}
                      className="block w-full min-w-0 min-h-11 rounded-xl px-3 text-base"
                      style={{ background: C.sunk, border: "1px solid " + C.slate, color: C.ink }} />
                  </div>
                </fieldset>
                {invalidDate && <p role="alert">Choose today or an earlier date, or clear the date.</p>}
                {invalidLengths && <p role="alert">Check the cycle length and period duration before saving.</p>}
                {status === "saveError" && (
                  <p role="alert">We couldn’t confirm your changes. Please try again.</p>
                )}
                <button type="submit" disabled={status === "saved" || invalidDate || invalidLengths}
                  className="w-full min-h-12 rounded-xl font-semibold"
                  style={{ background: C.ink, color: C.surface }}>
                  {status === "saved" ? "Saved" : status === "saving" ? "Saving…" : "Save changes"}
                </button>
                <span className="sr-only" role="status">
                  {status === "saved" ? "Cycle settings saved" : status === "saving" ? "Saving cycle settings" : ""}
                </span>
              </fieldset>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
