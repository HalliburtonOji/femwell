import { useCallback, useContext, useLayoutEffect, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { CommunitySafetyContext } from "@/components/community/CommunitySafetyContext";
import { checkCommunityOwner } from "@/components/community/communityRooms";
import { isAdultConfirmed } from "@/components/safety/ageAssurance";
import { withTimeout } from "@/utils/safeEntity";

// A sheet may close, or the account may change, while it prepares a request.
// Never start or apply a peer action outside its verified boundary.
export function usePeerRequest(ownerId) {
  const { ready, ownerId: verified } = useContext(CommunitySafetyContext);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = ready && !!ownerId && verified === ownerId;
    return () => { active.current = false; };
  }, [ready, verified, ownerId]);

  return useCallback(async (name, body) => {
    const check = async () => {
      await checkCommunityOwner(ownerId);
      if (!active.current || !isAdultConfirmed(ownerId) || body.user_id !== ownerId) {
        throw new Error("Peer access unavailable");
      }
    };
    await check();
    const response = await withTimeout(base44.functions.invoke(name, body), 10000, name);
    await check();
    const data = response?.data ?? response;
    if (name === "postTwinEntry" && data?.intercept === true) return data;
    if (name === "postWitnessRequest" && ["gate", "rate"].includes(data?.error)) return data;
    if (data?.ok !== true || data.error || data.success === false) throw new Error("Unconfirmed request");
    return data;
  }, [ownerId]);
}
