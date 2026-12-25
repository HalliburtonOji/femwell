import { useEffect, useState, useCallback } from "react";
import { settingsAccount } from "@/components/profile/profileData";
import { base44 } from "@/api/base44Client";

const TODAY_ISO = () => new Date().toISOString().split("T")[0];

// ─────────────────────────────────────────────────────────────────────────────
// useBirthChart — extracts the initial-load effect from HoroscopeTab.
//
// Loads user, AstroProfile, today's HoroscopeReading, UserProfile, and
// LifestyleProfile in parallel. Only previously saved readings are loaded.
//
// Props forwarded from parent let callers skip re-fetching profiles already
// loaded by an ancestor (UserProfile / LifestyleProfile).
// ─────────────────────────────────────────────────────────────────────────────
export function useBirthChart(propsUserProfile, propsLifestyleProfile) {
  const [user, setUser] = useState(null);
  const [astro, setAstro] = useState(null);
  const [reading, setReading] = useState(null);
  const [userProfileLocal, setUserProfileLocal] = useState(propsUserProfile || null);
  const [lifestyleProfileLocal, setLifestyleProfileLocal] = useState(propsLifestyleProfile || null);
  const [loading, setLoading] = useState(true);
  // Per-section loading granularity — lets each section skeleton independently
  const [sectionsReady, setSectionsReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const userProfile = userProfileLocal?.user_id === user?.id ? userProfileLocal : null;
  const lifestyleProfile = lifestyleProfileLocal?.user_id === user?.id ? lifestyleProfileLocal : null;

  const refresh = useCallback(() => {
    setRevision(value => value + 1);
    setLoading(true);
    setSectionsReady(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setSectionsReady(false);
      try {
        const u = await settingsAccount();
        if (cancelled) return;
        setUser(u);

        if (!u?.id) { setLoading(false); return; }

        const [aps, readings, profiles, lpRows] = await Promise.all([
          base44.entities.AstroProfile.filter({ user_id: u.id }, undefined, 1).catch(() => []),
          base44.entities.HoroscopeReading.filter(
            { user_id: u.id, reading_date: TODAY_ISO() },
            "-created_date",
            1,
          ).catch(() => []),
          propsUserProfile
            ? Promise.resolve([propsUserProfile])
            : base44.entities.UserProfile.filter({ user_id: u.id }, undefined, 1).catch(() => []),
          propsLifestyleProfile
            ? Promise.resolve([propsLifestyleProfile])
            : base44.entities.LifestyleProfile.filter({ user_id: u.id }, undefined, 1).catch(() => []),
        ]);
        if (cancelled) return;

        await settingsAccount(u.id);
        if (cancelled) return;
        const own = rows => Array.isArray(rows) ? rows.find(row => row?.user_id === u.id) : null;
        const todayReading = own(readings);
        setAstro(own(aps) || null);
        setReading(todayReading?.reading_date === TODAY_ISO() ? todayReading : null);
        setUserProfileLocal(own(profiles) || null);
        setLifestyleProfileLocal(own(lpRows) || null);
        setSectionsReady(true);
      } catch {
        if (!cancelled) {
          setUser(null);
          setAstro(null);
          setReading(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [propsUserProfile?.user_id, propsLifestyleProfile?.user_id, revision]);

  // Keep saved readings in sync without triggering generation.
  useEffect(() => {
    if (!user?.id) return;
    const todayISO = TODAY_ISO();
    const unsubscribe = base44.entities.HoroscopeReading.subscribe((event) => {
      if (event.type === "create" || event.type === "update") {
        const row = event.data;
        if (row?.user_id === user.id && row?.reading_date === todayISO) {
          setReading(row);
        }
      }
    });
    return unsubscribe;
  }, [user?.id]);

  return {
    user, astro, reading, userProfile, lifestyleProfile,
    loading, sectionsReady, generatingReading: false,
    refresh, setAstro, setReading,
  };
}
