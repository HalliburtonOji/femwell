import { base44 } from '@/api/base44Client';
import { withTimeout } from '@/utils/safeEntity';

// Preserve unambiguous v2 keys while escaping the owner/item delimiter.
export function articlePositionPrefix(owner) {
  if (typeof owner !== 'string' || !owner.trim()) return null;
  try { return `fw_article_pos_v2_${encodeURIComponent(owner).replaceAll('_', '%5F')}__`; }
  catch { return null; }
}

export function articlePositionKey(owner, itemId) {
  const prefix = articlePositionPrefix(owner);
  if (!prefix || typeof itemId !== 'string' || !itemId.trim()) return null;
  try {
    const id = encodeURIComponent(itemId).replace(/^_|_{2,}/g, value => value.replaceAll('_', '%5F'));
    return prefix + id;
  } catch { return null; }
}

export async function verifyReadingOwner(owner) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, 'Reading account');
  if (typeof owner !== 'string' || !owner.trim() || account?.id !== owner || failed(account)) throw new Error('Account changed');
}

function failed(value) {
  return value?.error || value?.failed || value?.partial || value?.success === false || value?.ok === false;
}

async function readRows(query, limit) {
  const rows = await withTimeout(base44.entities.LifestyleReadingPlace.filter(query, '-updated_date', limit), 6000, 'Reading places');
  if (!Array.isArray(rows) || rows.length > limit || failed(rows) || rows.some(failed)) throw new Error('Reading places unavailable');
  return rows;
}

// A content edit invalidates a paragraph coordinate rather than restoring a
// reader into a different sentence. Hash length + full text, not an array index.
export function readingRevision(text) {
  const value = String(text || '');
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return `${value.length}-${(hash >>> 0).toString(36)}`;
}

export function validOwnedPlace(row, owner, itemId, revision) {
  return !!(row?.id && row.user_id === owner && row.item_id === itemId &&
    Number.isSafeInteger(row.paragraph_index) && row.paragraph_index >= 1 &&
    row.content_revision === revision);
}

export async function readOwnedPlace(owner, itemId, revision) {
  if (!owner || !itemId || !revision) return null;
  await verifyReadingOwner(owner);
  const rows = await readRows({ user_id: owner, item_id: itemId }, 3);
  await verifyReadingOwner(owner);
  const latest = rows.find(row => row?.id && row.user_id === owner && row.item_id === itemId);
  return validOwnedPlace(latest, owner, itemId, revision) ? latest : null;
}

export async function writeOwnedPlace({ owner, itemId, revision, paragraphIndex }) {
  if (!owner || !itemId || !revision || !Number.isSafeInteger(paragraphIndex) || paragraphIndex < 1) return null;
  await verifyReadingOwner(owner);
  const payload = { user_id: owner, item_id: itemId, content_revision: revision, paragraph_index: paragraphIndex, updated_at: new Date().toISOString() };
  // Always choose the server's newest row at write time. Two first opens can
  // race into twins; future writes converge on one row rather than each tab
  // indefinitely updating its own stale ID.
  const rows = await readRows({ user_id: owner, item_id: itemId }, 3);
  if (rows.some(row => !row?.id || row.user_id !== owner || row.item_id !== itemId)) {
    throw new Error('Reading place unavailable');
  }
  const existing = rows.find(candidate => candidate?.id && candidate.user_id === owner && candidate.item_id === itemId) || null;
  await verifyReadingOwner(owner);
  const saved = await withTimeout(existing?.id
    ? base44.entities.LifestyleReadingPlace.update(existing.id, payload)
    : base44.entities.LifestyleReadingPlace.create(payload), 6000, 'Save reading place');
  await verifyReadingOwner(owner);
  if (failed(saved) || (saved?.user_id && saved.user_id !== owner) ||
      (saved?.item_id && saved.item_id !== itemId) || (existing && saved?.id && existing.id !== saved.id)) {
    throw new Error('Reading place not confirmed');
  }
  if (validOwnedPlace(saved, owner, itemId, revision) && saved.paragraph_index === paragraphIndex) return saved;
  const confirmed = await readOwnedPlace(owner, itemId, revision);
  if (!confirmed || confirmed.paragraph_index !== paragraphIndex) throw new Error('Reading place not confirmed');
  return confirmed;
}

export async function recentOwnedPlaces(owner) {
  if (!owner) return [];
  // A simultaneous first read on two devices can leave duplicate rows; keep
  // the latest exact article once, and do not let twins crowd out older places.
  const rows = await readRows({ user_id: owner }, 24);
  const seen = new Set();
  return rows.filter(row => {
    if (!row?.id || row.user_id !== owner || !row.item_id || seen.has(row.item_id)) return false;
    seen.add(row.item_id);
    return Number.isSafeInteger(row.paragraph_index) && row.paragraph_index >= 1 &&
      typeof row.content_revision === 'string' && row.content_revision.trim();
  }).slice(0, 8);
}
