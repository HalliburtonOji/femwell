// A workout may use a supported video embed or a direct uploaded file.
// Never turn an arbitrary external URL into an iframe.
export function safeMediaUrl(value) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port || !url.hostname.includes(".") ||
        /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
        /(?:^|\.)(?:localhost|local|internal)\.?$/i.test(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}

const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const privacyHosts = new Set(["youtube-nocookie.com", "www.youtube-nocookie.com"]);

export function youtubeId(value) {
  const href = safeMediaUrl(value);
  if (!href) return null;
  const url = new URL(href);
  let id;
  if (url.hostname === "youtu.be") {
    id = url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1];
  } else if (youtubeHosts.has(url.hostname)) {
    id = url.pathname === "/watch" && url.searchParams.getAll("v").length === 1
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})\/?$/)?.[1];
  } else if (privacyHosts.has(url.hostname)) {
    id = url.pathname.match(/^\/embed\/([\w-]{11})\/?$/)?.[1];
  }
  return /^[\w-]{11}$/.test(id || "") ? id : null;
}

function embed(value, thumbnail) {
  const youtube = youtubeId(value);
  if (youtube) return {
    kind: "embed", src: `https://www.youtube-nocookie.com/embed/${youtube}`,
    thumbnail: thumbnail || `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`, youtubeId: youtube,
  };
  const url = new URL(value);
  const vimeo = ["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(url.hostname)
    && url.pathname.match(/^\/(?:video\/)?(\d+)\/?$/)?.[1];
  return vimeo ? {
    kind: "embed", src: `https://player.vimeo.com/video/${vimeo}`, thumbnail, youtubeId: null,
  } : null;
}

export function workoutMedia(item) {
  const thumbnail = safeMediaUrl(item?.thumbnail_url);
  for (const field of ["embed_url", "source_url", "video_file_url"]) {
    const value = safeMediaUrl(item?.[field]);
    if (!value) continue;
    const external = embed(value, thumbnail);
    if (external) return external;
    // Older rows sometimes store a direct file in the embed field. Only
    // recognise a file there when its path names a video format.
    if (field === "embed_url" && !/\.(?:mp4|m4v|webm|mov|ogv)$/i.test(new URL(value).pathname)) continue;
    return { kind: "file", src: value, thumbnail, youtubeId: null };
  }
  return null;
}

export function uploadedFileUrl(response) {
  const payload = response?.data ?? response;
  if (!payload || [response, payload].some(result => result.error || result.success === false || result.ok === false)) return null;
  if (response.file_url && response.data?.file_url && response.file_url !== response.data.file_url) return null;
  return safeMediaUrl(payload.file_url ?? response.file_url);
}
