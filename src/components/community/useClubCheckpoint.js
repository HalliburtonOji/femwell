import { useEffect, useState } from "react";
import { clubReached } from "./bookClubConfig";
import { checkCommunityOwner } from "./communityRooms";

// Neither a late account check nor a cached browser page may restore another
// reader's checkpoint. Recheck the active account before reading device data.
export function useClubCheckpoint(pickKey, ownerId) {
  const [confirmed, setConfirmed] = useState(null);
  useEffect(() => {
    if (!pickKey || !ownerId) {
      setConfirmed(null);
      return;
    }
    let sequence = 0;
    const refresh = async () => {
      const request = ++sequence;
      setConfirmed(null);
      try {
        await checkCommunityOwner(ownerId);
        if (request === sequence) setConfirmed({ ownerId, pickKey, reached: clubReached(pickKey, ownerId) });
      } catch {
        if (request === sequence) setConfirmed(null);
      }
    };
    const changed = event => {
      if (event.detail?.userId === ownerId && event.detail.pickKey === pickKey) refresh();
    };
    const onStorage = event => {
      if (!event.key || event.key.endsWith(JSON.stringify([ownerId, "checkpoint", pickKey]))) refresh();
    };
    const onReturn = event => {
      if (event.type === "pageshow" && !event.persisted) return;
      if (document.visibilityState !== "hidden") refresh();
      else { sequence++; setConfirmed(null); }
    };
    refresh();
    window.addEventListener("fw_club_checkpoint_changed", changed);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      sequence++;
      window.removeEventListener("fw_club_checkpoint_changed", changed);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [ownerId, pickKey]);
  return confirmed && confirmed.ownerId === ownerId && confirmed.pickKey === pickKey ? confirmed.reached : null;
}
