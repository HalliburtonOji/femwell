import { useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { settingsAccount } from "@/components/profile/profileData";
import { canRead, confirmChange, revealLetter } from "./verifiedLetters";

export default function useLetterReader(letter, onSeen, onInvalid) {
  const { user } = useAuth();
  const [stage, setStage] = useState("sealed");
  const [opened, setOpened] = useState(null);
  const [seenError, setSeenError] = useState(false);
  const active = useRef(false);
  const busy = useRef(false);
  const valid = canRead(letter, user?.id);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const checkOwner = async () => {
    try {
      await settingsAccount(user.id);
      return active.current;
    } catch {
      if (active.current) {
        setOpened(null);
        setStage("invalid");
        onInvalid?.();
      }
      return false;
    }
  };

  const markSeen = async current => {
    if (!valid || current.unseal_seen_at || !active.current) return;
    setSeenError(false);
    try {
      const confirmed = await confirmChange(user.id, current, "unseal_seen_at", () => active.current);
      if (active.current) onSeen?.(confirmed);
    } catch {
      if (await checkOwner()) setSeenError(true);
    }
  };

  const reveal = async () => {
    if (!valid || busy.current || !active.current) return;
    busy.current = true;
    setStage("opening");
    try {
      const result = await revealLetter(user.id, letter, () => active.current);
      if (!active.current) return;
      setOpened(result);
      setStage("revealed");
      await markSeen(result.current);
    } catch {
      if (await checkOwner()) setStage("error");
    } finally {
      busy.current = false;
    }
  };

  return {
    stage: valid ? stage : "invalid",
    opened: valid ? opened : null,
    reveal, seenError,
    retrySeen: () => opened && markSeen(opened.current),
  };
}
