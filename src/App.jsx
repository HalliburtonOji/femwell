import { Toaster } from "@/components/ui/toaster"
import { PageLoader } from './components/common/LoadingSpinner';
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
// Sprint 10 — public partner-view route, mounted OUTSIDE the auth gate.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, memo, lazy, Suspense } from 'react';
import { base44 } from '@/api/base44Client';
import { flushPending } from '@/utils/pendingQueue';
import { withTimeout } from '@/utils/safeEntity';
import { scheduleNotifications } from '@/utils/notifications';
// next-themes removed — caused duplicate React instance (invalid hook call)
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import AccountResume from './components/common/AccountResume';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { getLoggerState, subscribeLoggerState, closeLogger } from './components/loggerState';
import ErrorBoundary from './components/common/ErrorBoundary';
const loadLogger = () => import('./components/UnifiedTabLogger');
const loadCalendar = () => import('./components/calendar/CalendarOverlay');
import MorningBriefSheet from './components/planner/MorningBriefSheet';
import { pickProfile, readProfileRows } from '@/utils/userProfile';
import JessErrorBoundary from '@/components/jess/JessErrorBoundary';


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
const KeepAlivePage = memo(function KeepAlivePage({ Comp, routeActive, accountId }) {
  return <Comp routeActive={routeActive} accountId={accountId} />;
});
const PAGE_ALIASES = { CommunityMP8: "Community", terms: "Terms", privacy: "Privacy", SkinHairLegacy: "SkinHair" };
const pageNameFromPath = (pathname) => {
  const seg = pathname === "/" ? mainPageKey : pathname.replace(/^\//, "").split("/")[0];
  return PAGE_ALIASES[seg] || seg;
};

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

async function loadMorningBrief(authUser) {
  const user = authUser || await base44.auth.me().catch(() => null);
  if (!user?.id || hasSeenMorningBrief(user.id)) return null;
  // A newer, empty profile row can sit above the user's completed one.
  const profiles = await readProfileRows(user.id).catch(() => []);
  if (!Array.isArray(profiles) || profiles.some(profile => profile?.user_id !== user.id)) return null;
  const verified = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (verified?.id !== user.id) return null;
  return { user, profile: pickProfile(profiles) };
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
      memory.y = window.scrollY;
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
  const briefOwner = authUser?.id;
  const briefDay = new Date().toDateString();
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
    if (isLoadingAuth || authError || !briefVisible) return;
    if (!briefRequest.current) {
      briefRequest.current = {
        owner: briefOwner,
        day: briefDay,
        result: loadMorningBrief(authUser).catch(() => null),
      };
    }
    let cancelled = false;
    briefRequest.current.result.then((result) => {
      if (cancelled) return;
      setBrief(result && !hasSeenMorningBrief(result.user.id) ? { ...result, owner: briefOwner } : null);
    });
    return () => { cancelled = true; };
  }, [isLoadingAuth, authError, onboarding, briefVisible, briefOwner, briefDay, authUser]);
  // Shared links and public pages must not replay a viewer's queued records
  // or schedule device notifications. Only the signed-in app runs these tasks.
  const startupOwner = !isLoadingAuth && !isLoadingPublicSettings && !authError &&
    location.pathname !== "/PartnerView" ? authUser?.id : null;
  useEffect(() => {
    if (!startupOwner) return;
    const replay = () => flushPending(base44, startupOwner).catch(() => {});
    window.addEventListener("online", replay);
    if (navigator.onLine) replay();
    return () => window.removeEventListener("online", replay);
  }, [startupOwner]);

  useEffect(() => {
    if (!startupOwner) return;
    let cancelled = false;
    async function schedule() {
      const profiles = await readProfileRows(startupOwner);
      if (cancelled || !Array.isArray(profiles) || profiles.some(row => row?.user_id !== startupOwner)) return;
      const profile = pickProfile(profiles);
      if (profile) await scheduleNotifications(profile, { ownerId: startupOwner, requestPermission: false });
    }
    schedule().catch(() => {});
    return () => { cancelled = true; };
  }, [startupOwner]);

  // One-time onboarding check after auth resolves (sessionStorage survives refreshes within session)
  useEffect(() => {
    if (!startupOwner || onboarding) return;
    const key = 'fw_ob_ok:' + authUser.id;
    try { if (sessionStorage.getItem(key) === '1') return; } catch { /* session storage unavailable */ }
    let cancelled = false;
    // Run onboarding check in background — never blocks page render
    const timeout = setTimeout(async () => {
      try {
        const user = authUser;
        const [profiles, checkins] = await Promise.all([
          withTimeout(readProfileRows(user.id)),
          withTimeout(base44.entities.DailyCheckins.filter({ user_id: user.id }, "-date", 1)),
        ]);
        if (cancelled || [profiles, checkins].some(rows =>
          !Array.isArray(rows) || rows.some(row => !row?.id || row.user_id !== user.id))) return;
        const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (cancelled || account?.id !== user.id) return;
        const isComplete = profiles.some(p => p?.onboarding_complete === true);
        const hasData = checkins.length > 0;
        if (isComplete || hasData) {
          const primary = pickProfile(profiles);
          if (hasData && !isComplete) {
            const saved = await withTimeout(primary
              ? base44.entities.UserProfile.update(primary.id, { onboarding_complete: true })
              : base44.entities.UserProfile.create({ user_id: user.id, onboarding_complete: true }));
            if (cancelled || !saved?.id || saved.user_id !== user.id || (primary && primary.id !== saved.id) ||
                saved.onboarding_complete !== true) return;
            const current = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
            if (current?.id !== user.id) return;
          }
          if (!cancelled) sessionStorage.setItem(key, '1');
        } else {
          navigate('/Onboarding?mode=signup', { replace: true });
        }
      } catch {}
    }, 100);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [startupOwner, authUser, onboarding, navigate]);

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
        // Sprint 3 S3-3 — variant="hidden" so a crash silently skips
        // the overlay rather than blocking the rest of the app.
        <JessErrorBoundary variant="hidden" label="MorningBriefSheet">
          <MorningBriefSheet
            key={brief.user.id}
            user={brief.user}
            profile={brief.profile}
            onDismiss={() => {
              markMorningBriefSeen(brief.user.id);
              briefRequest.current = null;
              setBrief(null);
            }}
          />
        </JessErrorBoundary>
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
              <KeepAlivePage Comp={PageComp} routeActive={active} accountId={authUser?.id} />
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

function ToolLoading({ children }) {
  return (
    <div role="status" className="fixed inset-0 z-[210] grid place-items-center pointer-events-none">
      <span className="rounded-2xl px-5 py-3 bg-white text-[#191510] shadow-lg">
        {children}
      </span>
    </div>
  );
}

function LazyTool({ loader, name, close, launch }) {
  const [Tool, setTool] = useState(() => lazy(loader));
  const [attempt, setAttempt] = useState(0);
  const origin = useRef(launch?.opener || document.activeElement);
  const restoreFocus = () => {
    if (origin.current?.isConnected) origin.current.focus({ preventScroll: true });
  };
  const retry = () => {
    restoreFocus();
    setTool(() => lazy(loader));
    setAttempt(n => n + 1);
  };
  const failed = (
    <div role="alert" className="fixed inset-0 z-[210] grid place-items-center pointer-events-none">
      <div className="rounded-2xl p-5 bg-white text-[#191510] shadow-lg pointer-events-auto">
        <p>We couldn’t open the {name}.</p>
        <button autoFocus type="button" className="min-h-11 px-3" onClick={retry}>Try again</button>
        <button type="button" className="min-h-11 px-3" onClick={() => { close(); restoreFocus(); }}>Dismiss</button>
      </div>
    </div>
  );
  return (
    <ErrorBoundary key={attempt} fallback={failed}>
      <Suspense fallback={<ToolLoading>Opening {name}…</ToolLoading>}>
        <Tool launch={launch} />
      </Suspense>
    </ErrorBoundary>
  );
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
      opener: document.activeElement,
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
        launch={calendarRequest} close={() => setCalendarRequest(null)} />}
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
            <Route path="*" element={<AuthenticatedApp />} />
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
