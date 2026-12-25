import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { withTimeout } from '@/utils/safeEntity';
import {
  canContinue, classicContinuation, continuePositions, isLifestylePosition,
  recoverLegacyArticlePositions, visibleLifestyleItems,
} from './finishLifestyle';
import { recentOwnedPlaces, verifyReadingOwner } from '@/lib/lifestyleReadingPlace';

function cloudPosition(row) {
  const timestamp = Date.parse(row.updated_date || row.updated_at || '');
  return {
    bookId: row.item_id, kind: 'article', paragraphIndex: row.paragraph_index,
    contentRevision: row.content_revision, owned: true,
    ts: Number.isFinite(timestamp) ? timestamp : 0,
  };
}

function legacyFlag(ownerId) {
  return `fw_article_legacy_seen_${encodeURIComponent(ownerId)}`;
}

function hasLegacyPlaces(ownerId) {
  try {
    return !localStorage.getItem(legacyFlag(ownerId)) &&
      Object.keys(localStorage).some(key => {
        if (!key.startsWith('fw_article_pos_') || key.startsWith('fw_article_pos_v2_')) return false;
        try {
          const saved = JSON.parse(localStorage.getItem(key));
          const scroll = typeof saved === 'number' ? saved : saved?.scrollY;
          return Number.isFinite(scroll) && scroll > 40;
        } catch { return false; }
      });
  } catch { return false; }
}

// Only an exact, current, readable source may represent a saved place.
// One bounded query covers all non-classics, regardless of the number of marks.
async function loadSources(positions, ownerId) {
  const ids = positions.filter(pos => isLifestylePosition(pos.bookId)).slice(0, 24).map(pos => pos.bookId);
  if (!ids.length) return [];
  const result = await withTimeout(base44.entities.LifestyleItems.filter({
    id: { $in: ids }, status: 'PUBLISHED',
  }, '-created_date', ids.length), 6000, 'Continue reading');
  if (!Array.isArray(result) || result.error || result.failed || result.partial ||
      result.ok === false || result.success === false) throw new Error('Reading sources unavailable');
  const requested = new Set(ids);
  const exact = new Map();
  for (const item of result) {
    if (!requested.has(item?.id) || item.error || item.failed || item.ok === false || item.success === false) continue;
    exact.set(item.id, exact.has(item.id) ? null : item);
  }
  return visibleLifestyleItems([...exact.values()], ownerId);
}

// Catalogue metadata enriches numeric editions locally. Only returning to the
// route or leaving an embedded reader triggers another private lookup.
export default function useLifestyleContinuation({ enabled, active, ownerId, routePathname, catalogue }) {
  const [snapshot, setSnapshot] = useState(null);
  const sequence = useRef(0);
  const mounted = useRef(false);
  const resolvedRef = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; sequence.current++; };
  }, []);

  const refresh = useCallback(async () => {
    if (!mounted.current || !enabled || !active || !ownerId) return;
    const request = ++sequence.current;
    const current = () => mounted.current && sequence.current === request;
    try {
      await verifyReadingOwner(ownerId);
      if (!current()) return;
      const device = continuePositions(localStorage, { ownerId, includeLegacyArticle: false });
      let owned = [];
      try { owned = (await recentOwnedPlaces(ownerId)).map(cloudPosition); }
      catch { /* A failed sync still permits verified local places. */ }
      if (!current()) return;
      const byId = new Map();
      for (const pos of [...device, ...owned]) {
        const prior = byId.get(pos.bookId);
        if (!prior || pos.ts > prior.ts) byId.set(pos.bookId, pos);
      }
      const positions = [...byId.values()].sort((a, b) => b.ts - a.ts);
      // Drop stale entries at once, even while the next batch is in flight.
      const prior = resolvedRef.current?.ownerId === ownerId ? resolvedRef.current.sources : [];
      const legacyRecovery = hasLegacyPlaces(ownerId);
      setSnapshot({ ownerId, positions: device, sourcesById: new Map(prior.map(item => [item.id, item])), legacyRecovery });

      let sources;
      try { sources = await loadSources(positions, ownerId); }
      catch { sources = prior; }
      if (!current()) return;
      await verifyReadingOwner(ownerId);
      if (!current()) return;
      resolvedRef.current = { ownerId, sources };
      setSnapshot({ ownerId, positions, sourcesById: new Map(sources.map(item => [item.id, item])), legacyRecovery });
    } catch {
      if (!current()) return;
      resolvedRef.current = null;
      setSnapshot(null);
    }
  }, [ownerId, enabled, active]);

  const recoverLegacy = useCallback(async () => {
    if (!active || !enabled || !ownerId || snapshot?.ownerId !== ownerId || !snapshot.legacyRecovery) return 0;
    const request = sequence.current;
    try {
      await verifyReadingOwner(ownerId);
      if (!mounted.current || request !== sequence.current) return 0;
      const copied = recoverLegacyArticlePositions(localStorage, ownerId);
      if (copied) localStorage.setItem(legacyFlag(ownerId), '1');
      await refresh();
      return copied;
    } catch { return 0; }
  }, [ownerId, enabled, active, snapshot, refresh]);

  useEffect(() => {
    if (enabled && active && ownerId) refresh();
    else sequence.current++;
    if (!enabled || !ownerId) {
      setSnapshot(null);
      resolvedRef.current = null;
    }
  }, [enabled, active, ownerId, routePathname, refresh]);

  const items = useMemo(() => {
    if (!enabled || !ownerId || snapshot?.ownerId !== ownerId) return [];
    const results = [];
    for (const pos of snapshot.positions) {
      const classic = classicContinuation(pos, catalogue);
      if (classic) results.push(classic);
      else {
        const item = snapshot.sourcesById.get(pos.bookId);
        if (canContinue(item, pos)) results.push({ item, pos });
      }
      if (results.length === 3) break;
    }
    return results;
  }, [snapshot, catalogue, ownerId, enabled]);
  return { items, refresh, legacyRecovery: !!(enabled && ownerId && snapshot?.ownerId === ownerId && snapshot.legacyRecovery), recoverLegacy };
}
