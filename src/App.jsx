import { Toaster } from "@/components/ui/toaster"
import { PageLoader } from './components/common/LoadingSpinner';
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
// Sprint 10 — public partner-view route, mounted OUTSIDE the auth gate.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, memo, lazy, Suspense } from 'react';
import { base44 } from '@/api/base44Client';
import { flushPending } from '@/utils/pendingQueue';
import { withTimeout } from '@/utils/safeEntity';
import { pageScrollY } from '@/utils/useScrollLock';
import { needsStartupSchedule, scheduleNotifications } from '@/utils/notifications';
// next-themes removed — caused duplicate React instance (invalid hook call)
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import AccountResume from './components/common/AccountResume';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { getLoggerState, subscribeLoggerState, closeLogger } from './components/loggerState';
import LazyTool from './components/common/LazyTool';
const loadLogger = () => import('./components/UnifiedTabLogger');
const loadCalendar = () => import('./components/calendar/CalendarOverlay');
const loadMorningBriefSheet = () => import('./components/planner/MorningBriefSheet');
import { pickProfile, readProfileRows } from '@/utils/userProfile';
import { createStartupProfiles } from '@/utils/startupProfiles';


const Partner = lazy(() => import('./pages/Partner'));
const Health = lazy(() => import('./pages/Health'));
const AdminMigrations = lazy(() => import('./pages/AdminMigrations'));
const AdminJessConversations = lazy(() => import('./pages/AdminJessConversations'));
const PartnerSettings = lazy(() => import('./pages/PartnerSettings'));
const PartnerView = lazy(() => import('./pages/PartnerView'));
const Settings = lazy(() => import('./pages/Settings'));
const Terms = lazy(() => import('./pages/Terms'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Search = lazy(() => import('./pages/Search'));
const SealedLetters = lazy(() => import('./pages/SealedLetters'));

const { Layout, mainPage } = pagesConfig;
// The live route owns its data. Loading the clipboard preview wrapper here
// would also download its legacy tools before the first Planner interaction.
const Planner = lazy(() => import('./components/planner-elite/PlannerEliteShell'));
const Pages = { ...pagesConfig.Pages, Planner, PlannerElite: Planner };
const { SkinHair } = Pages;
const mainPageKey = mainPage ?? Object.keys(Pages)[0];

// KEEP-ALIVE — the primary nav-tab pages stay MOUNTED once visited (visibility-
// toggled) so returning to them is INSTANT: no remount, no refetch (every page
// here fetches raw on mount, so a remount = a full reload). Everything
// else routes normally (mount/unmount) through the animated swap below.
const KEEP_ALIVE = ["Today", "Lifestyle", "Profile"];
// Cached pages may own first-open overlays and scroll locks. Give each its
// exact visibility owner even while the page stays mounted for fast returns.
const KeepAlivePage = memo(function KeepAlivePage({ Comp, routeActive, accountId, startupProfiles }) {
  return <Comp routeActive={routeActive} accountId={accountId} startupProfiles={startupProfiles} />;
});
const PAGE_ALIASES = { CommunityMP8: "Community", terms: "Terms", privacy: "Privacy", SkinHairLegacy: "SkinHair" };
const pageNameFromPath = (pathname) => {
  const seg = pathname === "/" ? mainPageKey : pathname.replace(/^\//, "").split("/")[0];
  if (KEEP_ALIVE.includes(seg) && !["/" + seg, "/" + seg + "/"].includes(pathname)) return "";
  return PAGE_ALIASES[seg] || seg;
};

// The persistent tabs sit outside the normal, case-insensitive Router match.
// Canonicalise only a complete tab path, preserving the original deep link.
function AppRoute() {
  const { pathname, search, hash, state } = useLocation();
  const key = pathname.toLowerCase().replace(/\/$/, "");
  const tab = KEEP_ALIVE.find(name => key === "/" + name.toLowerCase());
  if (tab && pathname !== "/" + tab) {
    return <Navigate replace to={{ pathname: "/" + tab, search, hash }} state={state} />;
  }
  return <AuthenticatedApp />;
}

const LayoutWrapper = ({ children, currentPageName }) => Layout ?
  <Layout currentPageName={currentPageName}>{children}</Layout>
  : <>{children}</>;

// Sprint 8 — Morning Brief gating helpers.
// `localKey(uid)` returns the once-per-day localStorage key. Day-of is
// derived from local calendar components so a midnight BST flip doesn't
// hide today's brief from a user on the UK side of the dateline.
function morningBriefKey(uid) {
  if (!uid) return null;
  const d = new Date();
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `femwell_morning_brief_${uid}_${ymd}`;
}
function hasSeenMorningBrief(uid) {
  if (typeof window === "undefined" || !window.localStorage) return true;
  const k = morningBriefKey(uid);
  if (!k) return true;
  try { return window.localStorage.getItem(k) === "seen"; }
  catch { return true; }
}
function markMorningBriefSeen(uid) {
  if (typeof window === "undefined" || !window.localStorage) return;
  const k = morningBriefKey(uid);
  if (!k) return;
  try { window.localStorage.setItem(k, "seen"); } catch { /* swallow */ }
}

function confirmedStartupRecord(row) {
  return typeof row?.id === "string" && !!row.id.trim() && !row.error && !row.failed &&
    !row.partial && row.ok !== false && row.success !== false;
}

function confirmedStartupRows(rows, ownerId) {
  return Array.isArray(rows) && !rows.error && !rows.failed && !rows.partial &&
    rows.ok !== false && rows.success !== false &&
    rows.every(row => confirmedStartupRecord(row) && row.user_id === ownerId) &&
    new Set(rows.map(row => row.id)).size === rows.length;
}

async function verifyStartupOwner(ownerId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!confirmedStartupRecord(account) || account.id !== ownerId) throw new Error("Account unavailable");
  return account;
}

async function loadMorningBrief(authUser, readProfiles) {
  const user = authUser;
  if (!confirmedStartupRecord(user) || hasSeenMorningBrief(user.id)) return null;
  // A newer, empty profile row can sit above the user's completed one.
  const profiles = await withTimeout(readProfiles(), 6000, "Profile");
  if (!confirmedStartupRows(profiles, user.id)) return null;
  const verified = await verifyStartupOwner(user.id);
  return { user: verified, profile: pickProfile(profiles) };
}

const AuthenticatedApp = () => {
  const { user: authUser, isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const currentPageName = pageNameFromPath(location.pathname);

  // The three persistent tabs share the browser's one scroll position. Remember
  // each destination while its own page is visible, and remember history keys
  // separately so Back returns to the exact earlier place. Keep this in the
  // persistent router, not inside pages that can unmount or stay hidden.
  const scrollMemory = useRef({ route: null, y: 0, byKey: new Map(), byTab: new Map(), gesture: 0 });
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const remember = () => {
      const memory = scrollMemory.current;
      memory.y = pageScrollY();
      if (memory.route) {
        memory.byKey.set(memory.route.key, memory.y);
        if (KEEP_ALIVE.includes(memory.route.page)) memory.byTab.set(memory.route.page, memory.y);
      }
    };
    const beganGesture = () => { scrollMemory.current.gesture += 1; };
    window.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('wheel', beganGesture, { passive: true });
    window.addEventListener('touchstart', beganGesture, { passive: true });
    window.addEventListener('keydown', beganGesture);
    return () => { window.removeEventListener('scroll', remember); window.removeEventListener('wheel', beganGesture); window.removeEventListener('touchstart', beganGesture); window.removeEventListener('keydown', beganGesture); window.history.scrollRestoration = previous; };
  }, []);
  useLayoutEffect(() => {
    const memory = scrollMemory.current;
    const previous = memory.route;
    const next = { key: location.key, page: currentPageName, pathname: location.pathname };
    if (!previous) { memory.route = next; memory.y = window.scrollY; return; }
    if (previous.key === next.key && previous.page === next.page) return;
    memory.byKey.set(previous.key, memory.y);
    if (KEEP_ALIVE.includes(previous.page)) memory.byTab.set(previous.page, memory.y);
    memory.route = next;
    // Section/query choices within a room own their own position and focus.
    if (previous.pathname === next.pathname && navigationType !== 'POP') return;
    const target = navigationType === 'POP' && memory.byKey.has(next.key)
      ? memory.byKey.get(next.key)
      : KEEP_ALIVE.includes(next.page) ? (memory.byTab.get(next.page) ?? 0) : 0;
    memory.y = target;
    const gesture = memory.gesture;
    const focusAtArrival = document.activeElement;
    const frame = requestAnimationFrame(() => window.scrollTo(0, target));
    // A previous history position may exceed the temporary swap container's
    // height. Retry only that case after mount; never yank a new page or its
    // anchor back to the top after it deliberately positioned itself.
    const retry = target > 0 && navigationType === 'POP' && !location.hash && !KEEP_ALIVE.includes(next.page)
      ? window.setTimeout(() => {
          if (memory.route?.key === next.key && memory.gesture === gesture && document.activeElement === focusAtArrival && window.scrollY < target - 2) window.scrollTo(0, target);
        }, 390) : null;
    return () => { cancelAnimationFrame(frame); clearTimeout(retry); };
  }, [location.key, location.pathname, currentPageName, navigationType]);

  // Mount on first visit and retain only visited tabs.
  const [warm, setWarm] = useState(() => new Set([currentPageName]));
  useEffect(() => {
    setWarm((w) => (w.has(currentPageName) ? w : new Set(w).add(currentPageName)));
  }, [currentPageName]);
  // Keep the same sheet and in-flight read across eligible routes. A return
  // from onboarding needs fresh profile data, including any answers just saved.
  const [brief, setBrief] = useState(null);
  const briefRequest = useRef(null);
  const startupOwner = confirmedStartupRecord(authUser) && !isLoadingAuth && !isLoadingPublicSettings && !authError &&
    location.pathname !== "/PartnerView" ? authUser?.id : null;
  const briefOwner = startupOwner;
  const dismissBrief = () => {
    markMorningBriefSeen(briefOwner);
    briefRequest.current = null;
    setBrief(null);
  };
  const briefDay = new Date().toDateString();
  const initialEntry = useRef({ key: location.key, day: briefDay, name: currentPageName });
  const startup = useMemo(() => startupOwner && ["Today", "Profile"].includes(initialEntry.current.name)
    ? createStartupProfiles(startupOwner) : null, [startupOwner]);
  const firstTab = location.key === initialEntry.current.key && briefDay === initialEntry.current.day;
  useLayoutEffect(() => () => startup?.cancel(), [startup]);
  const readProfiles = useMemo(() => startup?.read || (() => readProfileRows(startupOwner)), [startup, startupOwner]);
  const onboarding = location.pathname === "/Onboarding";
  // A browser-modal brief would intercept gestures on a peer consent dialog.
  // Keep the day's brief available for the next eligible page.
  const peerArrival = /^Community|^PenPal/.test(currentPageName) ||
    (currentPageName.startsWith("Journal") && new URLSearchParams(location.search).has("open"));
  const briefVisible = !onboarding && !peerArrival && !["/LifestyleDetail", "/PartnerView"].includes(location.pathname);
  useEffect(() => {
    if (isLoadingAuth || authError || onboarding ||
        briefRequest.current?.owner !== briefOwner || briefRequest.current?.day !== briefDay) {
      briefRequest.current = null;
      setBrief(null);
    }
    if (!briefOwner || !briefVisible) return;
    if (!briefRequest.current) {
      briefRequest.current = {
        owner: briefOwner,
        day: briefDay,
        result: loadMorningBrief(authUser, readProfiles).catch(() => null),
      };
    }
    let cancelled = false;
    briefRequest.current.result.then((result) => {
      if (cancelled) return;
      setBrief(result && !hasSeenMorningBrief(result.user.id) ? { ...result, owner: briefOwner } : null);
    });
    return () => { cancelled = true; };
  }, [isLoadingAuth, authError, onboarding, briefVisible, briefOwner, briefDay, authUser, readProfiles]);
  // Shared links and public pages must not replay a viewer's queued records
  // or schedule device notifications. Only the signed-in app runs these tasks.
  useEffect(() => {
    if (!startupOwner) return;
    const replay = () => flushPending(base44, startupOwner).catch(() => {});
    window.addEventListener("online", replay);
    if (navigator.onLine) replay();
    return () => window.removeEventListener("online", replay);
  }, [startupOwner]);

  useEffect(() => {
    if (!needsStartupSchedule(startupOwner)) return;
    let cancelled = false;
    async function schedule() {
      const profiles = await readProfiles();
      if (cancelled || !confirmedStartupRows(profiles, startupOwner)) return;
      const profile = pickProfile(profiles);
      if (profile) await scheduleNotifications(profile, { ownerId: startupOwner, requestPermission: false });
    }
    schedule().catch(() => {});
    return () => { cancelled = true; };
  }, [startupOwner, readProfiles]);

  // One-time onboarding check after auth resolves (sessionStorage survives refreshes within session)
  useEffect(() => {
    if (!startupOwner || onboarding) return;
    const key = 'fw_ob_ok:' + authUser.id;
    try { if (sessionStorage.getItem(key) === '1') return; } catch { /* session storage unavailable */ }
    let cancelled = false;
    // Start the profile read alongside the morning brief and reminders so
    // overlapping startup consumers share one request. Navigation still waits
    // for the background check and a fresh account after the private reads.
    const profileRequest = withTimeout(readProfiles()).catch(() => null);
    const timeout = setTimeout(async () => {
      try {
        const user = authUser;
        const profiles = await profileRequest;
        if (cancelled || !confirmedStartupRows(profiles, user.id)) return;
        const isComplete = profiles.some(p => p?.onboarding_complete === true);
        const checkins = isComplete ? [] : await withTimeout(
          base44.entities.DailyCheckins.filter({ user_id: user.id }, "-date", 1)
        );
        if (cancelled || !confirmedStartupRows(checkins, user.id)) return;
        await verifyStartupOwner(user.id);
        if (cancelled) return;
        const hasData = checkins.length > 0;
        if (isComplete || hasData) {
          const primary = pickProfile(profiles);
          if (hasData && !isComplete) {
            const saved = await withTimeout(primary
              ? base44.entities.UserProfile.update(primary.id, { onboarding_complete: true })
              : base44.entities.UserProfile.create({ user_id: user.id, onboarding_complete: true }));
            if (cancelled || !confirmedStartupRecord(saved) || saved.user_id !== user.id || (primary && primary.id !== saved.id) ||
                saved.onboarding_complete !== true) return;
            await verifyStartupOwner(user.id);
          }
          if (!cancelled) sessionStorage.setItem(key, '1');
        } else {
          navigate('/Onboarding?mode=signup', { replace: true });
        }
      } catch {}
    }, 100);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [startupOwner, authUser, onboarding, navigate, readProfiles]);

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return <PageLoader />;
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      navigateToLogin();
      return null;
    }
  }

  // Persistent-shell routing — the ONE <Layout> (nav/sidebar/footer) lives ABOVE
  // the page transition so it never unmounts between routes (keeps the nav +
  // liquid pill mounted, kills double-Layout churn). `currentPageName` derived
  // at the top of the component.

  // Bare routes render with NO app shell (public partner view / admin tools).
  if (location.pathname === "/PartnerView") return <PartnerView />;
  if (location.pathname === "/admin/migrations") {
    return authUser?.role === "admin" ? <AdminMigrations key={authUser.id} accountId={authUser.id} /> : <Navigate to="/Today" replace />;
  }
  if (location.pathname === "/admin/jess-conversations") {
    return authUser?.role === "admin" ? <AdminJessConversations key={authUser.id} accountId={authUser.id} /> : <Navigate to="/Today" replace />;
  }

  // Render the main app
  return (
    <>
      {/* Sprint 8 — Morning Brief sits above the routed app on first
          open per day. Dismissal sets a localStorage flag so it stays
          gone until tomorrow. */}
      {brief && brief.owner === briefOwner && !authError && briefVisible && (
        <LazyTool
          key={brief.user.id}
          name="morning brief"
          loader={loadMorningBriefSheet}
          user={brief.user}
          profile={brief.profile}
          close={dismissBrief}
          onDismiss={dismissBrief}
        />
      )}
    {/* ONE persistent shell (nav/sidebar/footer) wraps the animated page swap.
        The page cross-fades; the nav stays put + its active pill migrates. */}
    <LayoutWrapper currentPageName={currentPageName}>
      {/* reducedMotion="user" → under prefers-reduced-motion framer drops the
          y-slide and the swap becomes a plain opacity cross-fade. */}
      <MotionConfig reducedMotion="user">
      {/* KEEP-ALIVE nav tabs — mounted on first visit, visibility-toggled so
          switching between them is INSTANT (no remount/refetch) and scroll
          position is preserved. The non-keep-alive routes swap below. */}
      {KEEP_ALIVE.map((name) => {
        const PageComp = Pages[name];
        if (!PageComp || !warm.has(name)) return null;
        const active = currentPageName === name;
        return (
          <div
            key={name}
            data-keepalive={name}
            aria-hidden={active ? undefined : true}
            style={{ display: active ? "block" : "none" }}
          >
            <Suspense fallback={<PageLoader />}>
              <KeepAlivePage Comp={PageComp} routeActive={active} accountId={authUser?.id}
                startupProfiles={active && firstTab ? startup?.start : undefined} />
            </Suspense>
          </div>
        );
      })}
      {/* Everything else: animated mount/unmount swap. Not rendered while on a
          keep-alive tab, so the active tab never double-mounts. */}
      {!KEEP_ALIVE.includes(currentPageName) && (
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.4, 0, 0.2, 1] } }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.12, ease: "easeIn" } }}
        >
          <Suspense fallback={<PageLoader />}>
          <Routes location={location}>
            {Object.entries(Pages).filter(([path]) => !KEEP_ALIVE.includes(path)).map(([path, Page]) => (
              <Route key={path} path={`/${path}`} element={<Page />} />
            ))}
            <Route path="/Health" element={<Health />} />
            <Route path="/health" element={<Navigate to="/Health" replace />} />
            <Route path="/SkinHair" element={<Navigate to="/Health" replace />} />
            <Route path="/SkinHairLegacy" element={<SkinHair />} />
            <Route path="/HealthDashboard" element={<Navigate to="/Health" replace />} />
            {["/CareBridge", "/Care-Bridge"].map(path => (
              <Route key={path} path={path} element={<Navigate replace
                to={{ pathname: "/DoctorExport", search: location.search, hash: location.hash }}
                state={{ ...location.state, careBridgeDirect: location.key === "default" }}
              />} />
            ))}
            <Route path="/PartnerSettings" element={<PartnerSettings />} />
            {/* Old Community addresses must pass the same age and preference checks. */}
            <Route path="/CommunityMP8" element={<Navigate to="/Community" replace />} />
            <Route path="/Settings" element={<Settings />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            {/* V3 sprint Task 4 — Search across journal/symptoms/meals/tasks. */}
            <Route path="/Search" element={<Search />} />
            <Route path="/SealedLetters" element={<SealedLetters />} />
            <Route path="*" element={<PageNotFound />} />
          </Routes>
          </Suspense>
        </motion.div>
      </AnimatePresence>
      )}
      </MotionConfig>
    </LayoutWrapper>
    </>
  );
};


function AppTools() {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated ? user?.id : null;
  return <ToolSession key={owner || "guest"} />;
}

function ToolSession() {
  const request = useSyncExternalStore(subscribeLoggerState, getLoggerState);
  const [loggerLoaded, setLoggerLoaded] = useState(false);
  const [calendarRequest, setCalendarRequest] = useState(null);
  useLayoutEffect(() => {
    if (request.open) setLoggerLoaded(true);
  }, [request.open]);
  useLayoutEffect(() => {
    const openCalendar = event => setCalendarRequest({
      logToday: event.detail?.logToday === true,
      opener: event.detail?.opener || document.activeElement,
    });
    window.addEventListener("fw_open_calendar", openCalendar);
    return () => {
      window.removeEventListener("fw_open_calendar", openCalendar);
      if (getLoggerState().open) closeLogger();
    };
  }, []);
  return (
    <>
      {(loggerLoaded || request.open) && <LazyTool loader={loadLogger} name="log"
        close={() => { setLoggerLoaded(false); closeLogger(); }} />}
      {calendarRequest && <LazyTool loader={loadCalendar} name="calendar"
        launch={calendarRequest} close={() => setCalendarRequest(null)}
        onDismiss={() => setCalendarRequest(current => current === calendarRequest ? null : current)} />}
    </>
  );
}

function App() {
  // The offline banner follows connectivity even before authentication.
  const [online, setOnline] = useState(() => typeof navigator !== "undefined" ? navigator.onLine : true);
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return (
    <AuthProvider>
      <AccountResume>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          {!online && (
            <div
              role="status"
              aria-live="polite"
              style={{
                position: "fixed", top: 0, left: 0, right: 0, zIndex: 9999,
                padding: "10px 16px", background: "#FFF1D6",
                borderBottom: "1px solid #F4B860", color: "#7A4A0A",
                fontSize: 13,
                textAlign: "center", fontWeight: 600,
              }}
            >
              You’re offline. Check your entries when you reconnect.
            </div>
          )}
          {/* Sprint 10 — /partner?code=… is a public share-view route.
              Sprint 12 batch 1 — /Privacy, /Terms, /privacy, /terms are
              also public so prospective users can read the policies
              before signing up. All four bypass AuthenticatedApp's
              loading spinner so a non-logged-in visitor doesn't get
              stuck on the auth screen. */}
          <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/partner" element={<Partner />} />
            <Route path="/Privacy" element={<Privacy />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/Terms"   element={<Terms />} />
            <Route path="/terms"   element={<Terms />} />
            <Route path="*" element={<AppRoute />} />
          </Routes>
          </Suspense>
        </Router>
        <Toaster />
        {/* Universal Logger — the proven programmatic writer for all 50+ openLogger()
            call-sites. Its "+" FAB is now retired (SHOW_LEGACY_FAB=false); the persistent
            top-bar calendar icon (Layout) is the single logging entry. */}
        <AppTools />
      </QueryClientProvider>
      </AccountResume>
    </AuthProvider>
  );
}

export default App
