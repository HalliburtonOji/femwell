import { useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { CommunitySafetyContext } from "@/components/community/CommunitySafetyContext";
import { checkCommunityOwner } from "@/components/community/communityRooms";
import { ageKey, isAdultConfirmed } from "@/components/safety/ageAssurance";

// Keep the wall and its draft behind the same verified boundary, including
// while an asynchronous read or write is still in flight.
export function useEchoAccess(ownerId) {
  const { ready, ownerId: verified, blocked } = useContext(CommunitySafetyContext);
  const [revoked, setRevoked] = useState(false);
  const active = useRef(false);
  const allowed = !revoked && ready === true && !!ownerId && ownerId === verified &&
    blocked instanceof Set && isAdultConfirmed(ownerId);

  useLayoutEffect(() => {
    active.current = allowed;
    if (!allowed) return;
    const invalidate = event => {
      if ((event.key === null || event.key === ageKey(ownerId)) && !isAdultConfirmed(ownerId)) {
        active.current = false;
        setRevoked(true);
      }
    };
    window.addEventListener("storage", invalidate);
    return () => {
      active.current = false;
      window.removeEventListener("storage", invalidate);
    };
  }, [allowed, ownerId]);

  const check = useCallback(async () => {
    const assertAllowed = () => {
      if (active.current && !isAdultConfirmed(ownerId)) {
        active.current = false;
        setRevoked(true);
      }
      if (!active.current) throw new Error("Echo access unavailable");
    };
    assertAllowed();
    await checkCommunityOwner(ownerId);
    assertAllowed();
  }, [ownerId]);
  return { allowed, blocked, check };
}
