// Existing content, honestly fitted and identified. No alternate persistence store.
import { knownUnplayableAudio } from "@/data/lifestyleMediaAvailability";
import { readerPositions } from "@/components/lifestyle/readerStorage";
import { articlePositionKey, articlePositionPrefix, readingRevision } from "@/lib/lifestyleReadingPlace";
import { eligibleCurrentRead } from "@/data/editorialNews";
import { buildBookChapters } from "@/components/lifestyle/bookChapters";
export function authoredJoyId(kind, title) {
  let hash = 2166136261;
  for (const ch of String(title || '').normalize('NFKC').trim()) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return `${kind}-${(hash >>> 0).toString(36)}`;
}

export function timeFit(rows, seconds) {
  return [...(rows || [])].filter(row => Number(row.duration_seconds) > 0 && Number(row.duration_seconds) <= seconds)
    .sort((a, b) => Number(a.duration_seconds) - Number(b.duration_seconds))[0] || null;
}

// Prefer a known complete, playable episode for a real evening. An unknown
// runtime, multipart episode or show directory remains available in Listen.
export function eveningListen(rows) {
  const playable = (rows || []).filter(row => row?.audio_url && !knownUnplayableAudio(row) &&
    Number(row.duration_seconds) >= 1200 && Number(row.duration_seconds) <= 5400 &&
    !/\b(?:part|episode|ep\.?|pt\.?)\s*2\b/i.test(row.title || ''));
  return playable.find(row => /how to fail with elizabeth day/i.test(row.source_name || '') &&
    /mel giedroyc and aj odudu/i.test(row.title || '')) ||
    [...playable].sort((a, b) => Number(a.duration_seconds) - Number(b.duration_seconds))[0] || null;
}

export function smallJoysFirst(rows) {
  return [...(rows || [])].sort((a, b) => Number(b?.doable?.kind === 'try') - Number(a?.doable?.kind === 'try'));
}

export function reviewedDiscoveriesFirst(rows) {
  return [...(rows || [])].sort((a, b) => Number(b?.sourceName !== 'Archive · source review pending') - Number(a?.sourceName !== 'Archive · source review pending'));
}

export function gutenbergReaderHref(item) {
  const raw=item?._raw || item;
  const id=item?._gutenbergId || item?.gutenbergId || raw?._gutenbergId || raw?.gutenbergId;
  const exact = exactGutenbergId(id);
  return exact ? `/BookReader?gutenberg_id=${exact}` : null;
}

// An edition is its exact positive numeric identity, never a title match.
export function exactGutenbergId(value) {
  const id = String(value ?? '');
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

export function isLifestylePosition(id) {
  return typeof id === 'string' && id.length >= 12 && id.length <= 160 &&
    /^[A-Za-z0-9_-]+$/.test(id) && !id.startsWith('daily_') && !/^[+-]?\d+(?:e[+-]?\d+)?$/i.test(id);
}

export function visibleLifestyleItems(items, ownerId) {
  return items.filter(item => {
    if (!item || (item.user_id && item.user_id !== ownerId) || (item.owner_id && item.owner_id !== ownerId) ||
        (item.tags != null && !Array.isArray(item.tags))) return false;
    const tags = Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === 'string' && tag.startsWith('user:')) : [];
    if (tags.length) return !!ownerId && tags.length === 1 && tags[0] === 'user:' + ownerId;
    return !['FEMWELL_FICTION_PERSONAL', 'FEMWELL_AI_USER_REQUEST'].includes(item.provider);
  });
}

export function canContinue(item, pos) {
  if (item?.id !== pos.bookId || !eligibleCurrentRead(item) || typeof item.title !== 'string' ||
      !item.title.trim() || item.hidden || item.deleted || item.is_deleted || item.archived) return false;
  const type = String(item.content_type || '').toUpperCase();
  if (/PODCAST|AUDIO|VIDEO|CLIP|TIKTOK|INSTAGRAM|REEL/i.test(item.media_type || '')) return false;
  if (pos.kind === 'book') {
    if (type !== 'FICTION') return false;
    const chapter = buildBookChapters(item)[pos.chapterIndex];
    return typeof chapter?.body === 'string' && !!chapter.body.trim();
  }
  if (!['ARTICLE', 'GUIDE', 'NEWS', 'STORY'].includes(type) || /^FEMWELL_AI/i.test(item.provider || '')) return false;
  if (typeof item.lede !== 'string' || !item.lede.trim()) return false;
  if (pos.owned && item.provider !== 'FEMWELL_EDITORIAL') return false;
  const revision = pos.contentRevision || pos.revision;
  return !revision || (typeof item.lede === 'string' && readingRevision(item.lede) === revision);
}

export function classicContinuation(pos, catalogue = []) {
  const id = pos?.kind === 'book' && exactGutenbergId(pos.bookId);
  if (!id) return null;
  const metadata = catalogue.find(book => exactGutenbergId(book._gutenbergId ?? book.gutenbergId ?? book.gutenberg_id) === id);
  // Catalogue titles describe the matching edition only. Old marks have no
  // parser provenance, so their chapter/page must not be sold as verified here.
  return { item: {
    id: `gut-${id}`, _gutenbergId: id, _book: 'gutenberg', content_type: 'FICTION',
    title: (typeof metadata?.title === 'string' && metadata.title.trim()) || `Project Gutenberg book ${id}`,
    source_name: 'Project Gutenberg', author_name: metadata?.author || '', summary: metadata?.summary || '',
  }, pos };
}

export function rankedReads(feed, rows) {
  const seen = new Set();
  return [...(feed || []), ...(rows || [])].filter(row => row?.id && row.title && !seen.has(row.id) && seen.add(row.id));
}

export function continuePositions(storage, { ownerId = null, includeLegacyArticle = !ownerId } = {}) {
  const rows = ownerId ? readerPositions(storage, ownerId) : [];
  const prefix = articlePositionPrefix(ownerId);
  // Reader timestamps come from Date.now(). Damage to recency must never
  // delete a valid place or let Infinity/string coercion lead the selection.
  const timestamp = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
  try {
    for (const key of Object.keys(storage)) {
      try {
        if (!ownerId && key.startsWith('fw_reader_pos_') && !key.startsWith('fw_reader_pos_v2_')) {
          const pos = JSON.parse(storage.getItem(key) || '{}');
          const bookId = key.slice(14);
          if (!pos || typeof pos !== 'object' || Array.isArray(pos)) continue;
          // Numeric classics need an actual valid saved place. Missing legacy
          // paragraph/page fields are allowed; malformed coordinates are not.
          if (/^\d+$/.test(bookId) && (!exactGutenbergId(bookId) ||
            !Number.isSafeInteger(pos.chapterIndex) || pos.chapterIndex < 0 ||
            ['pageInChapter', 'paragraphIndex'].some(field => pos[field] != null && (!Number.isSafeInteger(pos[field]) || pos[field] < 0)))) continue;
          rows.push({ ...pos, bookId, kind: 'book', ts: timestamp(pos.ts) });
        } else if (prefix && key.startsWith(prefix)) {
          const saved = JSON.parse(storage.getItem(key) || 'null');
          const scrollY = saved?.scrollY;
          const bookId = decodeURIComponent(key.slice(prefix.length));
          if (articlePositionKey(ownerId, bookId) !== key || !Number.isFinite(scrollY) || scrollY <= 40 ||
              (saved?.paragraphIndex != null && (!Number.isSafeInteger(saved.paragraphIndex) || saved.paragraphIndex < 0)) ||
              (saved?.revision != null && typeof saved.revision !== 'string')) continue;
          rows.push({ bookId, kind: 'article', scrollY, paragraphIndex: saved?.paragraphIndex, revision: saved?.revision, ts: timestamp(saved?.ts) });
        } else if (includeLegacyArticle && key.startsWith('fw_article_pos_') && !key.startsWith('fw_article_pos_v2_')) {
          const saved = JSON.parse(storage.getItem(key) || '0');
          const scrollY = Number(typeof saved === 'number' ? saved : saved?.scrollY);
          if (Number.isFinite(scrollY) && scrollY > 40) rows.push({ bookId: key.slice(15), kind: 'article', scrollY, ts: timestamp(saved?.ts) });
        }
      } catch { /* one damaged position cannot hide the others */ }
    }
  } catch { return []; }
  return rows.filter(p => p.bookId).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
}

// Old article keys have no owner. Never import them silently into whoever is
// signed in now; offer a one-time, explicit recovery on this device instead.
export function recoverLegacyArticlePositions(storage, ownerId) {
  if (!ownerId) return 0;
  let copied = 0;
  for (const pos of continuePositions(storage).filter(row => row.kind === 'article')) {
    const key = articlePositionKey(ownerId, pos.bookId);
    try {
      if (!key || storage.getItem(key)) continue;
      const value = JSON.stringify({ scrollY: pos.scrollY, ts: pos.ts, legacyImported: true });
      storage.setItem(key, value);
      if (storage.getItem(key) === value) copied++;
    } catch { /* storage unavailable: leave the old mark untouched */ }
  }
  return copied;
}
// Both the initial/background shell load and Sky's settled publisher use this
// owner/date contract, so a late stale fetch cannot undo a newly produced reading.
export function newestOwnedReading(previous, incoming, ownerId, preferCurrent = false) {
  const valid = row => row?.user_id === ownerId && !!ownerId && typeof row.id === "string" && !!row.id.trim() && /^\d{4}-\d{2}-\d{2}$/.test(row.reading_date || "") && !Number.isNaN(Date.parse(`${row.reading_date}T12:00:00Z`)) && new Date(`${row.reading_date}T12:00:00Z`).toISOString().slice(0,10) === row.reading_date;
  const current = valid(previous) ? previous : null;
  if (!valid(incoming)) return current;
  if (!current) return incoming;
  if (current.reading_date !== incoming.reading_date) return current.reading_date > incoming.reading_date ? current : incoming;
  // Same record: a confirmed update wins. Different records: follow the
  // producer's newest-created ordering, preserving every older exact ID.
  const fields = current.id === incoming.id ? ["updated_date", "updated_at", "created_date", "created_at"] : ["created_date", "created_at"];
  const time = row => fields.map(field => Date.parse(row[field] || "")).find(Number.isFinite);
  const before = time(current), after = time(incoming);
  if (Number.isFinite(before) && Number.isFinite(after) && before !== after) return before > after ? current : incoming;
  return preferCurrent ? current : incoming;
}
