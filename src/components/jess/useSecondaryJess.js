import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { settingsAccount } from "@/components/profile/profileData";
import { readJessSettings } from "@/services/jessMemoryService";
import { hasAiConsent } from "@/utils/consent";

// Each caller mounts a separate session for its owner. The agent service
// checks this guard between SDK operations, including while awaiting a reply.
export default function useSecondaryJess(ownerId) {
  const current = useRef(null);
  useLayoutEffect(() => {
    current.current = ownerId;
    return () => { current.current = null; };
  }, [ownerId]);
  const active = useCallback(() => !!ownerId && current.current === ownerId, [ownerId]);
  const guard = useCallback(async () => {
    if (!active()) throw new Error("Jess closed");
    await settingsAccount(ownerId);
    if (!active()) throw new Error("Jess closed");
    return ownerId;
  }, [active, ownerId]);
  const permission = useCallback(async () => {
    if (!active()) throw new Error("Jess closed");
    const profile = await readJessSettings(ownerId);
    if (!active() || !hasAiConsent(profile)) throw new Error("AI insights unavailable");
    return profile;
  }, [active, ownerId]);
  return { active, guard, permission };
}

// Personalised cards stay hidden until their current account and consent
// have been checked. A caller's earlier profile snapshot is never proof.
export function useSecondaryProfile(ownerId) {
  const { permission } = useSecondaryJess(ownerId);
  const [profile, setProfile] = useState(null);
  useEffect(() => {
    let ticket = 0;
    const load = () => {
      const attempt = ++ticket;
      setProfile(null);
      permission().then(result => {
        if (ticket === attempt) setProfile(result);
      }).catch(() => {});
    };
    const update = event => {
      if (event.detail?.owner === ownerId) load();
    };
    load();
    window.addEventListener("jess-memory-change", update);
    return () => {
      ticket++;
      window.removeEventListener("jess-memory-change", update);
    };
  }, [permission, ownerId]);
  return profile;
}
