import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

export function ownerTags(item) {
  return Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string" && tag.startsWith("user:")) : [];
}

export async function freshAccount() {
  return withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
}

export function isReaderFiction(item) {
  if (["AUDIO", "VIDEO", "PODCAST"].includes(String(item?.media_type || item?.content_type || "").toUpperCase())) return false;
  return ["FICTION", "BOOK"].includes(String(item?.content_type || "").toUpperCase()) ||
    /^FEMWELL_FICTION_/i.test(item?.provider || "") || Array.isArray(item?.chapters_json);
}

// Direct links, the inline reader and the detail route must all prove the
// same source before showing its cover or its text.
export async function readStorySource(id, expectedOwnerId) {
  if (typeof id !== "string" || !id.trim()) return null;
  const rows = await withTimeout(base44.entities.LifestyleItems.filter({ id }, "-created_date", 2), 6000, "Reading");
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => row?.id !== id ||
      typeof row.title !== "string" || !row.title.trim())) throw new Error("Story lookup unavailable");
  const item = rows[0];
  if (!item || (item.status && item.status !== "PUBLISHED") || item.hidden === true || item.is_active === false) return null;
  const tags = ownerTags(item);
  const personal = item.provider === "FEMWELL_FICTION_PERSONAL";
  const privateSource = tags.length || personal || item.provider === "FEMWELL_AI_USER_REQUEST" ||
    item.user_id || item.owner_id || item.private || item.is_private;
  if (!privateSource) return { item };
  const owner = await freshAccount();
  if (!owner?.id || (expectedOwnerId !== undefined && expectedOwnerId !== owner.id) ||
      (item.user_id && item.user_id !== owner.id) || (item.owner_id && item.owner_id !== owner.id)) return null;
  if (tags.length) return tags.length === 1 && tags[0] === "user:" + owner.id ? { item, ownerId: owner.id } : null;
  if (item.user_id === owner.id || item.owner_id === owner.id) return { item, ownerId: owner.id };
  if (!personal) return null;
  const works = await withTimeout(base44.entities.FictionWork.filter({
    user_id: owner.id, lifestyle_item_id: id, scope: "PERSONAL_USER",
  }, "-created_date", 2), 6000, "Story ownership");
  if (!Array.isArray(works) || works.length !== 1 || !works[0]?.id || works[0].user_id !== owner.id ||
      works[0].lifestyle_item_id !== id || works[0].scope !== "PERSONAL_USER") return null;
  return (await freshAccount())?.id === owner.id ? { item, ownerId: owner.id } : null;
}

export async function readFictionSource(id, ownerId) {
  if (!ownerId || (await freshAccount())?.id !== ownerId) throw new Error("Account changed");
  const result = await readStorySource(id, ownerId);
  if ((await freshAccount())?.id !== ownerId) throw new Error("Account changed");
  const item = result?.item;
  if (!item || (item.content_type && !isReaderFiction(item))) return null;
  if (item.chapters_json != null && (!Array.isArray(item.chapters_json) ||
      item.chapters_json.some(chapter => typeof chapter?.body !== "string" || !chapter.body.trim()))) {
    throw new Error("Incomplete story");
  }
  return item;
}
