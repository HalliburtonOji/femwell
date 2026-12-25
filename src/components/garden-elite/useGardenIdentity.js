import { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";
import { getCompanion, loadCompanionState, readCompanionRow, saveGardenCompanion } from "@/components/nurture/companion";
import { loadMilestones, localMilestones } from "@/components/nurture/milestones";
import { loadGardenChapters, localChapters } from "@/components/nurture/garden";
import { loadShareTier } from "@/components/nurture/companionShare";

export default function useGardenIdentity() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [companion, setCompanion] = useState(null);
  const [milestones, setMilestones] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [tier, setTier] = useState(null);
  const [failed, setFailed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const saving = useRef(false);
  const refresh = useCallback(() => {
    if (!user?.id) return;
    setCompanion(getCompanion(user.id));
    setMilestones(localMilestones(user.id));
    setChapters(localChapters(user.id));
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const owner = await withTimeout(base44.auth.me(), 4000, "Garden");
        if (!owner?.id || (user?.id && user.id !== owner.id)) throw new Error("Account changed");
        const uid = owner.id;
        const results = await Promise.allSettled([
          withTimeout(readProfileRows(uid), 6000, "Profile"),
          readCompanionRow(uid),
          withTimeout(loadGardenChapters(uid, { strict: true }), 6000, "Chapters"),
          loadShareTier(uid),
        ]);
        if (!active) return;
        const [profiles, state, history, visibility] = results;
        if (state.status === "fulfilled") {
          await loadCompanionState(uid, state.value);
          await loadMilestones(uid, state.value);
        }
        if (!active) return;
        setUser(owner);
        if (profiles.status === "fulfilled" && Array.isArray(profiles.value)) {
          setProfile(pickProfile(profiles.value.filter(row => row?.user_id === uid)));
        }
        setCompanion(getCompanion(uid));
        setMilestones(localMilestones(uid));
        setChapters(history.value || localChapters(uid));
        setTier(visibility.value ?? null);
        const sources = ["profile", "companion", "chapters", "sharing"];
        setFailed(sources.filter((name, index) => results[index].status === "rejected"));
      } catch {
        if (active) {
          setUser(null);
          setFailed(["account"]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [attempt]);

  const saveCompanion = useCallback(async (action, value) => {
    if (saving.current || !user?.id || failed.includes("companion")) return false;
    saving.current = true;
    try {
      await saveGardenCompanion(user.id, action, value);
      refresh();
      return true;
    } catch {
      return false;
    } finally {
      saving.current = false;
    }
  }, [user?.id, failed, refresh]);

  return { user, profile, companion, milestones, chapters, tier, setTier, refresh, saveCompanion,
    failed, loading, retry: () => setAttempt(n => n + 1) };
}
