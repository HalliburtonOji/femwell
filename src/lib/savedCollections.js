import { base44 } from "@/api/base44Client";
import { pickProfile } from "@/utils/userProfile";
import { parseSavedMeta } from "@/lib/savedItems";
import { withTimeout } from "@/utils/safeEntity";
import { findSkyPiece, skyLessonRoute } from "@/components/lifestyle-elite/sky/skyLessons";
const SKY_ROUTES = new Set(["/Lifestyle", "/LivingLifestyleDemo", "/LivingAtelierDemo", "/LivingReadingRoomDemo", "/SkyWorldsDemo", "/FocusedLifestyleDemo", "/CalmLifestyleDemo"]);
const cleanText = value => String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const validId = value => typeof value === "string" && !!value.trim() && value === value.trim();
const savedTypes = new Set(["ADVICE", "LIFESTYLE", "CONTENT", "PROGRAM", "JOURNAL", "EVENT"]);

function visibleKeep(item, ownerId) {
  if (!item || !validId(item.id) || typeof item.title !== "string" || !item.title.trim() || item.error || item.ok === false ||
      item.success === false || (item.status && item.status !== "PUBLISHED") || item.is_active === false ||
      (item.user_id && item.user_id !== ownerId) || (item.owner_id && item.owner_id !== ownerId) ||
      (item.tags != null && !Array.isArray(item.tags))) return false;
  const tags = Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string" && tag.startsWith("user:")) : [];
  if (tags.length) return tags.length === 1 && tags[0] === "user:" + ownerId;
  return !["FEMWELL_AI_USER_REQUEST", "FEMWELL_FICTION_PERSONAL"].includes(item.provider);
}

async function resolveSource(item, ownerId) {
  if (visibleKeep(item, ownerId)) return { item };
  // Some older personal books have a verified FictionWork rather than an owner tag.
  if (item?.provider === "FEMWELL_FICTION_PERSONAL" && visibleKeep({ ...item, provider: null }, ownerId) &&
      !item.tags?.some?.(tag => typeof tag === "string" && tag.startsWith("user:"))) {
    const works = await withTimeout(base44.entities.FictionWork.filter({
      user_id: ownerId, lifestyle_item_id: item.id, scope: "PERSONAL_USER",
    }, "-created_date", 2));
    if (Array.isArray(works) && works.length === 1 && works[0]?.id && works[0].user_id === ownerId &&
        works[0].lifestyle_item_id === item.id && works[0].scope === "PERSONAL_USER" &&
        !works[0].error && works[0].success !== false) return { item };
  }
  return { error: true, blocked: true };
}

async function keepBatch(ids, ownerId) {
  const query = ids.length === 1 ? { id: ids[0] } : { id: { $in: ids } };
  const rows = await withTimeout(base44.entities.LifestyleItems.filter(query, undefined, ids.length), 6000, "Kept items");
  const requested = new Set(ids);
  if (!Array.isArray(rows) || rows.length > ids.length || rows.some(row => !requested.has(row?.id)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Invalid kept sources");
  const found = new Map(rows.map(row => [row.id, row]));
  return new Map(await Promise.all(ids.map(async id => {
    const item = found.get(id);
    return [id, item ? await resolveSource(item, ownerId).catch(() => ({ error: true })) : { item: null }];
  })));
}

// Share lookups across pool renders only within the same mounted owner and
// revision. A new explicit refresh gets its own map and fresh source records.
export async function resolveLifestyleKeeps(ownerId, ids, { items = [], lookups = new Map(), active = () => true } = {}) {
  if (!validId(ownerId) || !active()) return new Map();
  const sources = new Map(items.filter(item => visibleKeep(item, ownerId)).map(item => [item.id, item]));
  const unique = [...new Set(ids.filter(validId))];
  const missing = unique.filter(id => !sources.has(id) && !lookups.has(id));
  const width = missing.length < 6 ? 1 : 24;
  for (let start = 0; start < missing.length && active(); start += width * 4) {
    const pending = [];
    for (let offset = start; offset < Math.min(start + width * 4, missing.length); offset += width) {
      const ids = missing.slice(offset, offset + width).filter(id => !lookups.has(id));
      if (!ids.length) continue;
      const batch = keepBatch(ids, ownerId).catch(() => new Map());
      for (const id of ids) lookups.set(id, batch.then(result => result.get(id) || { error: true }));
      pending.push(batch);
    }
    await Promise.all(pending);
  }
  if (!active()) return new Map();
  return new Map(await Promise.all(unique.map(async id => [
    id, sources.has(id) ? { item: sources.get(id) } : await lookups.get(id),
  ])));
}

// Shared by the routed detail and its in-place card. A failed read is never an
// empty collection; use the latest canonical profile and exact physical records.
async function readAuthorityPages(entity, filter, validate, ownerId, assertOwner) {
    const rows = [], seen = new Set();
    for (let skip = 0; ; skip += 100) {
      const page = await withTimeout(entity.filter(filter, "-created_date", 100, skip));
      if (!Array.isArray(page) || page.length > 100 || page.some(row => !validId(row?.id) || row.user_id !== ownerId ||
          row.error || row.ok === false || row.success === false || !validate(row))) throw new Error("Authority unavailable");
      const fresh = page.filter(row => !seen.has(row.id));
      fresh.forEach(row => { seen.add(row.id); rows.push(row); });
      if (page.length < 100) return rows;
      if (!fresh.length) throw new Error("Authority pagination stalled");
      await assertOwner();
    }
}

export async function readSavedFindAuthority(ownerId, itemType, itemId, recordId, assertOwner) {
  await assertOwner();
  const filter = { user_id: ownerId, item_type: itemType, ...(itemId ? { item_id: itemId } : { id: recordId }) };
  const rows = await readAuthorityPages(base44.entities.SavedItems, filter, row => row.item_type === itemType && (itemId ? row.item_id === itemId : row.id === recordId), ownerId, assertOwner);
  await assertOwner();
  return rows;
}

export async function readLifestyleFindAuthority(ownerId, itemId, assertOwner) {
  await assertOwner();
  const [profiles, physical] = await Promise.all([
    readAuthorityPages(base44.entities.UserProfile, { user_id: ownerId }, row => ["saved_item_ids", "liked_item_ids"].every(field => row[field] === undefined || (Array.isArray(row[field]) && row[field].every(id => typeof id === "string"))), ownerId, assertOwner),
    readSavedFindAuthority(ownerId, "LIFESTYLE", itemId, null, assertOwner),
  ]);
  await assertOwner();
  return { profile: pickProfile(profiles), physical };
}
function safeSavedHref(value) {
  if (typeof value !== "string" || !value || /[\u0000-\u0020\\]/.test(value)) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function savedReturnRoute(row, lifestyleItem) {
  const meta = parseSavedMeta(row) || {};
  if (meta.kind === "sky-lesson") {
    if (!/^[\w-]{1,160}$/.test(String(meta.lessonId || "")) || !/^\d{1,6}$/.test(String(meta.lessonVersion ?? ""))) return null;
    const lesson = findSkyPiece(meta.lessonId,meta.lessonVersion) || {id:meta.lessonId,version:meta.lessonVersion};
    try {
      const recorded = new URL(meta.route, "https://femwells.com");
      if (recorded.origin !== "https://femwells.com" || !SKY_ROUTES.has(recorded.pathname)) return null;
      const bulletinRoute = skyLessonRoute(lesson, recorded.searchParams.get("direction") || "letter", recorded.pathname);
      if (!meta.shortListenId) return bulletinRoute;
      if (!/^[\w-]{1,160}$/.test(String(meta.shortListenId)) || !/^\d{1,6}$/.test(String(meta.shortListenVersion ?? ""))) return null;
      if (recorded.searchParams.get("listen") !== String(meta.shortListenId) || recorded.searchParams.get("listenVersion") !== String(meta.shortListenVersion)) return null;
      const exact = new URL(bulletinRoute, "https://femwells.com");
      exact.searchParams.set("listen", meta.shortListenId);
      exact.searchParams.set("listenVersion", String(meta.shortListenVersion));
      return `${exact.pathname}${exact.search}${exact.hash}`;
    } catch { return null; }
  }
  if (lifestyleItem) {
    const fiction = lifestyleItem.content_type === "FICTION" || /^FEMWELL_FICTION_/.test(lifestyleItem.provider || "");
    return `/${fiction ? "FictionReader" : "LifestyleDetail"}?id=${encodeURIComponent(lifestyleItem.id)}`;
  }
  const href = safeSavedHref(meta.route) || safeSavedHref(meta.url) || safeSavedHref(meta.content_url);
  if (row.item_type === "EVENT" && href?.startsWith("http:")) return null;
  if (row.item_type === "EVENT" && href?.startsWith("/")) {
    const url = new URL(href, "https://femwells.com");
    const ids = url.searchParams.getAll("event");
    if (url.pathname !== "/Events" || (ids.length && (ids.length !== 1 || !row.item_id || ids[0] !== row.item_id))) return null;
  }
  if (row.item_type === "CONTENT" && href?.startsWith("/")) {
    const url = new URL(href, "https://femwells.com");
    if (url.pathname === "/ContentPlayer") {
      const ids = url.searchParams.getAll("id");
      if (ids.length && (ids.length !== 1 || ids[0] !== row.item_id || url.searchParams.has("content_key"))) return null;
    }
  }
  if (row.item_type === "PROGRAM" && href?.startsWith("/")) {
    const url = new URL(href, "https://femwells.com");
    if (url.pathname === "/ProgramsHub" && url.searchParams.getAll("program_key").length > 1) return null;
  }
  return href
    || (row.item_type === "ADVICE" ? "/Assistant" : row.item_type === "JOURNAL" ? "/Journal" : null);
}

// Presentation reconciliation only: every physical owner record is retained for an explicit removal.
export function mergeSavedCollections(rows, profile, resolutions) {
  const merged = new Map();
  for (const row of rows) {
    if (!validId(row?.id) || !validId(row.user_id) || !savedTypes.has(row.item_type) || !validId(row.item_id) ||
        (profile?.user_id && row.user_id !== profile.user_id)) continue;
    const key = `${row.item_type}:${row.item_id || row.id}`;
    const prior = merged.get(key);
    if (prior) prior._savedRecords.push(row);
    else merged.set(key, { ...row, title: typeof row.title === "string" ? row.title : "Saved item",
      preview_text: typeof row.preview_text === "string" ? row.preview_text : "", _savedRecords: [row] });
  }
  for (const id of Array.isArray(profile?.saved_item_ids) ? profile.saved_item_ids : []) {
    if (!validId(id)) continue;
    const key = `LIFESTYLE:${id}`;
    const result = resolutions.get(id);
    const actual = result?.item;
    const prior = merged.get(key);
    const publicLesson = parseSavedMeta(prior || {})?.kind === "sky-lesson";
    merged.set(key, { ...(prior || { id: `profile:${id}`, user_id: profile.user_id, item_type: "LIFESTYLE", item_id: id, _savedRecords: [] }),
      title: actual?.title || prior?.title || "A kept Lifestyle find",
      preview_text: prior?.preview_text || cleanText(actual?.summary || actual?.lede || actual?.description),
      _profileId: profile.id, _lifestyleItem: actual || null,
      _unavailable: publicLesson ? null : result?.error ? "This find couldn’t load." : !actual ? "This find is no longer available." : null,
    });
  }
  return [...merged.values()].map(row => {
    const meta = parseSavedMeta(row) || {};
    const entityKeep = row.item_type === "LIFESTYLE" && meta.kind !== "sky-lesson";
    const result = entityKeep ? resolutions.get(row.item_id) : null;
    const item = row._lifestyleItem || result?.item;
    // Both stores need a successful exact lookup. A stale saved URL is not proof
    // that its underlying object still exists, and a failed read is not deletion.
    const unavailable = entityKeep
      ? result?.error || !resolutions.has(row.item_id) ? "This find couldn’t load."
        : !item ? "This find is no longer available." : null
      : row._unavailable || null;
    const route = unavailable ? null : savedReturnRoute(row, item);
    return { ...row, _lifestyleItem: item || null, _unavailable: unavailable, _href: route, meta_json: JSON.stringify({ ...meta, route, url: null, content_url: null }) };
  }).sort((a, b) => String(b.created_at || b.created_date || "").localeCompare(String(a.created_at || a.created_date || "")));
}

export async function readOwnerSavedRows(userId) {
  const rows = [], seen = new Set();
  if (!userId) return rows;
  for (let skip = 0; ; skip += 150) {
    try {
      const page = await withTimeout(base44.entities.SavedItems.filter({ user_id: userId }, "-created_at", 150, skip));
      if (!Array.isArray(page) || page.length > 150) throw new Error("Invalid saved collection response");
      const fresh = page.filter(row => validId(row?.id) && row.user_id === userId && savedTypes.has(row.item_type) &&
        validId(row.item_id) && !row.error && row.ok !== false && row.success !== false && !seen.has(row.id));
      for (const row of fresh) {
        if (seen.has(row.id)) throw new Error("Duplicate saved record");
        seen.add(row.id);
        rows.push(row);
      }
      if (fresh.length !== page.length) throw new Error("Incomplete saved records");
      if (page.length < 150) return rows;
    } catch (cause) {
      const error = new Error("Saved collection could not finish", { cause });
      error.partialRows = rows;
      throw error;
    }
  }
}

