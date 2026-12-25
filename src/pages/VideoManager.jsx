import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ExternalLink, Save } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { Card } from "@/components/brand/cleanKit";
import { safeMediaUrl, uploadedFileUrl, workoutMedia, youtubeId } from "@/lib/workoutMedia";

class AccessError extends Error {}
class ChangedWorkout extends Error {}

const pending = new Map();
const formStyle = {
  width: "100%", border: `1px solid ${C.hair}`, borderRadius: 12,
  padding: "10px 12px", fontSize: 16, color: C.ink, backgroundColor: C.sunk,
};
const actionStyle = {
  display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 16px",
  borderRadius: 12, color: C.ink, border: `1px solid ${C.hair}`, background: C.surface,
};
const valid = value => typeof value === "string" && !!value.trim();
const refused = row => !row || row.error || row.success === false || row.ok === false;

async function verifyAdmin(ownerId) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4500, "Admin account").catch(() => null);
  if (refused(user) || !valid(ownerId) || user.id !== ownerId || user.role !== "admin") {
    throw new AccessError();
  }
}

function validWorkout(row) {
  return !refused(row) && row.content_type === "WORKOUT" && valid(row.id) && valid(row.title) &&
    (row.content_key == null || typeof row.content_key === "string") &&
    ["embed_url", "source_url", "thumbnail_url"].every(field => row[field] == null || typeof row[field] === "string") &&
    (row.tags == null || typeof row.tags === "string" || (Array.isArray(row.tags) && row.tags.every(tag => typeof tag === "string")));
}

async function listWorkouts(ownerId, active) {
  const items = new Map();
  await verifyAdmin(ownerId);
  while (active()) {
    const page = await withTimeout(base44.entities.ContentItems.filter(
      { content_type: "WORKOUT" }, "title", 100, items.size,
    ), 6000, "Workout catalogue");
    if (!active()) return [];
    if (!Array.isArray(page) || page.length > 100) throw new Error("Unavailable");
    for (const row of page) {
      if (!validWorkout(row) || items.has(row.id)) throw new Error("Unverified workout");
      items.set(row.id, { ...row, tags: Array.isArray(row.tags) ? [...row.tags] : row.tags });
    }
    await verifyAdmin(ownerId);
    if (page.length < 100) return [...items.values()].sort((a, b) => a.title.localeCompare(b.title));
  }
  return [];
}

async function readWorkout(ownerId, item, active) {
  await verifyAdmin(ownerId);
  if (!active()) throw new ChangedWorkout();
  const rows = await withTimeout(base44.entities.ContentItems.filter({ id: item.id }, "-created_date", 2), 6000, "Workout");
  if (!active()) throw new ChangedWorkout();
  await verifyAdmin(ownerId);
  const row = rows?.[0];
  if (!Array.isArray(rows) || rows.length !== 1 || !validWorkout(row) || row.id !== item.id ||
      row.content_key !== item.content_key || row.title !== item.title) throw new ChangedWorkout();
  return row;
}

function draftFor(item) {
  return {
    embed_url: item.embed_url || "", source_url: item.source_url || "",
    thumbnail_url: item.thumbnail_url || "",
    tags: Array.isArray(item.tags) ? item.tags.join(", ") : item.tags || "",
  };
}

function matches(row, patch) {
  return Object.entries(patch).every(([field, value]) =>
    Array.isArray(value) ? JSON.stringify(row[field]) === JSON.stringify(value) : (row[field] ?? "") === value);
}

async function confirmTarget(ownerId, item, active, patch) {
  const latest = await readWorkout(ownerId, item, active);
  if (patch && matches(latest, patch)) return latest;
  if (latest.updated_at !== item.updated_at || latest.updated_date !== item.updated_date ||
      latest.play_mode !== item.play_mode || JSON.stringify(draftFor(latest)) !== JSON.stringify(draftFor(item))) {
    throw new ChangedWorkout();
  }
  return null;
}

async function saveWorkout(ownerId, item, patch, active) {
  const existing = await confirmTarget(ownerId, item, active, patch);
  if (existing) return existing;
  if (!active()) throw new ChangedWorkout();
  const receipt = await base44.entities.ContentItems.update(item.id, patch);
  if (refused(receipt) || receipt.id !== item.id ||
      (receipt.content_key != null && receipt.content_key !== item.content_key) ||
      Object.keys(patch).some(field => field in receipt && !matches(receipt, { [field]: patch[field] }))) {
    throw new Error("Save not confirmed");
  }
  const saved = await readWorkout(ownerId, item, active);
  if (!matches(saved, patch)) throw new Error("Save not confirmed");
  return saved;
}

async function uploadFile(ownerId, item, file, active) {
  await confirmTarget(ownerId, item, active);
  if (!active()) throw new ChangedWorkout();
  const response = await base44.integrations.Core.UploadFile({ file });
  const url = uploadedFileUrl(response);
  if (!url) throw new Error("Upload not confirmed");
  await confirmTarget(ownerId, item, active);
  return url;
}

// A timeout does not cancel an upload or update. Keep in-flight operations
// scoped to the exact account and row until the underlying request settles.
async function runOnce(ownerId, item, task) {
  const key = JSON.stringify([ownerId, item.id]);
  if (pending.has(key)) throw new Error("A change is still pending");
  const request = Promise.resolve().then(task).finally(() => pending.delete(key));
  pending.set(key, request);
  return withTimeout(request, 25000, "Workout change");
}

export default function VideoManager() {
  const { user, isAuthenticated } = useAuth();
  const admin = isAuthenticated && valid(user?.id) && user.role === "admin";
  return (
    <div className="fw-clean fw-video-admin fw-sheet-safe min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + `
        .fw-video-admin :is(button,a,input,select){min-height:44px;min-width:44px}
        .fw-video-admin :focus-visible{outline:3px solid ${C.crimson};outline-offset:3px}
        .fw-video-admin :disabled{opacity:.6}
        .fw-video-admin{overflow-wrap:anywhere}
        .fw-video-admin label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}
      `}</style>
      <div className="max-w-2xl mx-auto px-4 pt-10 pb-28 space-y-4">
        <h1 className="fw-display" style={{ fontSize: 40, lineHeight: 1.1 }}>Video Manager</h1>
        {admin ? <Catalogue key={user.id} ownerId={user.id} /> : <p role="status">Admin access required.</p>}
      </div>
    </div>
  );
}

function Catalogue({ ownerId }) {
  const [workouts, setWorkouts] = useState(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useLayoutEffect(() => {
    const hide = () => {
      generation.current++;
      setWorkouts(null);
      setSelected("");
      setBusy(false);
    };
    const resume = event => {
      if (event.persisted) setAttempt(n => n + 1);
    };
    // Returning from a file chooser can trigger visibilitychange. Recheck the
    // account without throwing away a draft or restarting the upload.
    const verifyReturn = () => {
      if (document.visibilityState !== "visible") return;
      const request = generation.current;
      verifyAdmin(ownerId).catch(() => {
        if (generation.current === request) revoke();
      });
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", verifyReturn);
    return () => {
      generation.current++;
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", verifyReturn);
    };
  }, [ownerId]);

  useEffect(() => {
    const request = ++generation.current;
    const active = () => generation.current === request;
    setError("");
    setWorkouts(null);
    setSelected("");
    listWorkouts(ownerId, active).then(rows => {
      if (active()) setWorkouts(rows);
    }).catch(() => {
      if (active()) setError("We couldn’t verify admin access or load the workouts.");
    });
    return () => { generation.current++; };
  }, [ownerId, attempt]);

  function revoke() {
    generation.current++;
    setWorkouts(null);
    setSelected("");
    setBusy(false);
    setError("We couldn’t verify admin access. Check your account and try again.");
  }

  if (error) return <div role="alert">{error} <button onClick={() => setAttempt(n => n + 1)}>Try again</button></div>;
  if (!workouts) return <p role="status">Checking admin access and loading workouts…</p>;
  if (!workouts.length) return <p role="status">No workout sessions are available.</p>;
  const item = workouts.find(row => row.id === selected);
  const hasUniqueKey = valid(item?.content_key) && workouts.filter(row => row.content_key === item.content_key).length === 1;

  return <>
    <Card>
      <label htmlFor="workout-session">Select workout session</label>
      <select id="workout-session" value={selected} disabled={busy} style={formStyle} onChange={event => setSelected(event.target.value)}>
        <option value="">Choose a session</option>
        {workouts.map(row => <option key={row.id} value={row.id}>
          {row.title}{row.tags?.length ? ` (${draftFor(row).tags})` : ""}
        </option>)}
      </select>
    </Card>
    {item && <WorkoutEditor key={item.id} ownerId={ownerId} item={item} hasUniqueKey={hasUniqueKey}
      setBusy={setBusy} revoke={revoke} reload={() => setAttempt(n => n + 1)}
      onSave={saved => setWorkouts(rows => rows.map(row => row.id === saved.id ? saved : row))} />}
  </>;
}

function WorkoutEditor({ ownerId, item, hasUniqueKey, setBusy, revoke, reload, onSave }) {
  const [fields, setFields] = useState(() => draftFor(item));
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [working, setWorking] = useState("");
  const [preview, setPreview] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const mounted = useRef(false);
  const busy = useRef(false);
  const feedback = useRef(null);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (status || error) feedback.current?.focus({ preventScroll: true });
  }, [status, error]);

  const media = workoutMedia(fields);
  const thumbnail = safeMediaUrl(fields.thumbnail_url);
  const invalidVideo = (!!fields.embed_url && !workoutMedia({ embed_url: fields.embed_url })) ||
    (!!fields.source_url && !safeMediaUrl(fields.source_url));
  const invalidThumbnail = !!fields.thumbnail_url && !thumbnail;
  const unsaved = JSON.stringify(fields) !== JSON.stringify(draftFor(item));
  const href = "/ContentPlayer?" + new URLSearchParams(hasUniqueKey ? { key: item.content_key } : { id: item.id });

  function edit(changes) {
    setFields(prev => ({ ...prev, ...changes }));
    setStatus("");
    setError("");
    setPreview(false);
    setPreviewFailed(false);
  }

  async function perform(label, task, success) {
    if (busy.current || stale) return;
    busy.current = true;
    setBusy(true);
    setWorking(label);
    setStatus("");
    setError("");
    try {
      const result = await runOnce(ownerId, item, () => task(() => mounted.current));
      if (mounted.current) success(result);
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof AccessError) revoke();
      else if (failure instanceof ChangedWorkout) {
        setStale(true);
        setError("The selected workout changed. Reload the catalogue before editing it again.");
      } else setError(label === "Saving"
        ? "We couldn’t confirm the save. Your changes are still here. Try again."
        : "We couldn’t confirm the upload. Your previous settings are still here. Choose the file again.");
    } finally {
      busy.current = false;
      if (mounted.current) { setWorking(""); setBusy(false); }
    }
  }

  function changeUrl(value) {
    const id = youtubeId(value);
    const generated = youtubeId(fields.embed_url);
    const oldAuto = generated && fields.thumbnail_url === `https://i.ytimg.com/vi/${generated}/hqdefault.jpg`;
    const auto = id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "";
    edit({ embed_url: value, ...(workoutMedia({ embed_url: value }) ? { source_url: "" } : {}),
      thumbnail_url: !fields.thumbnail_url || oldAuto ? auto : fields.thumbnail_url });
  }

  function upload(event, video) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy.current) return;
    const validType = video ? /^video\/[\w.+-]+$/i.test(file.type) : /^image\/(?:jpeg|png|webp|avif|gif)$/i.test(file.type);
    if (!validType || !file.size) {
      setStatus("");
      setError(video ? "Choose a video file." : "Choose a JPEG, PNG, WebP, AVIF or GIF image.");
      return;
    }
    perform(video ? "Uploading video" : "Uploading thumbnail", active => uploadFile(ownerId, item, file, active), url => {
      edit(video ? { source_url: url, embed_url: "" } : { thumbnail_url: url });
      setStatus(video ? "Video uploaded. Save to apply it to this workout." : "Thumbnail uploaded. Save to apply it to this workout.");
    });
  }

  function save() {
    if (invalidThumbnail || invalidVideo || !media) return;
    const patch = {
      embed_url: fields.embed_url.trim(),
      source_url: fields.source_url,
      thumbnail_url: fields.thumbnail_url.trim(),
      tags: Array.isArray(item.tags) && fields.tags === draftFor(item).tags
        ? item.tags : fields.tags.split(",").map(tag => tag.trim()).filter(Boolean),
      play_mode: "VIDEO",
    };
    perform("Saving", active => saveWorkout(ownerId, item, patch, active), saved => {
      onSave(saved);
      setFields(draftFor(saved));
      setStatus("Saved and verified.");
    });
  }

  return <>
    <fieldset disabled={!!working || stale} className="min-w-0 space-y-4">
      <Card>
        <h2 className="text-xl mb-4">Video source</h2>
        <label htmlFor="workout-url">YouTube URL</label>
        <input id="workout-url" type="url" value={fields.embed_url} onChange={e => changeUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=…" aria-invalid={invalidVideo} style={formStyle} />
        {invalidVideo && <p role="alert">Enter a valid video link or upload a new file.</p>}
        {youtubeId(fields.embed_url) && <p className="mt-2">Valid YouTube link.</p>}
        <label htmlFor="workout-file" className="mt-4">Upload video</label>
        <input id="workout-file" type="file" accept="video/*" style={formStyle} onChange={event => upload(event, true)} />
        {fields.source_url && !fields.embed_url && <p className="mt-2">{media ? "Video source selected." : "The video address is invalid."}</p>}
      </Card>
      <Card>
        <h2 className="text-xl mb-4">Thumbnail</h2>
        {thumbnail && <img src={thumbnail} alt="Workout thumbnail" className="w-full aspect-video object-cover rounded-xl mb-3"
          referrerPolicy="no-referrer" decoding="async" />}
        <label htmlFor="thumbnail-url">Thumbnail URL</label>
        <input id="thumbnail-url" type="url" value={fields.thumbnail_url} style={formStyle} aria-invalid={invalidThumbnail}
          onChange={event => edit({ thumbnail_url: event.target.value })} />
        {invalidThumbnail && <p role="alert">Enter an HTTPS image address.</p>}
        <label htmlFor="thumbnail-file" className="mt-4">Upload thumbnail</label>
        <input id="thumbnail-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
          style={formStyle} onChange={event => upload(event, false)} />
      </Card>
      <Card>
        <label htmlFor="workout-tags">Tags</label>
        <input id="workout-tags" value={fields.tags} onChange={event => edit({ tags: event.target.value })}
          style={formStyle} placeholder="yoga, pilates, strength, stretching" />
        <p className="text-sm mt-2" style={{ color: C.slate }}>Separate tags with commas.</p>
      </Card>
      {media && !invalidVideo && <Card>
        <button type="button" style={actionStyle} onClick={() => { setPreview(!preview); setPreviewFailed(false); }}>
          {preview ? "Close preview" : "Preview video"}
        </button>
        {preview && <div className="w-full aspect-video bg-black rounded-xl overflow-hidden mt-3">
          {media.kind === "file"
            ? <video aria-label="Video preview" src={media.src} controls playsInline preload="metadata"
                onError={() => setPreviewFailed(true)} className="w-full h-full" />
            : <iframe title="Video preview" src={media.src} referrerPolicy="no-referrer"
                allow="fullscreen" allowFullScreen className="w-full h-full" />}
        </div>}
        {previewFailed && <p role="alert">We couldn’t play this video. Check the file and try again.</p>}
      </Card>}
      <div className="flex flex-wrap gap-3">
        <button onClick={save} disabled={!media || invalidVideo || invalidThumbnail || previewFailed}
          style={{ ...actionStyle, background: C.ink, color: C.surface }}>
          <Save size={18} aria-hidden /> Save
        </button>
        <a href={href} target="_blank" rel="noopener noreferrer" style={actionStyle}>
          <ExternalLink size={18} aria-hidden /> Preview in App
        </a>
      </div>
      {unsaved && <p className="text-sm" style={{ color: C.slate }}>Preview in App opens the saved workout.</p>}
    </fieldset>
    {working && <p role="status">{working}…</p>}
    {status && <p role="status" ref={feedback} tabIndex={-1}>{status}</p>}
    {error && <p role="alert" ref={feedback} tabIndex={-1}>{error}</p>}
    {stale && <button style={actionStyle} onClick={reload}>Reload workouts</button>}
  </>;
}
