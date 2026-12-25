import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { checkGardenOwner, ownedGardenRows } from "./gardenRecords";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";
import { getCompanion, loadCompanionState, readCompanionRow, saveGardenCompanion } from "@/components/nurture/companion";
import { loadMilestones, localMilestones } from "@/components/nurture/milestones";
import { loadGardenChapters, localChapters } from "@/components/nurture/garden";
import { loadShareTier } from "@/components/nurture/companionShare";

export default function useGardenIdentity(ownerId) {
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
  const clear = useCallback(() => {
    setUser(null);
    setProfile(null);
    setCompanion(null);
    setMilestones([]);
    setChapters([]);
    setTier(null);
  }, []);
  const invalidate = useCallback(() => {
    clear();
    setFailed(["account"]);
  }, [clear]);
  const retry = useCallback(() => {
    clear();
    setFailed([]);
    setLoading(true);
    setAttempt(n => n + 1);
  }, [clear]);
  const refresh = useCallback(() => {
    if (!user?.id) return;
    const next = getCompanion(user.id);
    setCompanion(current => current && current.name === next.name && current.form === next.form &&
      current.formChosen === next.formChosen && current.tendedAt === next.tendedAt &&
      current.tendNote === next.tendNote ? current : next);
    const blooms = localMilestones(user.id);
    setMilestones(current => current.length === blooms.length && current.every((key, i) => key === blooms[i]) ? current : blooms);
    const history = localChapters(user.id);
    setChapters(current => JSON.stringify(current) === JSON.stringify(history) ? current : history);
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const owner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Garden");
        if (!active) return;
        if (!owner?.id || owner.id !== ownerId || owner.error || owner.ok === false || owner.success === false) {
          throw new Error("Account changed");
        }
        const uid = owner.id;
        const results = await Promise.allSettled([
          withTimeout(readProfileRows(uid), 6000, "Profile"),
          readCompanionRow(uid),
          withTimeout(loadGardenChapters(uid, { strict: true }), 6000, "Chapters"),
          loadShareTier(uid),
        ]);
        if (!active) return;
        await checkGardenOwner(uid);
        if (!active) return;
        const [profiles, state, history, visibility] = results;
        if (state.status === "fulfilled") {
          await loadCompanionState(uid, state.value);
          await loadMilestones(uid, state.value);
        }
        if (!active) return;
        setUser(owner);
        const validProfile = profiles.status === "fulfilled" && ownedGardenRows(profiles.value, uid);
        setProfile(validProfile ? pickProfile(profiles.value) : null);
        setCompanion(getCompanion(uid));
        setMilestones(localMilestones(uid));
        setChapters(history.value || localChapters(uid));
        setTier(visibility.value ?? null);
        const sources = ["profile", "companion", "chapters", "sharing"];
        setFailed(sources.filter((name, index) => results[index].status === "rejected" || (name === "profile" && !validProfile)));
      } catch {
        if (active) invalidate();
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [attempt, invalidate, ownerId]);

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

  return useMemo(() => ({ user, profile, companion, milestones, chapters, tier, setTier, refresh, saveCompanion,
    failed, loading, retry, invalidate }), [user, profile, companion, milestones, chapters, tier, refresh, saveCompanion, failed, loading, retry, invalidate]);
}
