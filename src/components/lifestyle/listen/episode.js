// Adapt an existing card without losing its canonical episode, words or publisher.
export function playableEpisode(item, audioUrl, duration, label) {
  const raw = item?._raw || item || {};
  return {...raw,...item,id:item?.id || raw.id,audio_url:audioUrl || raw.audio_url,
    title:item?.title || raw.title || label,source_name:item?.sourceName || raw.source_name || item?.kind || 'FemWell',
    image_url:item?.imageUrl || raw.image_url,duration_seconds:duration || raw.duration_seconds,
    transcript:item?.transcript || raw.transcript};
}
export function episodeSourceUrl(episode) {
  for (const value of [episode?.episode_url,episode?.content_url,episode?.source_url,episode?.audio_url]) {
    try {const url=new URL(value);if (['https:','http:'].includes(url.protocol)) return url.href;} catch { /* no real source */ }
  }
  return null;
}

export function failedMediaReceipt(value) {
  return value?.error || value?.partial || value?.partialFailure || value?.failed ||
    value?.ok === false || value?.success === false || value?.confirmed === false ||
    value?.saved === false || ["error", "partial", "failed"].includes(value?.status);
}

// Personal catalogue rows can carry an explicit owner or a user tag. Conflicting
// identifiers and personal sources without a verifiable owner stay private.
export function episodeOwner(episode) {
  const raw = episode?._raw || episode;
  const ids = new Set();
  for (const row of raw === episode ? [raw] : [episode, raw]) {
    if (!row) continue;
    if (row.hidden || row.is_hidden || row.is_active === false || row.deleted || row.is_deleted || row.archived ||
        failedMediaReceipt(row) || row.visibility === "hidden" ||
        (row.tags != null && !Array.isArray(row.tags))) return false;
    const tags = Array.isArray(row.tags) ? row.tags.filter(tag => typeof tag === "string" && tag.startsWith("user:")) : [];
    if (tags.length > 1 || ["FEMWELL_FICTION_PERSONAL", "FEMWELL_AI_USER_REQUEST"].includes(row.provider) && !tags.length) return false;
    const fields = [row.owner_id, row.user_id, ...tags.map(tag => tag.slice(5))];
    for (const value of fields) {
      if (value == null) continue;
      if (typeof value !== "string" || !value.trim() || value.trim() !== value) return false;
      ids.add(value);
    }
  }
  if (ids.size > 1 || (!ids.size && [episode, raw].some(row => row?.private || row?.is_private ||
      row?.visibility === "private" || row?.visibility === "hidden"))) return false;
  return ids.values().next().value || null;
}

export function mediaUrl(value) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) return null;
  try {
    const parsed = new URL(value, window.location.href);
    return ["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password ? value : null;
  } catch { return null; }
}
