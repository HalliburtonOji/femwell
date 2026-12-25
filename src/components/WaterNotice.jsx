import { useSyncExternalStore } from "react";
import { subscribeMirror, mirrorStatus, syncWater } from "./manualLogger";

export function WaterNotice({ ownerId, day, onConfirmed }) {
  const status = useSyncExternalStore(subscribeMirror, () => mirrorStatus(ownerId, day));
  if (!status) return null;
  const retry = async () => {
    const result = await syncWater(ownerId, day);
    if (result) onConfirmed?.(result);
  };
  return (
    <div role="status">
      {status === "saving" ? "Drink saved. Updating your check-in…" : (
        <>
          Drink saved. We couldn’t confirm your check-in.
          <button type="button" style={{ minHeight: 44, textDecoration: "underline" }} onClick={retry}>Retry check-in</button>
        </>
      )}
    </div>
  );
}
