import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { eligiblePublishedRead } from "@/lib/editorialRelease";

function incomplete(row) {
  return row?.error || row?.failed || row?.partial || row?.ok === false || row?.success === false ||
    row?.confirmed === false || row?.saved === false;
}

export function ownerTags(item) {
  return Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string" && tag.startsWith("user:")) : [];
}

export async function freshAccount() {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (incomplete(account) || (account?.id != null && (typeof account.id !== "string" || !account.id.trim()))) {
    throw new Error("Account unavailable");
  }
  return account;
}

export function isReaderFiction(item) {
  if (["AUDIO", "VIDEO", "PODCAST"].includes(String(item?.media_type || item?.content_type || "").toUpperCase())) return false;
  return ["FICTION", "BOOK"].includes(String(item?.content_type || "").toUpperCase()) ||
    /^FEMWELL_FICTION_/i.test(item?.provider || "") || Array.isArray(item?.chapters_json);
}

// A missing owner on a private record cannot be inferred from a saved item,
// a matching title or a catalogue response.
export function storyScope(item, ownerId) {
  if (!item?.id || incomplete(item) ||
      (item.status && item.status !== "PUBLISHED") || item.hidden || item.is_hidden ||
      item.is_active === false || item.deleted || item.is_deleted || item.archived ||
      (item.tags != null && !Array.isArray(item.tags))) return null;
  // The same publication gate applies to catalogue, direct and related reads.
  // A reviewed news edition can still be opened from the archive after it ages.
  if (item.provider === "FEMWELL_EDITORIAL" && !eligiblePublishedRead(item)) return null;
  const tags = ownerTags(item);
  if (tags.length > 1) return null;
  const ids = [item.user_id, item.owner_id, ...tags.map(tag => tag.slice(5))].filter(value => value != null);
  if (ids.length) {
    return typeof ownerId === "string" && ownerId.trim() && ids.every(id => id === ownerId) ? "owned" : null;
  }
  if (item.provider === "FEMWELL_FICTION_PERSONAL") return ownerId ? "work" : null;
  if (item.private || item.is_private || item.provider === "FEMWELL_AI_USER_REQUEST" ||
      item.visibility === "private" || item.visibility === "hidden") return null;
  return "public";
}

export async function resolveStoryOwner(item, ownerId) {
  const scope = storyScope(item, ownerId);
  if (scope === "public") return { item };
  if (scope === "owned") return { item, ownerId };
  if (scope !== "work") return null;
  const works = await withTimeout(base44.entities.FictionWork.filter({
    user_id: ownerId, lifestyle_item_id: item.id, scope: "PERSONAL_USER",
  }, "-created_date", 2), 6000, "Story ownership");
  if (!Array.isArray(works) || incomplete(works) || works.some(incomplete)) throw new Error("Story ownership unavailable");
  if (works.length !== 1 || !works[0]?.id || works[0].user_id !== ownerId ||
      works[0].lifestyle_item_id !== item.id || works[0].scope !== "PERSONAL_USER") return null;
  return (await freshAccount())?.id === ownerId ? { item, ownerId } : null;
}

export async function readStorySource(id, expectedOwnerId) {
  if (typeof id !== "string" || !id.trim()) return null;
  const rows = await withTimeout(base44.entities.LifestyleItems.filter({ id }, "-created_date", 2), 6000, "Reading");
  if (!Array.isArray(rows) || incomplete(rows) || rows.length > 1 || rows.some(row => incomplete(row) || row?.id !== id ||
      typeof row.title !== "string" || !row.title.trim())) throw new Error("Story lookup unavailable");
  const item = rows[0];
  if (!item) return null;
  if (storyScope(item) === "public") return { item };
  const owner = await freshAccount();
  if (!owner?.id || (expectedOwnerId !== undefined && expectedOwnerId !== owner.id)) return null;
  return resolveStoryOwner(item, owner.id);
}

export async function readFictionSource(id, ownerId) {
  if (!ownerId || (await freshAccount())?.id !== ownerId) throw new Error("Account changed");
  const result = await readStorySource(id, ownerId);
  if ((await freshAccount())?.id !== ownerId) throw new Error("Account changed");
  const item = result?.item;
  if (!item || (item.content_type && !isReaderFiction(item))) return null;
  if (item.chapters_json != null && (!Array.isArray(item.chapters_json) ||
      item.chapters_json.some(chapter => incomplete(chapter) || typeof chapter?.body !== "string" || !chapter.body.trim()))) {
    throw new Error("Incomplete story");
  }
  return item;
}
