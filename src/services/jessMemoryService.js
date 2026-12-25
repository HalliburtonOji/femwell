// Manual memories are private, owner-scoped records. Opening or closing Jess
// never sends a transcript to an extractor or pays for an extra agent turn.
import { base44 } from "@/api/base44Client";
import { hasAiConsent } from "@/utils/consent";
import { withTimeout } from "@/utils/safeEntity";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { settingsAccount, saveSettingsProfile } from "@/components/profile/profileData";

const pending = new Map();
const uncertainCreates = new Map();
const pendingProfiles = new Set();

export function readJessPrivacy(profile) {
  let privacy = profile?.jess_privacy;
  if (typeof privacy === "string") {
    try { privacy = JSON.parse(privacy); } catch { privacy = null; }
  }
  const valid = privacy && typeof privacy === "object" && !Array.isArray(privacy);
  return {
    read_journal: !!valid && privacy.read_journal === true,
    reference_past: !!profile && (privacy === undefined ||
      (!!valid && (privacy.reference_past === undefined || privacy.reference_past === true))),
    share_anon: !!valid && privacy.share_anon === true,
  };
}

function canRemember(profile) {
  return !!profile?.user_id && hasAiConsent(profile) && readJessPrivacy(profile).reference_past;
}

export function allowsJessMemory(profile) {
  return canRemember(profile) && !pending.has(profile.user_id);
}

export async function readJessSettings(userId) {
  if (!userId) throw new Error("Account unavailable");
  await settingsAccount(userId);
  const rows = await withTimeout(readProfileRows(userId), 6000, "Jess settings");
  await settingsAccount(userId);
  if (!Array.isArray(rows) || rows.some(row => !row?.id || row.user_id !== userId || row.error || row.success === false || row.ok === false) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Unverified profile");
  const profile = pickProfile(rows);
  // A stale duplicate profile must not turn a recorded opt-out back on.
  if (rows.some(row => (row.consent_ai_processing !== undefined &&
    row.consent_ai_processing !== profile.consent_ai_processing) ||
    (row.jess_privacy !== undefined && JSON.stringify(readJessPrivacy(row)) !== JSON.stringify(readJessPrivacy(profile))))) {
    throw new Error("Conflicting privacy settings");
  }
  return profile;
}

function notify(userId) {
  globalThis.dispatchEvent(new globalThis.CustomEvent("jess-memory-change", { detail: { owner: userId } }));
}

function writeForOwner(userId, task) {
  if (!userId || pending.has(userId)) throw new Error("Jess is still saving");
  // A timed-out request can still finish. Keep the lock until it settles.
  const request = Promise.resolve().then(task).finally(() => {
    pending.delete(userId);
    notify(userId);
  });
  pending.set(userId, request);
  return withTimeout(request, 18000, "Jess save");
}

export async function saveJessPreferences(user, original, changes) {
  return writeForOwner(user?.id, async () => {
    const current = await readJessSettings(user.id);
    if (current?.id !== original?.id || (original && original.user_id !== user.id)) {
      throw new Error("Profile changed");
    }
    const patch = {
      jess_name: changes.jess_name,
      jess_character: changes.jess_character,
      jess_proactivity: changes.jess_proactivity,
      jess_privacy: changes.jess_privacy,
    };
    if (!current && pendingProfiles.has(user.id)) throw new Error("Previous preferences are unconfirmed");
    if (!current) pendingProfiles.add(user.id);
    const saved = await saveSettingsProfile(user, original, patch);
    if (saved?.user_id !== user.id || !saved.id) throw new Error("Unconfirmed preferences");
    pendingProfiles.delete(user.id);
    return saved;
  });
}

// Retain the old entry point for older callers. Memory creation is explicit.
export async function extractMemoriesFromConversation() {
  return { extracted: 0, reason: "manual-only" };
}

async function readMemories(userId, query, limit, offset = 0) {
  const rows = await withTimeout(base44.entities.JessMemory.filter(
    { user_id: userId, ...query }, "-importance_score", limit, offset,
  ), 6000, "Jess memories");
  await settingsAccount(userId);
  if (!Array.isArray(rows) || rows.length > limit || rows.some(row =>
    !row?.id || row.user_id !== userId || row.error || row.success === false || row.ok === false ||
    typeof row.content !== "string" || !row.content.trim() ||
    Object.entries(query).some(([key, value]) => row[key] !== value)) ||
    new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Unverified memories");
  return rows;
}

async function readActive(userId) {
  const records = new Map();
  for (;;) {
    const rows = await readMemories(userId, { is_active: true }, 100, records.size);
    for (const row of rows) {
      if (records.has(row.id)) throw new Error("Incomplete memories");
      records.set(row.id, row);
    }
    if (rows.length < 100) return [...records.values()];
    if (records.size >= 5000) throw new Error("Too many memories to verify");
  }
}

export async function loadTopMemories(userId, limit = 5) {
  if (!userId || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) return [];
  try {
    if (!allowsJessMemory(await readJessSettings(userId))) return [];
    const rows = await readMemories(userId, { is_active: true }, limit);
    return allowsJessMemory(await readJessSettings(userId)) ? rows : [];
  } catch { return []; }
}

export async function loadManagedMemories(userId) {
  const profile = await readJessSettings(userId);
  if (!allowsJessMemory(profile)) return { profile, rows: [] };
  const rows = await readActive(userId).catch(() => null);
  const latest = await readJessSettings(userId);
  if (latest?.id !== profile.id || !allowsJessMemory(latest)) throw new Error("Privacy settings changed");
  return { profile: latest, rows };
}

async function checkPermission(userId) {
  if (!canRemember(await readJessSettings(userId))) throw new Error("Memory is off");
}

function validContent(content) {
  const text = typeof content === "string" ? content.trim() : "";
  if (text.length < 4 || text.length > 240) throw new Error("Enter 4 to 240 characters");
  return text;
}

export async function createUserMemory(userId, content) {
  const text = validContent(content);
  return writeForOwner(userId, async () => {
    await checkPermission(userId);
    const fields = {
      user_id: userId, memory_type: "explicit_statement", content: text,
      source_conv_id: "user-added", importance_score: 8, is_active: true, tags: "user-added",
    };
    const matching = await readMemories(userId, { content: text, is_active: true, source_conv_id: "user-added" }, 2);
    if (matching.length > 1) throw new Error("Ambiguous memory");
    if (matching.length === 1) {
      await checkPermission(userId);
      if (uncertainCreates.get(userId) === text) uncertainCreates.delete(userId);
      return matching[0];
    }
    if (uncertainCreates.has(userId)) throw new Error("Earlier memory is unconfirmed");
    await checkPermission(userId);
    uncertainCreates.set(userId, text);
    const created = await base44.entities.JessMemory.create(fields);
    if (!created?.id || created.user_id !== userId || created.content !== text ||
        created.is_active !== true || created.error || created.success === false || created.ok === false) throw new Error("Unconfirmed memory");
    const [confirmed] = await readMemories(userId, { id: created.id, content: text, is_active: true }, 2);
    if (!confirmed) throw new Error("Unconfirmed memory");
    await checkPermission(userId);
    uncertainCreates.delete(userId);
    return confirmed;
  });
}

async function writeMemory(userId, id, patch) {
  const receipt = await base44.entities.JessMemory.update(id, patch);
  if (receipt?.id !== id || receipt.user_id !== userId || receipt.error || receipt.success === false || receipt.ok === false ||
      !Object.entries(patch).every(([field, value]) => receipt[field] === value)) throw new Error("Unconfirmed change");
}

async function updateOwned(userId, id, patch) {
  if (!id) throw new Error("Memory unavailable");
  const rows = await readMemories(userId, { id, is_active: true }, 2);
  if (rows.length !== 1) throw new Error("Memory changed");
  if (patch.content) await checkPermission(userId);
  await writeMemory(userId, id, patch);
  const confirmed = await readMemories(userId, { id, ...patch }, 2);
  if (confirmed.length !== 1 || (patch.content && !confirmed[0].is_active)) throw new Error("Unconfirmed change");
  if (patch.content) await checkPermission(userId);
  return true;
}

export async function deactivateMemory(memoryId, userId) {
  return writeForOwner(userId, async () => {
    await settingsAccount(userId);
    return updateOwned(userId, memoryId, { is_active: false });
  });
}

export async function updateMemoryContent(memoryId, content, userId) {
  const text = validContent(content);
  return writeForOwner(userId, async () => {
    await checkPermission(userId);
    return updateOwned(userId, memoryId, { content: text });
  });
}

export async function deactivateAllMemories(userId) {
  return writeForOwner(userId, async () => {
    await settingsAccount(userId);
    const records = await readActive(userId);
    // Verify the complete collection before touching any row. Each write
    // requires an exact receipt. Read back the active collection once.
    for (const row of records) {
      await settingsAccount(userId);
      await writeMemory(userId, row.id, { is_active: false });
    }
    if ((await readActive(userId)).length) throw new Error("Some memories remain");
    await settingsAccount(userId);
    const key = "jess_memory_" + userId;
    globalThis.localStorage.removeItem(key);
    if (globalThis.localStorage.getItem(key) !== null) throw new Error("Device memory remains");
    uncertainCreates.delete(userId);
    return records.length;
  });
}

// ─── Render helper — memory_type → display label + colour token ───────────
// Used by JessSettingsSheet to render the badge next to each memory.
// Returns { label, bg, fg } so the badge component doesn't need to
// hard-code its own switch statement.
export function memoryTypeBadge(memoryType) {
  switch (memoryType) {
    case "preference":         return { label: "Preference",  bg: "#D4E6D4", fg: "#3A5A3A" }; // sage tints
    case "health_pattern":     return { label: "Pattern",     bg: "#F5D8DA", fg: "#7A2935" }; // blush tints
    case "emotional_context":  return { label: "Emotional",   bg: "#EDE4F8", fg: "#4A3B7A" }; // luteal lavender
    case "explicit_statement": return { label: "She said",    bg: "#EDE6D5", fg: "#3A2C1A" }; // cream/espresso
    case "goal":               return { label: "Goal",        bg: "#F5E8B0", fg: "#7A6320" }; // gold tints
    case "follow_up":          return { label: "Follow up",   bg: "#F4EDDB", fg: "#9B8B7A" }; // cream/muted
    default:                   return { label: "Memory",      bg: "#EDE6D5", fg: "#9B8B7A" };
  }
}
