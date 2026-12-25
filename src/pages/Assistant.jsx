import { lazy, Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useJessLaunch } from "@/components/jess-elite/useJessLaunch";
import { C } from "@/components/brand/cleanTokens";

const JessDemoPanel = lazy(() => import("@/components/assistant/JessDemoPanel"));

// The full-page /AssistantClassic route works independently of the global overlay.
export default function Assistant() {
  const { user } = useAuth();
  return <AssistantPage key={user?.id} ownerId={user?.id} />;
}

function AssistantPage({ ownerId }) {
  const { launch, failed, open, back } = useJessLaunch(ownerId, { fullPage: true });
  const loading = <p role="status">Opening Jess…</p>;
  return (
    // Fixed box above the bottom nav (~72px + safe area) gives the panel a
    // bounded height for its own internal scroll, and sidesteps the main
    // wrapper's bottom padding. z-index sits below the nav (z-40) so the
    // user can always navigate away.
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: "var(--fw-nav-h)",
        zIndex: 1,
        display: "flex",
        flexDirection: "column",
        backgroundColor: C.surface,
        color: C.ink,
        paddingTop: "env(safe-area-inset-top)",
      }}
    >
      <button type="button" aria-label="Back" onClick={back} style={{ width: 44, height: 44, display: "grid", placeItems: "center" }}>
        <ArrowLeft size={20} aria-hidden />
      </button>
      <div style={{ flex: 1, minHeight: 0 }}>
        {failed ? <div role="alert">We couldn’t verify your account. <button onClick={() => open({})}>Try again</button></div> :
          launch ? <Suspense fallback={loading}><JessDemoPanel {...launch} /></Suspense> : loading}
      </div>
    </div>
  );
}
