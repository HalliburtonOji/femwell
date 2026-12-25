import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import AgeGate from "@/components/safety/AgeGate";
import { C } from "@/components/brand/cleanTokens";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import { checkCommunityOwner, readConnectionPrefs } from "./communityRooms";

// Mount only at a peer entry point. A private journal or a sealed letter can
// stay open without loading other people's posts or connection settings.
export default function PeerBoundary({ ownerId, onDecline, surfaceName = "the Community", clean, children }) {
  return (
    <AgeGate key={ownerId} surfaceName={surfaceName} onDecline={onDecline} clean={clean}>
      <VerifiedPeers ownerId={ownerId} onDecline={onDecline}>
        {children}
      </VerifiedPeers>
    </AgeGate>
  );
}

function VerifiedPeers({ ownerId, onDecline, children }) {
  const [access, setAccess] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const retryButton = useRef(null);
  const refresh = useCallback(() => {
    setAccess(null);
    setAttempt(value => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (typeof ownerId !== "string" || !ownerId.trim()) throw new Error("Account unavailable");
        const preferences = await readConnectionPrefs(ownerId);
        if (!active) return;
        const hashes = preferences?.blocked_hashes ?? [];
        if (preferences && (preferences.user_id !== ownerId || !preferences.id ||
            preferences.error || preferences.ok === false || preferences.success === false ||
            !Array.isArray(hashes) || hashes.some(hash => typeof hash !== "string" || !hash.trim()))) {
          throw new Error("Settings unavailable");
        }
        await checkCommunityOwner(ownerId);
        if (active) setAccess({ preferences, blocked: new Set(hashes) });
      } catch {
        if (active) setAccess(false);
      }
    }
    load();
    return () => { active = false; };
  }, [ownerId, attempt]);

  useLayoutEffect(() => {
    if (access === false) retryButton.current?.focus({ preventScroll: true });
  }, [access]);

  const safety = useMemo(() => access && ({
    ...access, ready: true, ownerId, refresh,
  }), [access, ownerId, refresh]);

  if (!safety) return (
    <div className="mx-auto max-w-sm space-y-3 px-5 py-12" style={{ color: C.ink }}>
      {access === false ? (
        <>
          <p role="alert">We couldn’t check your Community settings. Please try again.</p>
          <button ref={retryButton} type="button" className="min-h-11 rounded-full px-4"
            style={{ background: C.ink, color: C.surface }} onClick={refresh}>Try again</button>
        </>
      ) : <p role="status">Checking your Community settings…</p>}
      <button type="button" onClick={onDecline} className="min-h-11 px-4 underline">Back</button>
    </div>
  );
  return (
    <CommunitySafetyContext.Provider value={safety}>
      {typeof children === "function" ? children(safety) : children}
    </CommunitySafetyContext.Provider>
  );
}
