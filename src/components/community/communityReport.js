import { withTimeout } from "@/utils/safeEntity";
import { checkCommunityOwner } from "./communityRooms";

const pending = new Map();
const undelivered = new Map();
const RETRY_WINDOW_MS = 5 * 60 * 1000;

export function confirmedReport(result, id) {
  return typeof id === "string" && !!id.trim() && result?.ok === true && result.reported === true &&
    !result.failed && !result.partial && !result.partialFailure &&
    result.confirmed === true && result.target_id === id && result.success !== false && !result.error;
}

// A caller can time out, close a sheet or open the same item from a second view.
// Keep the underlying request shared until it actually settles.
export async function submitReport(user, kind, id, send) {
  if (!user?.id || !id) throw new Error("Missing report target");
  const owner = user.id;
  const key = JSON.stringify([owner, kind, id]);
  if (!pending.has(key)) {
    const request = (async () => {
      let result = undelivered.get(key)?.result;
      if (!result) {
        await checkCommunityOwner(owner);
        if (user.id !== owner) throw new Error("Account changed");
        result = await send();
        if (!confirmedReport(result, id) || (result.target_type != null && result.target_type !== kind) ||
          (result.user_id != null && result.user_id !== owner)) throw new Error("Unconfirmed report");
        // A late success can arrive between the timeout and the next tap.
        // Keep it only until delivered, and never across accounts or types.
        const expiry = setTimeout(() => undelivered.delete(key), RETRY_WINDOW_MS);
        undelivered.set(key, { result, expiry });
      }
      await checkCommunityOwner(owner);
      return result;
    })().finally(() => pending.delete(key));
    pending.set(key, request);
  }
  const result = await withTimeout(pending.get(key), 18000, "Report");
  if (user.id !== owner) throw new Error("Account changed");
  clearTimeout(undelivered.get(key)?.expiry);
  undelivered.delete(key);
  return result;
}
