import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { communityAuthor, checkCommunityOwner } from "./communityRooms";

// A lost response can follow a successful write. The existing service checks
// one answer per day. Confirm the actual record before revealing the room.
export async function submitDailyAnswer(userId, prompt, text) {
  const body = text.trim();
  if (!body || !prompt?.day || !prompt.key) throw new Error("Missing answer");
  const author_hash = await communityAuthor(userId);
  const response = await withTimeout(base44.functions.invoke("answerQotd", {
    user_id: userId, author_hash, prompt_day: prompt.day, prompt_key: prompt.key, body,
  }), 10000, "Share answer");
  const result = response?.data ?? response;
  if (result?.intercept === true) return { intercept: true };
  if (result?.ok !== true || result.error || result.success === false ||
      (result.already !== true && !result.response?.id)) throw new Error("Answer unconfirmed");
  await checkCommunityOwner(userId);
  const rows = await withTimeout(base44.entities.QotdResponse.filter({
    author_hash, prompt_day: prompt.day,
  }, "-created_date", 2), 6000, "Confirm answer");
  await checkCommunityOwner(userId);
  const row = rows?.[0];
  if (!Array.isArray(rows) || rows.length !== 1 || !row?.id || row.hidden !== false ||
      row.author_hash !== author_hash || row.prompt_day !== prompt.day || row.prompt_key !== prompt.key ||
      row.body !== body || (result.response?.id && result.response.id !== row.id)) {
    throw new Error("Answer unconfirmed");
  }
  return { ok: true, response: row, already: result.already === true };
}
