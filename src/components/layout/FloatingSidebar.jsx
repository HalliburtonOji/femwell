import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { createPageUrl } from "@/utils";
import { motion, useReducedMotion } from "framer-motion";
import { C, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { useScrollLock } from "@/utils/useScrollLock";
import {
  Sun, Compass, User, BookOpen, Newspaper, Utensils, X, Map, Activity, HeartPulse, Users, CalendarDays
} from "lucide-react";

const NAV = [
  { label: "Today",     icon: Sun,          page: "Today" },
  { label: "Nutrition", icon: Utensils,     page: "Nutrition" },
  { label: "Programs",  icon: Map,          page: "ProgramsHub" },
  { label: "Planner",   icon: CalendarDays, page: "Planner" },
  { label: "Explore",   icon: Compass,      page: "Explore" },
  { label: "Lifestyle", icon: BookOpen,     page: "Lifestyle" },
  { label: "Community", icon: Users,        page: "Community" },
  { label: "Journal",   icon: Newspaper,    page: "Journal" },
  { label: "Pulse",     icon: Activity,     page: "Pulse" },
  { label: "Health",    icon: HeartPulse,   page: "Health" },
  { label: "Profile",   icon: User,         page: "Profile" },
];

/* ── Desktop sidebar ───────────────────────────────────────────────────────── */
function DesktopSidebar({ currentPageName }) {
  return (
    <aside
      className="hidden lg:flex flex-col fixed top-0 left-0 bottom-0 w-64 z-30"
      style={{
        backgroundColor: "var(--surface)",
        borderRight: "1px solid var(--border)",
        boxShadow: "var(--shadow-sm)",
        paddingTop: "env(safe-area-inset-top)",
      }}
    >
      {/* Brand */}
      <div className="px-7 pt-10 pb-7" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
        <div
          className="w-10 h-10 rounded-2xl flex items-center justify-center mb-4"
          style={{ backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)" }}
        >
          <span style={{ color: "var(--rose-dust)", fontSize: "1.1rem", fontWeight: 600, }}>F</span>
        </div>
        <h2
          className="text-xl font-bold leading-tight"
          style={{ color: "var(--plum)", letterSpacing: "-0.02em" }}
        >
          FemWell
        </h2>
        <p className="text-xs mt-1" style={{ color: "var(--mauve)", }}>
          Private wellness
        </p>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-4 py-5 space-y-0.5 overflow-y-auto">
        {NAV.map(({ label, icon: Icon, page }) => {
          const active = currentPageName === page;
          return (
            <Link
              key={page}
              to={createPageUrl(page)}
              className="flex items-center gap-3.5 px-4 py-3 rounded-2xl transition-all duration-150 group"
              style={{
                backgroundColor: active ? "var(--plum)" : "transparent",
                color: active ? "white" : "var(--mauve)",
              }}
              onMouseEnter={e => { if (!active) { e.currentTarget.style.backgroundColor = "var(--ivory-dark)"; e.currentTarget.style.color = "var(--plum)"; }}}
              onMouseLeave={e => { if (!active) { e.currentTarget.style.backgroundColor = "transparent"; e.currentTarget.style.color = "var(--mauve)"; }}}
            >
              <Icon className="w-4 h-4 flex-shrink-0" strokeWidth={active ? 2 : 1.5} />
              <span className="font-medium text-sm" style={{ letterSpacing: "0.005em" }}>
                {label}
              </span>
              {active && (
                <div
                  className="ml-auto w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: "rgba(255,255,255,0.5)" }}
                />
              )}
            </Link>
          );
        })}
      </nav>

      <div className="px-7 py-5" style={{ borderTop: "1px solid var(--border-subtle)" }}>
        <p className="text-xs" style={{ color: "var(--mauve-light)", }}>
          FemWell · Your wellness, your way
        </p>
      </div>
    </aside>
  );
}

const QUICK_ACTIONS = [
  { label: "Nutrition",  sub: "Log a meal",       icon: Utensils,  page: "Nutrition" },
  { label: "Journal",   sub: "Write a note",      icon: Newspaper, page: "Journal" },
  { label: "Lifestyle", sub: "Your feed",          icon: BookOpen,  page: "Lifestyle" },
  { label: "Assistant", sub: "Ask your guide",     icon: Compass,   page: null, isAssistant: true },
];

/* ── Mobile ─────────────────────────────────────────────────────────────────── */
export default function FloatingSidebar({ currentPageName, mode = "full", openQuickLog }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const openerRef = useRef(null);
  const reduceMotion = useReducedMotion();
  useScrollLock(open);

  useLayoutEffect(() => {
    setOpen(false);
  }, [location.key, user?.id]);

  useLayoutEffect(() => {
    if (navigationType !== "POP" || !user?.id || location.state?.drawerReturn !== user.id) return;
    const restore = () => {
      const button = document.querySelector('button[aria-label="Open programme menu"]');
      if (!button) return;
      if (document.activeElement === document.body) button.focus({ preventScroll: true });
      observer.disconnect();
    };
    const observer = new MutationObserver(restore);
    observer.observe(document.body, { childList: true, subtree: true });
    restore();
    const timer = window.setTimeout(() => observer.disconnect(), 2000);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [location.key, location.state, navigationType, user?.id]);

  useEffect(() => {
    const openDrawer = () => {
      if (dialogRef.current?.open) return;
      const target = document.activeElement;
      openerRef.current = target === document.body
        ? document.querySelector('button[aria-label="Open programme menu"]') : target;
      setOpen(true);
    };
    const onHistory = () => setOpen(false);
    window.addEventListener("open-nav-drawer", openDrawer);
    window.addEventListener("popstate", onHistory);
    return () => {
      window.removeEventListener("open-nav-drawer", openDrawer);
      window.removeEventListener("popstate", onHistory);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const opener = openerRef.current;
    dialog.showModal();
    closeRef.current.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      if (opener?.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  const close = () => {
    // Restore the toolbar trigger before another overlay records its opener.
    dialogRef.current.close();
    if (openerRef.current?.isConnected && document.activeElement === document.body) {
      openerRef.current.focus({ preventScroll: true });
    }
    setOpen(false);
  };

  const followLink = event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (user?.id) navigate(location, { replace: true, state: { ...location.state, drawerReturn: user.id } });
    close();
  };

  const trapTab = (event) => {
    if (event.key !== "Tab") return;
    const controls = event.currentTarget.querySelectorAll("button:not(:disabled), a[href]");
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="fw-clean fw-program-drawer"
      aria-label="Programme menu"
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={trapTab}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      style={{
        position: "fixed", inset: 0, margin: 0, padding: 0, border: 0,
        width: "100%", height: "100%", maxWidth: "none", maxHeight: "none",
        background: "rgba(25,21,16,.35)", overflow: "hidden",
      }}
    >
      <style>{CLEAN_CSS + ".fw-program-drawer::backdrop{background:transparent}"}</style>
      <motion.div
        initial={reduceMotion ? false : { y: "100%" }} animate={{ y: 0 }}
        transition={{ type: "spring", damping: 30, stiffness: 320 }}
        className="absolute bottom-0 left-0 right-0 mx-auto fw-sheet-scroll"
        style={{
          backgroundColor: C.ground,
          borderRadius: "28px 28px 0 0",
          maxHeight: "88%",
          scrollPaddingTop: 60,
          maxWidth: 520,
          boxShadow: CLEAN_SHADOW,
          color: C.ink,
        }}
      >
        <header className="sticky top-0 z-10 flex items-center justify-between px-4 py-2" style={{ background: C.ground }}>
          <h2 className="text-lg">Quick actions</h2>
          <button ref={closeRef} type="button" aria-label="Close programme menu"
            className="grid h-11 w-11 place-items-center rounded-full"
            style={{ background: C.surface, border: `1px solid ${C.hair}` }} onClick={close}>
            <X aria-hidden="true" size={20} />
          </button>
        </header>

        <div style={{ padding: "8px 16px 20px" }}>
          {/* Log today — full width */}
          <button
            type="button"
            onClick={() => { close(); openQuickLog?.("cycle", openerRef.current); }}
            className="flex items-center gap-3.5 w-full mb-2.5 text-left cursor-pointer"
            style={{ borderRadius: 18, padding: "16px 18px", backgroundColor: C.ink }}
          >
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ backgroundColor: "rgba(255,255,255,0.15)" }}>
              <Sun aria-hidden="true" className="w-5 h-5" style={{ color: C.surface }} />
            </div>
            <div>
              <p className="text-sm" style={{ color: C.surface, marginBottom: 2 }}>Log today</p>
              <p className="text-xs" style={{ color: C.ground }}>Check in, meals, symptoms</p>
            </div>
          </button>

          {/* 2-col grid of 4 quick links */}
          <div className="grid grid-cols-2 gap-2 mb-4">
            {QUICK_ACTIONS.map(({ label, sub, icon: Icon, page, isAssistant }) => {
              const sharedStyle = {
                display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6,
                borderRadius: 16, padding: 12, backgroundColor: C.surface, border: `1px solid ${C.hair}`,
                textDecoration: "none", textAlign: "left", minWidth: 0, overflowWrap: "anywhere",
              };
              const inner = (
                <>
                  <Icon aria-hidden="true" size={20} color={C.crimson} />
                  <div style={{ minWidth: 0 }}>
                    <strong className="text-sm" style={{ color: C.ink }}>{label}</strong>
                    <p className="text-xs" style={{ color: C.slate }}>{sub}</p>
                  </div>
                </>
              );
              if (isAssistant) {
                return (
                  <button key="assistant" type="button"
                    onClick={() => {
                      close();
                      window.dispatchEvent(new CustomEvent("fw_open_assistant", { detail: {} }));
                      }}
                    style={{ ...sharedStyle, cursor: "pointer" }}>
                    {inner}
                  </button>
                );
              }
              return (
                <Link key={page} to={createPageUrl(page)} onClick={followLink} style={sharedStyle}>
                  {inner}
                </Link>
              );
            })}
          </div>

          {/* Divider */}
          <div style={{ height: 1, backgroundColor: C.hair, marginBottom: 14 }} />

          {/* Section: Navigate */}
          <h2 className="text-lg mb-2">Navigate</h2>
          <nav aria-label="Navigate" className="grid grid-cols-3 gap-2">
            {NAV.map(({ label, icon: Icon, page }) => {
              const active = currentPageName === page;
              return (
                <Link
                  key={page}
                  to={createPageUrl(page)}
                  aria-current={active ? "page" : undefined}
                  onClick={followLink}
                  style={{
                    display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
                    borderRadius: 14, padding: "12px 8px",
                    backgroundColor: active ? C.ink : C.surface,
                    border: `1px solid ${active ? C.ink : C.hair}`,
                    color: active ? C.surface : C.ink,
                    textDecoration: "none", minHeight: 44, overflowWrap: "anywhere",
                  }}
                >
                  <Icon aria-hidden="true" size={18} strokeWidth={active ? 2 : 1.5} />
                  <span className="text-xs font-semibold text-center">{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </motion.div>
    </dialog>
  );
}
