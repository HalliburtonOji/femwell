import { useEffect, useMemo, useState } from "react";
import { Bookmark, BookmarkCheck, Play } from "lucide-react";

function getYouTubeId(videoUrl) {
  try {
    const url = new URL(videoUrl);
    if (url.hostname === "youtu.be") return url.pathname.slice(1);
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) return url.searchParams.get("v");
  } catch { return null; }
  return null;
}

export default function YouTubeVideoCard({ video, bookmarked, onToggleBookmark, bookmarkPending }) {
  const [playing, setPlaying] = useState(false);
  const [title, setTitle] = useState(video.title || "");
  const [thumbnail, setThumbnail] = useState(video.thumbnail_url || "");
  const videoId = useMemo(() => {
    const id = video.video_id || getYouTubeId(video.url);
    return /^[\w-]{11}$/.test(id) ? id : null;
  }, [video.video_id, video.url]);
  const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1&autoplay=1&origin=${encodeURIComponent(window.location.origin)}`;
  const fallbackThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  useEffect(() => {
    if (!videoId || (video.title && video.thumbnail_url)) return;
    const controller = new AbortController();
    fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(video.url)}&format=json`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        setTitle(data.title || video.title || "YouTube video");
        setThumbnail(data.thumbnail_url || fallbackThumbnail);
      }).catch(() => {
        if (!controller.signal.aborted) setTitle(video.title || "YouTube video");
      });
    return () => controller.abort();
  }, [video.url, video.title, video.thumbnail_url, fallbackThumbnail, videoId]);

  return (
    <div className="overflow-hidden rounded-[20px] border border-[#EAE7E0] bg-white">
      <div className="relative aspect-video bg-[#EDE7DA]">
        {playing ? (
          <iframe
            src={embedUrl}
            title={title || "YouTube video"}
            className="h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button disabled={!videoId} aria-label={`Play ${title || "video"}`} onClick={() => setPlaying(true)} className="relative h-full w-full">
            <img src={thumbnail || fallbackThumbnail} alt={title || "YouTube video"} className="h-full w-full object-cover" loading="lazy" />
            <div className="absolute inset-0 bg-black/20" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F4EFE3]/90 shadow">
                <Play className="ml-1 h-6 w-6 text-[#BC2E27]" fill="currentColor" />
              </div>
            </div>
          </button>
        )}
      </div>
      <div className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="line-clamp-2 text-sm font-semibold text-[#1A130C]">{title || "Loading title..."}</p>
          <button
            onClick={onToggleBookmark}
            disabled={bookmarkPending} aria-busy={bookmarkPending} aria-pressed={bookmarked}
            style={{ width: 44, height: 44, display: "grid", placeItems: "center" }}
            className="flex-shrink-0 text-[#9B8B7A] hover:text-[#BC2E27] transition-colors"
            aria-label={`${bookmarked ? "Remove from Saved" : "Save"} ${title || "video"}`}
          >
            {bookmarked ? <BookmarkCheck className="h-4 w-4 text-[#BC2E27]" /> : <Bookmark className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex items-center justify-between">
          <p className="text-xs text-[#4F473A]">YouTube</p>
          {playing && <button type="button" onClick={() => setPlaying(false)} style={{ minHeight: 44 }}>Close video</button>}
          <a
            href={video.url}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-[#BC2E27] hover:text-[#9A241F]"
          >
            Open on YouTube
          </a>
        </div>
      </div>
    </div>
  );
}
