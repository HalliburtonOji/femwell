import { useEffect, useState } from "react";
import BloomprintCard from "@/components/nurture/BloomprintCard";
import { readCompanionRow, loadCompanionState, getCompanion } from "@/components/nurture/companion";
import { localMilestones, loadMilestones } from "@/components/nurture/milestones";
import { loadShareTier } from "@/components/nurture/companionShare";
import { loadGardenChapters } from "@/components/nurture/garden";
import { settingsAccount } from "./profileData";
import { withTimeout } from "@/utils/safeEntity";

// The owned companion row carries both identity and milestones. Feed it to
// both helpers once instead of letting the card fetch the same row twice.
export default function ProfileBloomprint({ ownerId, active }) {
  const [data, setData] = useState(null);
  const [tier, setTier] = useState(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!active || !ownerId || data) return;
    let current = true;
    async function load() {
      try {
        const [companion, chapters, visibility] = await Promise.allSettled([
          readCompanionRow(ownerId),
          withTimeout(loadGardenChapters(ownerId, { strict: true }), 6000, "Chapters"),
          loadShareTier(ownerId),
        ]);
        if (!current) return;
        await settingsAccount(ownerId);
        if (!current) return;
        if (companion.status === "rejected" || chapters.status === "rejected") throw new Error("Bloomprint unavailable");
        await Promise.all([
          loadCompanionState(ownerId, companion.value),
          loadMilestones(ownerId, companion.value),
        ]);
        if (!current) return;
        setTier(visibility.value ?? null);
        setData({ user: { id: ownerId }, companion: getCompanion(ownerId),
          milestones: localMilestones(ownerId), chapters: chapters.value });
      } catch {
        if (current) setError(true);
      }
    }
    load();
    return () => { current = false; };
  }, [active, ownerId, data, retry]);

  if (!active) return null;
  if (error) return <p role="alert">Your Bloomprint couldn’t load. <button onClick={() => {
    setError(false);
    setRetry(n => n + 1);
  }}>Try again</button></p>;
  if (!data) return <p role="status">Opening your Bloomprint…</p>;
  return <BloomprintCard garden={{ ...data, tier, setTier }} userId={ownerId} />;
}
