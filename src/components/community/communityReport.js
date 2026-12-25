import { withTimeout } from "@/utils/safeEntity";
import { checkCommunityOwner } from "./communityRooms";

const pending = new Map();

export function confirmedReport(result, id) {
  return !!id && result?.ok === true && result.reported === true &&
    result.confirmed === true && result.target_id === id && !result.error;
}

// A caller can time out, close a sheet or open the same item from a second view.
// Keep the underlying request shared until it actually settles.
export async function submitReport(user, kind, id, send) {
  if (!user?.id || !id) throw new Error("Missing report target");
  const key = JSON.stringify([user.id, kind, id]);
  if (!pending.has(key)) {
    const request = (async () => {
      await checkCommunityOwner(user.id);
      const result = await send();
      if (!confirmedReport(result, id)) throw new Error("Unconfirmed report");
      await checkCommunityOwner(user.id);
      return result;
    })().finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return withTimeout(pending.get(key), 18000, "Report");
}
