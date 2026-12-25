import { useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { readSettingsProfile, settingsAccount } from "@/components/profile/profileData";

const empty = { ownerId: null, firstName: "", profile: null, status: "loading" };

// Public shelves can load independently. A profile is only usable after both
// the account check and the verified owner read have succeeded.
export function useGoodLifeProfile(revision = 0) {
  const expected = useAuth().user?.id;
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!expected) return;
    let alive = true;
    async function load() {
      try {
        const account = await settingsAccount(expected);
        if (!alive) return;
        const profile = await readSettingsProfile(expected);
        if (!alive) return;
        const name = String(profile?.display_name || account.full_name || "").trim().split(/\s+/)[0];
        const firstName = name && !/\d/.test(name) && name.length <= 16
          ? name[0].toUpperCase() + name.slice(1) : "";
        setState({ expected, revision, ownerId: expected, profile, firstName, status: "ready" });
      } catch (error) {
        const guest = [401, 403].includes(Number(error?.status || error?.response?.status));
        if (alive) setState({ ...empty, expected, revision, status: guest ? "guest" : "error" });
      }
    }
    load();
    return () => { alive = false; };
  }, [expected, revision]);
  if (!expected) return { ...empty, status: "guest" };
  return state?.expected === expected && state.revision === revision ? state : empty;
}
