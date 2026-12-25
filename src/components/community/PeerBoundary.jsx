import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import AgeGate from "@/components/safety/AgeGate";
import { C, CLEAN_BG } from "@/components/brand/cleanTokens";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import { checkCommunityOwner, readConnectionPrefs } from "./communityRooms";

// Mount only at a peer entry point. A private journal or a sealed letter can
// stay open without loading other people's posts or connection settings.
const nestedLayer = 11000;

export default function PeerBoundary({ ownerId, onDecline, surfaceName = "the Community", clean, nested = false, children }) {
  const opener = useRef(typeof document !== "undefined" ? document.activeElement : null);
  function decline() {
    onDecline?.();
    // For an editor that stays mounted, return to its actual sharing button.
    // A launcher removed with its sheet is restored by the owning screen.
    const target = opener.current;
    if (target && target !== document.body) {
      queueMicrotask(() => {
        if (target.isConnected) target.focus({ preventScroll: true });
      });
    }
  }
  return (
    <AgeGate ownerId={ownerId ?? null} surfaceName={surfaceName} onDecline={decline} clean={clean}
      zIndex={nested ? nestedLayer : undefined}>
      <VerifiedPeers ownerId={ownerId} onDecline={decline} nested={nested}>
        {children}
      </VerifiedPeers>
    </AgeGate>
  );
}

function VerifiedPeers({ ownerId, onDecline, nested, children }) {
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

  if (!safety) {
    const status = (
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
    if (!nested) return status;
    // The journal editor is already a modal. Keep its controls inert while
    // this second dialog checks access, without losing the entry underneath.
    return (
      <Dialog.Root open onOpenChange={open => { if (!open) onDecline?.(); }}>
        <Dialog.Portal>
          <Dialog.Content aria-describedby={undefined}
            onCloseAutoFocus={event => event.preventDefault()}
            style={{ ...CLEAN_BG, position: "fixed", inset: 0, zIndex: nestedLayer, overflowY: "auto" }}>
            <Dialog.Title className="sr-only">Community settings</Dialog.Title>
            {status}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  return (
    <CommunitySafetyContext.Provider value={safety}>
      {typeof children === "function" ? children(safety) : children}
    </CommunitySafetyContext.Provider>
  );
}
