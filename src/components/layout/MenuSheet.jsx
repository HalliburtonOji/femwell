import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import {
  Sun, Utensils, BookOpen, Book, Sparkles, Activity, HeartPulse,
  CalendarDays, LayoutGrid, Users, Search, Flower2,
  Settings, Stethoscope, UsersRound, LogOut, ChevronRight,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { settingsAccount } from "@/components/profile/profileData";
import { useScrollLock } from "@/utils/useScrollLock";
import { C, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";

// Routes that exist in App.jsx — anything else warns and routes to "/"
const KNOWN_ROUTES = new Set([
  "/", "/Today", "/Lifestyle", "/Profile", "/Nutrition", "/Journal",
  "/Pulse", "/Planner", "/ProgramsHub", "/SkinHair",
  "/LifeStageCare", "/Community", "/Saved", "/Deals", "/Events",
  "/Settings", "/DoctorExport", "/PartnerSettings", "/Explore", "/Search",
  "/Track", "/Onboarding", "/CycleSettings", "/Upgrade",
  "/Ideas", "/HouseWorldDemo",
  // Health letter hub (replaces /SkinHair, /LifeStageCare AND /HealthDashboard).
  // /HealthDashboard now redirects to /Health via App.jsx — kept out of the
  // whitelist so any stray nav link warns rather than silently 404s.
  "/Health",
]);

function safeRoute(path) {
  if (KNOWN_ROUTES.has(path)) return path;
  console.warn(`Route ${path} not yet implemented`);
  return "/";
}

const QUICK_TILES = [
  { label: "Nutrition", sub: "Log a meal",   icon: Utensils, route: "/Nutrition" },
  { label: "Journal",   sub: "Write a note", icon: BookOpen, route: "/Journal" },
  { label: "Lifestyle", sub: "Your feed",    icon: Book,     route: "/Lifestyle" },
  { label: "Assistant", sub: "Ask Jess",     icon: Sparkles, event: "fw_open_assistant" },
];

const PILLARS = [
  { label: "Track",    icon: Activity,     route: "/Track" },
  // Health (formerly /HealthDashboard "Your Health Story") now points to
  // the unified Health Letter page. There is exactly one Health entry across
  // the menu — duplicates were removed.
  { label: "Health",   icon: HeartPulse,   route: "/Health" },
  { label: "Pulse",    icon: HeartPulse,   route: "/Pulse" },
  { label: "Planner",  icon: CalendarDays, route: "/Planner" },
  { label: "Programs", icon: LayoutGrid,   route: "/ProgramsHub" },
];

// COMMUNITY_ROWS — the secondary row of menu links. Health intentionally
// lives ONLY in the PILLARS row above to avoid duplicate "Health" entries.
const COMMUNITY_ROWS = [
  { label: "Community",   icon: Users,      route: "/Community" },
  { label: "Journal",     icon: BookOpen,   route: "/Journal" },
  { label: "Explore",     icon: Search,     route: "/Explore" },
  { label: "Nutrition",   icon: Utensils,   route: "/Nutrition" },
];

const ACCOUNT_ROWS = [
  { label: "Settings",     icon: Settings,    route: "/Settings" },
  { label: "Care Bridge",  icon: Stethoscope, route: "/DoctorExport" },
  { label: "Partner Sync", icon: UsersRound,  route: "/PartnerSettings" },
];

const SECTION_HDR = {
  fontWeight: 600,
  fontSize: 12,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: C.slate,
  marginTop: 28,
  marginBottom: 8,
};

const TILE_BASE = {
  background: C.surface,
  borderRadius: 16,
  padding: 14,
  border: `1px solid ${C.hair}`,
  cursor: "pointer",
  textAlign: "left",
  display: "flex",
  flexDirection: "column",
  gap: 4,
  minHeight: 76,
  width: "100%",
};

const ROW_BASE = {
  display: "flex",
  alignItems: "center",
  gap: 14,
  padding: "16px",
  background: "transparent",
  border: "none",
  cursor: "pointer",
  width: "100%",
  textAlign: "left",
  minHeight: 56,
};

export default function MenuSheet({ open, onClose, returnFocusRef }) {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const { user } = useAuth();
  const ownerId = user?.id;
  const previousOwner = useRef(ownerId);
  const signOutRequest = useRef(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const sheetRef = useRef(null);
  const logRef = useRef(null);
  const signOutRef = useRef(null);
  const cancelRef = useRef(null);
  const wasOpen = useRef(false);
  const previousConfirmation = useRef(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const dragStartRef = useRef(null);

  // Lock body scroll while open (shared, ref-counted hook — replaces the old
  // ad-hoc document.body.style.overflow lock so locking is consistent across
  // overlays and survives nested sheets).
  useScrollLock(open);

  useLayoutEffect(() => {
    if (navigationType !== "POP" || !ownerId || location.state?.menuReturn !== ownerId) return;
    // A lazy route may keep the departing input mounted for several frames.
    // Restore focus once that input leaves, unless a new control took focus.
    const previous = document.activeElement;
    const restore = () => {
      if (document.activeElement === document.body) returnFocusRef?.current?.focus({ preventScroll: true });
    };
    if (previous === document.body) {
      restore();
      return;
    }
    const onLeave = event => {
      if (!event.relatedTarget) queueMicrotask(() => {
        if (!previous.isConnected) restore();
      });
    };
    previous?.addEventListener("focusout", onLeave, { once: true });
    const stop = () => previous?.removeEventListener("focusout", onLeave);
    const timeout = setTimeout(stop, 2000);
    return () => { clearTimeout(timeout); stop(); };
  }, [location.key, location.state, navigationType, ownerId, returnFocusRef]);

  useLayoutEffect(() => {
    if (open && previousOwner.current !== ownerId) onClose();
    previousOwner.current = ownerId;
    return () => { signOutRequest.current = null; };
  }, [open, ownerId, onClose]);

  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      logRef.current?.focus({ preventScroll: true });
    } else if (!open && wasOpen.current && document.activeElement === document.body) {
      returnFocusRef?.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open, returnFocusRef]);

  // Keep the five-slot nav interactive, but exclude the page and persistent
  // mini-player from keyboard navigation while the menu is covering them.
  useLayoutEffect(() => {
    if (!open) return;
    const siblings = [...(sheetRef.current?.parentElement?.children || [])].filter(element =>
      element !== sheetRef.current && !element.matches('nav[aria-label="Primary"], [role="presentation"]') && !element.inert);
    siblings.forEach(element => { element.inert = true; });
    return () => siblings.forEach(element => { element.inert = false; });
  }, [open]);

  useLayoutEffect(() => {
    if (open && confirmingSignOut !== previousConfirmation.current) {
      const target = confirmingSignOut ? cancelRef : signOutRef;
      target.current?.focus();
    }
    previousConfirmation.current = confirmingSignOut;
  }, [open, confirmingSignOut]);

  useEffect(() => {
    if (!open) return;

    const handleKey = (e) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (e.repeat) return;
        if (confirmingSignOut) {
          signOutRequest.current = null;
          setSigningOut(false);
          setSignOutError(false);
          setConfirmingSignOut(false);
        }
        else onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const buttons = sheet.querySelectorAll("button:not(:disabled)");
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const active = document.activeElement;
      if (!sheet.contains(active) || active === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose, confirmingSignOut]);

  // Reset state on close
  useEffect(() => {
    if (!open) {
      setConfirmingSignOut(false);
      setSigningOut(false);
      setSignOutError(false);
      setDragOffset(0);
      dragStartRef.current = null;
    }
  }, [open]);

  if (!open) return null;

  const go = (route) => {
    const destination = safeRoute(route);
    if (ownerId && destination !== location.pathname) {
      navigate(location, { replace: true, state: { ...location.state, menuReturn: ownerId } });
    }
    navigate(destination);
    onClose();
  };

  const openOverlay = (eventName) => {
    // The next overlay records its opener synchronously.
    returnFocusRef?.current?.focus({ preventScroll: true });
    onClose();
    window.dispatchEvent(new CustomEvent(eventName, {
      detail: eventName === "fw_open_calendar" ? { logToday: true } : undefined,
    }));
  };

  const handleSignOut = async () => {
    if (signOutRequest.current) return;
    const request = {};
    signOutRequest.current = request;
    setSigningOut(true);
    setSignOutError(false);
    try {
      if (!ownerId) throw new Error("Account unavailable");
      await settingsAccount(ownerId);
      if (signOutRequest.current !== request) return;
      await base44.auth.logout("/");
      if (signOutRequest.current === request) onClose();
    } catch {
      if (signOutRequest.current === request) setSignOutError(true);
    } finally {
      if (signOutRequest.current === request) {
        signOutRequest.current = null;
        setSigningOut(false);
      }
    }
  };

  // Drag-down to close
  const onTouchStart = (e) => {
    dragStartRef.current = { y: e.touches[0].clientY, t: Date.now() };
  };
  const onTouchMove = (e) => {
    if (!dragStartRef.current) return;
    const dy = e.touches[0].clientY - dragStartRef.current.y;
    if (dy > 0) setDragOffset(dy);
  };
  const onTouchEnd = () => {
    if (!dragStartRef.current) return;
    const dy = dragOffset;
    const dt = Date.now() - dragStartRef.current.t;
    const velocity = dt > 0 ? (dy / dt) * 1000 : 0;
    const sheet = sheetRef.current;
    const threshold = sheet ? sheet.offsetHeight * 0.4 : 240;
    if (dy > threshold || velocity > 300) {
      onClose();
    } else {
      setDragOffset(0);
    }
    dragStartRef.current = null;
  };

  return (
    <>
      {/* Scrim */}
      <div
        role="presentation"
        onClick={onClose}
        style={{
          // End the dim ABOVE the floating nav so the bottom nav stays visible
          // (and tappable) while the Menu is open — never cover it.
          position: "fixed", inset: "0 0 var(--fw-nav-h) 0", zIndex: 92,
          backgroundColor: "rgba(25,21,16,0.48)",
        }}
      />

      {/* Sheet — sits ABOVE the floating nav (bottom: var(--fw-nav-h)) so the
          nav stays visible below it; no fw-sheet-safe needed since the panel
          itself already ends above the nav. */}
      <div
        ref={sheetRef}
        className="fw-clean fw-menu-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        style={{
          position: "fixed", left: 0, right: 0, bottom: "var(--fw-nav-h)", zIndex: 93,
          backgroundColor: C.ground,
          color: C.ink,
          borderRadius: "24px 24px 0 0",
          maxHeight: "min(72dvh, calc(100dvh - var(--fw-nav-h) - 16px))",
          padding: "24px 24px 28px",
          overflowY: "auto",
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
          boxShadow: CLEAN_SHADOW,
          transform: `translateY(${dragOffset}px)`,
          transition: dragOffset === 0 ? "transform 200ms cubic-bezier(.2,.8,.2,1)" : "none",
        }}
      >
        <style>{CLEAN_CSS + `
          .fw-menu-sheet button:focus-visible { outline: 2px solid ${C.ink}; outline-offset: 2px; }
          @media (prefers-reduced-motion: reduce) { .fw-menu-sheet { transition: none !important; } }
        `}</style>
        {/* Drag handle */}
        <div
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => {
            dragStartRef.current = null;
            setDragOffset(0);
          }}
          style={{ display: "flex", justifyContent: "center", paddingBottom: 8, cursor: "grab" }}
        >
          <div style={{ width: 40, height: 4, borderRadius: 9999, backgroundColor: C.faint }} />
        </div>

        <h2 style={{
          fontWeight: 600, fontSize: 28, color: C.ink,
          margin: "16px 0 12px",
        }}>
          Menu
        </h2>

        {/* QUICK ACTIONS */}
        <p style={SECTION_HDR}>QUICK ACTIONS</p>

        <button
          ref={logRef}
          onClick={() => openOverlay("fw_open_calendar")}
          style={{
            width: "100%", minHeight: 64,
            background: C.ink, color: C.surface,
            border: "none", borderRadius: 16, padding: "0 18px",
            display: "flex", alignItems: "center", gap: 12, cursor: "pointer", textAlign: "left",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1 }}>
            <Sun size={22} aria-hidden="true" />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontWeight: 500, fontSize: 18 }}>Log today</span>
                <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 9999, backgroundColor: C.goldHair }} />
              </div>
              <div style={{ fontWeight: 400, fontSize: 12, color: C.surface }}>
                Check in, meals, symptoms
              </div>
            </div>
          </div>
        </button>

        <button
          onClick={() => go("/Search")}
          style={{ ...ROW_BASE, marginTop: 8, background: C.surface, borderRadius: 16, border: `1px solid ${C.hair}` }}
        >
          <Search size={22} aria-hidden="true" />
          <span style={{ flex: 1, fontWeight: 500, fontSize: 16, color: C.ink }}>Search</span>
          <ChevronRight size={16} aria-hidden="true" style={{ color: C.slate }} />
        </button>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
          {QUICK_TILES.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.label}
                onClick={() => t.event ? openOverlay(t.event) : go(t.route)}
                style={TILE_BASE}
              >
                <Icon size={22} aria-hidden="true" style={{ color: C.ink }} />
                <div style={{ fontWeight: 500, fontSize: 14, color: C.ink }}>
                  {t.label}
                </div>
                <div style={{ fontWeight: 400, fontSize: 12, color: C.slate }}>
                  {t.sub}
                </div>
              </button>
            );
          })}
        </div>

        {/* DAILY PILLARS */}
        <p style={SECTION_HDR}>DAILY PILLARS</p>
        <div className="grid grid-cols-2 min-[480px]:grid-cols-4" style={{ gap: 8 }}>
          {PILLARS.map((p) => {
            const Icon = p.icon;
            return (
              <button key={p.label} onClick={() => go(p.route)} style={{ ...TILE_BASE, minHeight: 76, justifyContent: "center" }}>
                <Icon size={22} aria-hidden="true" style={{ color: C.ink }} />
                <div style={{ fontWeight: 500, fontSize: 14, color: C.ink }}>
                  {p.label}
                </div>
              </button>
            );
          })}
        </div>

        {/* COMMUNITY & CONTENT */}
        <p style={SECTION_HDR}>A WORLD TO TRY</p>
        <button onClick={() => go("/HouseWorldDemo")} style={{ ...ROW_BASE, background: C.surface, borderRadius: 18, border: `1px solid ${C.hair}` }}>
          <Flower2 size={23} aria-hidden="true" style={{ color: C.ink }} />
          <span style={{ flex: 1 }}><strong style={{ display: "block", color: C.ink, fontSize: 16 }}>Your house · preview</strong><small style={{ color: C.slate, fontSize: 12 }}>Jess, a pet and the garden</small></span>
          <ChevronRight size={17} aria-hidden="true" style={{ color: C.slate }} />
        </button>

        {/* COMMUNITY & CONTENT */}
        <p style={SECTION_HDR}>COMMUNITY &amp; CONTENT</p>
        <div>
          {COMMUNITY_ROWS.map((r, i) => {
            const Icon = r.icon;
            const isLast = i === COMMUNITY_ROWS.length - 1;
            return (
              <button
                key={r.label}
                onClick={() => go(r.route)}
                style={{
                  ...ROW_BASE,
                  borderBottom: isLast ? "none" : `1px solid ${C.hair}`,
                }}
              >
                <Icon size={22} aria-hidden="true" style={{ color: C.ink }} />
                <span style={{ flex: 1, fontWeight: 400, fontSize: 16, color: C.ink }}>
                  {r.label}
                </span>
                <ChevronRight size={16} aria-hidden="true" style={{ color: C.slate }} />
              </button>
            );
          })}
        </div>

        {/* ACCOUNT & TOOLS */}
        <p style={SECTION_HDR}>ACCOUNT &amp; TOOLS</p>
        <div>
          {ACCOUNT_ROWS.map((r) => {
            const Icon = r.icon;
            return (
              <button
                key={r.label}
                onClick={() => go(r.route)}
                style={{
                  ...ROW_BASE,
                  borderBottom: `1px solid ${C.hair}`,
                }}
              >
                <Icon size={22} aria-hidden="true" style={{ color: C.ink }} />
                <span style={{ flex: 1, fontWeight: 400, fontSize: 16, color: C.ink }}>
                  {r.label}
                </span>
                <ChevronRight size={16} aria-hidden="true" style={{ color: C.slate }} />
              </button>
            );
          })}

          {/* Sign out (destructive) */}
          {!confirmingSignOut ? (
            <button
              ref={signOutRef}
              onClick={() => setConfirmingSignOut(true)}
              style={ROW_BASE}
            >
              <LogOut size={22} aria-hidden="true" style={{ color: C.crimson }} />
              <span style={{ flex: 1, fontWeight: 400, fontSize: 16, color: C.crimson }}>
                Sign out
              </span>
            </button>
          ) : (
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div role="status" style={{ fontSize: 14, color: C.ink }}>
                Are you sure?
              </div>
              {signOutError && <p role="alert">We couldn’t sign you out. Try again.</p>}
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={handleSignOut}
                  disabled={signingOut}
                  style={{
                    background: C.crimson, color: C.surface,
                    border: "none", borderRadius: 9999,
                    padding: "10px 18px", minHeight: 44,
                    fontWeight: 600, fontSize: 14,
                    cursor: "pointer",
                  }}
                >
                  {signingOut ? "Signing out…" : "Yes, sign out"}
                </button>
                <button
                  ref={cancelRef}
                  onClick={() => {
                    signOutRequest.current = null;
                    setSigningOut(false);
                    setSignOutError(false);
                    setConfirmingSignOut(false);
                  }}
                  style={{
                    background: "transparent", color: C.ink,
                    border: "none", borderRadius: 9999,
                    padding: "10px 18px", minHeight: 44,
                    fontWeight: 500, fontSize: 14,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
