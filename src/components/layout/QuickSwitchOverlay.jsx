import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { useScrollLock } from "@/utils/useScrollLock";
import { withTimeout } from "@/utils/safeEntity";
import { settingsAccount } from "@/components/profile/profileData";
import { C, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { motion, useReducedMotion } from "framer-motion";
import { base44 } from "@/api/base44Client";
import { createPageUrl } from "@/utils";
import { BookOpen, Compass, Map, MessageCircle, Sparkles, Utensils, X, Zap } from "lucide-react";

const PAGE_META = {
  Today:       { label: "Today" },
  Nutrition:   { label: "Nutrition" },
  ProgramsHub: { label: "Programs" },
  Explore:     { label: "Explore" },
  Lifestyle:   { label: "Lifestyle" },
  Journal:     { label: "Journal" },
  Profile:     { label: "Profile" },
};

export default function QuickSwitchOverlay(props) {
  const { user } = useAuth();
  if (!user?.id) return null;
  return <AccountSwitch key={user.id} {...props} ownerId={user.id} />;
}

function AccountSwitch({ currentPageName, openQuickLog, ownerId }) {
  const { key } = useLocation();
  const trigger = useRef(null);
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [recentPages, setRecentPages] = useState([]);
  const [continueHref, setContinueHref] = useState(createPageUrl("ProgramsHub"));
  const [continueLabel, setContinueLabel] = useState("Continue Program");
  const [resetHref, setResetHref] = useState(createPageUrl("Explore"));
  const [assistantName, setAssistantName] = useState("Jess");
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useScrollLock(open);

  useLayoutEffect(() => { setOpen(false); }, [key]);
  useLayoutEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const opener = trigger.current;
    element.showModal();
    closeButton.current.focus({ preventScroll: true });
    return () => {
      if (element.open) element.close();
      if (opener?.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true });
    };
  }, [open]);

  const close = () => {
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  };

  useEffect(() => {
    const storageKey = "quick_switch_recent_pages:" + encodeURIComponent(ownerId);
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
      const previous = Array.isArray(value) ? value.filter(page => typeof page === "string" && Object.hasOwn(PAGE_META, page)) : [];
      const next = [...new Set([currentPageName, ...previous])].filter(page => Object.hasOwn(PAGE_META, page)).slice(0, 6);
      localStorage.setItem(storageKey, JSON.stringify(next));
      setRecentPages(next.filter(page => page !== currentPageName));
    } catch { setRecentPages([]); }
  }, [currentPageName, ownerId]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setReadError(false);
    setContinueHref("/ProgramsHub");
    setContinueLabel("Continue Program");
    setResetHref("/Explore");
    setAssistantName("Jess");
    const load = async () => {
      await settingsAccount(ownerId);
      if (!active) return;
      const [programs, userPrograms, contentItems, profiles] = await Promise.all([
        withTimeout(base44.entities.Programs.list("-created_date", 50)),
        withTimeout(base44.entities.UserPrograms.filter({ user_id: ownerId }, "-created_date", 50)),
        withTimeout(base44.entities.ContentItems.list("-created_date", 40)),
        withTimeout(base44.entities.UserProfile.filter({ user_id: ownerId }, "-updated_date", 5)),
      ]);
      if (!active) return;
      await settingsAccount(ownerId);
      if (!active) return;
      if (![programs, userPrograms, contentItems, profiles].every(Array.isArray) ||
          [...profiles, ...userPrograms].some(row => row?.user_id !== ownerId)) throw new Error("Account unavailable");

      const profile = profiles[0];
      if (typeof profile?.ai_assistant_name === "string") setAssistantName(profile.ai_assistant_name.trim() || "Jess");
      const nextProgram = userPrograms
        .filter(row => row.status === "active" || row.is_saved)
        .sort((a, b) => String(b.last_activity_date || "").localeCompare(String(a.last_activity_date || "")))[0];
      const program = programs.find(row => row?.id && row.id === nextProgram?.program_id);
      const day = Number(nextProgram?.current_day || 1);
      if (program?.program_key && Number.isSafeInteger(day) && day > 0) {
        setContinueHref("/ProgramDay?" + new URLSearchParams({ key: program.program_key, day }));
        setContinueLabel("Day " + day);
      }
      const reset = contentItems
        .filter(row => row?.content_key && ["BREATHWORK", "MEDITATION"].includes(row.content_type) &&
          (!row.user_id || row.user_id === ownerId) && (!row.access_tier || row.access_tier === "free") &&
          Number(row.duration_minutes) > 0)
        .sort((a, b) => a.duration_minutes - b.duration_minutes)[0];
      if (reset) setResetHref("/ContentPlayer?" + new URLSearchParams({ key: reset.content_key }));
    };
    load().catch(() => { if (active) setReadError(true); });
    return () => { active = false; };
  }, [open, ownerId, attempt]);

  const shortcuts = useMemo(() => [
    { label: continueLabel, href: continueHref, icon: <Map className="h-3.5 w-3.5" /> },
    { label: resetHref === "/Explore" ? "Explore resets" : "A short reset",  href: resetHref,    icon: <Zap className="h-3.5 w-3.5" /> },
    { label: "Log meal",     href: createPageUrl("Nutrition"), icon: <Utensils className="h-3.5 w-3.5" /> },
    { label: "Write journal",href: createPageUrl("Journal"),   icon: <BookOpen className="h-3.5 w-3.5" /> },
    { label: "Lifestyle",    href: createPageUrl("Lifestyle"), icon: <Compass className="h-3.5 w-3.5" /> },
    { label: assistantName,  href: null, isAssistant: true, icon: <MessageCircle className="h-3.5 w-3.5" /> },
  ], [continueHref, continueLabel, resetHref, assistantName]);

  return (
    <>
      {/* Trigger — plum circle, bottom-right */}
      <button
        type="button" ref={trigger} aria-label="Open Quick Switch" aria-haspopup="dialog"
        aria-expanded={open} onClick={() => setOpen(true)}
        className="fixed z-50 flex items-center justify-center active:scale-95 transition-all duration-200"
        style={{
          bottom: 24,
          right: 20,
          width: 44,
          height: 44,
          borderRadius: "9999px",
          backgroundColor: "var(--plum)",
          border: "none",
          boxShadow: "var(--shadow-md)",
          cursor: "pointer",
        }}
      >
        <Sparkles className="h-4 w-4" style={{ color: "white" }} />
      </button>

      {open && <dialog ref={dialog} aria-label="Quick Switch" className="fw-clean fw-switch"
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => { if (event.target === event.currentTarget) close(); }}
        style={{ position: "fixed", inset: 0, width: "100%", height: "100%", maxWidth: "none",
          maxHeight: "none", padding: 0, margin: 0, border: 0, background: "rgba(25,21,16,.35)" }}>
        <style>{CLEAN_CSS + ".fw-switch::backdrop{background:transparent}.fw-switch :is(a,button){min-height:44px;overflow-wrap:anywhere}"}</style>
        <motion.div initial={reduced ? false : { y: "100%" }} animate={{ y: 0 }}
          transition={{ type: "spring", damping: 28, stiffness: 300 }}
          className="absolute inset-x-0 bottom-0 rounded-t-3xl fw-sheet-scroll"
          style={{ background: C.surface, color: C.ink, maxHeight: "88dvh",
            padding: "1.5rem 1.25rem max(2rem, env(safe-area-inset-bottom))" }}>
              <div className="mx-auto max-w-2xl">
                {/* Handle */}
                <div className="w-8 h-1 rounded-full mx-auto mb-5" style={{ backgroundColor: "var(--border)" }} />

                <div className="flex items-center justify-between mb-5">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--mauve)", }}>
                      Always available
                    </p>
                    <h2 className="text-lg font-semibold" style={{ color: "var(--plum)", }}>
                      Quick Switch
                    </h2>
                  </div>
                  <button
                    ref={closeButton} type="button" aria-label="Close Quick Switch" onClick={close}
                    className="w-9 h-9 flex items-center justify-center rounded-full transition-colors"
                    style={{ backgroundColor: "var(--ivory-dark)", color: "var(--mauve)" }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Log today */}
                <button
                  onClick={() => { close(); openQuickLog?.(); }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    height: 56,
                    borderRadius: "9999px",
                    backgroundColor: "var(--rose-dust)",
                    color: "white",
                    fontSize: "15px",
                    fontWeight: 600,
                    border: "none",
                    cursor: "pointer",
                    marginBottom: "16px",
                    width: "100%",
                  }}
                >
                  Log today
                </button>

                {readError && <p role="alert">Some shortcuts couldn’t load. <button onClick={() => setAttempt(n => n + 1)}>Try again</button></p>}
                {/* Shortcuts grid */}
                <div className="grid grid-cols-3 gap-2.5 md:grid-cols-6">
                  {shortcuts.map((s) => {
                    const sharedStyle = { backgroundColor: "var(--ivory)", border: "1px solid var(--border-subtle)", color: "var(--plum)", textDecoration: "none" };
                    const inner = (
                      <>
                        <div className="w-8 h-8 flex items-center justify-center rounded-xl" style={{ backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)" }}>{s.icon}</div>
                        <p className="text-xs font-medium leading-tight" style={{ color: "var(--plum)" }}>{s.label}</p>
                      </>
                    );
                    if (s.isAssistant) {
                      return (
                        <button key="assistant"
                          onClick={() => { close(); window.dispatchEvent(new CustomEvent("fw_open_assistant", { detail: { ownerId } })); }}
                          className="flex flex-col items-center gap-2 p-3.5 rounded-2xl transition-all duration-150 text-center"
                          style={sharedStyle}>
                          {inner}
                        </button>
                      );
                    }
                    return (
                      <Link key={s.href} to={s.href} onClick={close}
                        className="flex flex-col items-center gap-2 p-3.5 rounded-2xl transition-all duration-150 text-center"
                        style={sharedStyle}
                        onMouseEnter={e => { e.currentTarget.style.backgroundColor = "var(--ivory-dark)"; }}
                        onMouseLeave={e => { e.currentTarget.style.backgroundColor = "var(--ivory)"; }}>
                        {inner}
                      </Link>
                    );
                  })}
                </div>

                {/* Recent pages */}
                {recentPages.length > 0 && (
                  <div className="mt-5">
                    <p className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: "var(--mauve)", }}>
                      Recent
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {recentPages.filter((p) => PAGE_META[p]).slice(0, 5).map((p) => (
                        <Link
                          key={p}
                          to={createPageUrl(p)} onClick={close}
                          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium transition-colors"
                          style={{
                            backgroundColor: "var(--ivory)",
                            border: "1px solid var(--border)",
                            color: "var(--plum)",
                            }}
                        >
                          {PAGE_META[p].label}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
        </motion.div>
      </dialog>}
    </>
  );
}
