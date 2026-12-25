import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { base44 } from "@/api/base44Client";
import { Upload, Save, ExternalLink, CheckCircle, AlertCircle, Loader2 } from "lucide-react";
import { createPageUrl } from "@/utils";

const ROLES = [
  { role: "MAIN",  label: "Main (Intro)", order: 1 },
  { role: "LOOP1", label: "Loop 1",       order: 2 },
  { role: "LOOP2", label: "Loop 2",       order: 3 },
  { role: "LOOP3", label: "Loop 3",       order: 4 },
];

const PLAYER_STYLES = ["BREATH_RING", "BREATH_WAVES", "BREATH_GLOW"];

const card = { backgroundColor: "var(--surface)", borderRadius: 16, padding: 20, boxShadow: "var(--shadow-sm)", border: "1px solid var(--border)", marginBottom: 16 };
const inputStyle = { width: "100%", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px", fontSize: 13, color: "var(--plum)", backgroundColor: "var(--ivory)", outline: "none", boxSizing: "border-box" };
const labelStyle = { display: "block", fontSize: 11, fontWeight: 600, color: "var(--mauve)", marginBottom: 4 };

function StatusBadge({ url, active }) {
  if (active === false) return <span>Inactive</span>;
  if (!url) return <span style={{ fontSize: 11, color: "var(--mauve)" }}>Not uploaded</span>;
  return <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--sage)" }}><CheckCircle style={{ width: 12, height: 12 }} /> Uploaded</span>;
}

const valid = row => row && !row.error && row.ok !== false && row.success !== false;
const identified = row => valid(row) && typeof row.id === "string" && row.id.trim();
const sameItem = (row, item) => identified(row) && row.id === item.id &&
  row.content_key === item.content_key && row.content_type === item.content_type;
const hasFields = (row, fields) => Object.entries(fields).every(([key, value]) => row[key] === value);
const settingsOf = item => ({
  target_seconds: item.target_seconds ?? 300,
  player_style: item.player_style || "BREATH_RING",
  accent_color: item.accent_color || "#EAD7FF",
  breath_pattern_label: item.breath_pattern_label ?? "",
  breath_safety_note: item.breath_safety_note ?? "",
});

function audioUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && value.trim() === value;
  } catch {
    return false;
  }
}

async function readItems(type, verify) {
  const items = [];
  for (let skip = 0; ; skip += 100) {
    if (skip) await verify();
    const page = await withTimeout(base44.entities.ContentItems.filter({ content_type: type }, "-created_date", 100, skip));
    if (!Array.isArray(page) || page.length > 100 || page.some(row => !identified(row) ||
      row.content_type !== type || typeof row.title !== "string" || items.some(item => item.id === row.id))) {
      throw new Error("Couldn’t verify the session list.");
    }
    items.push(...page);
    if (page.length < 100) return items;
  }
}

async function readItem(item) {
  const list = await withTimeout(base44.entities.ContentItems.filter({ content_key: item.content_key }, "-created_date", 2));
  if (!Array.isArray(list) || list.length !== 1 || !sameItem(list[0], item)) throw new Error("Session changed");
  return list[0];
}

async function readSegments(key) {
  const rows = await withTimeout(base44.entities.AudioSegments.filter({ content_key: key }, "-created_date", 5));
  if (!Array.isArray(rows)) throw new Error("Couldn’t verify audio segments.");
  const map = {};
  for (const row of rows) {
    if (!identified(row) || row.content_key !== key || !ROLES.some(r => r.role === row.segment_role) ||
        map[row.segment_role] || Object.values(map).some(other => other.id === row.id)) {
      throw new Error("Check the session’s segment records before saving.");
    }
    map[row.segment_role] = row;
  }
  return map;
}

export default function BreathworkAudioManager() {
  const { user } = useAuth();
  if (!user?.id || user.role !== "admin") return <p role="alert">Admin access required.</p>;
  return <Manager key={user.id} ownerId={user.id} />;
}

function Manager({ ownerId }) {
  const [breathItems, setBreathItems] = useState(null);
  const [selectedKey, setSelectedKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState(null);
  const generation = useRef(0);
  const selectedItem = breathItems?.find(item => item.content_key === selectedKey);

  const verify = useCallback(async () => {
    const current = generation.current;
    const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account").catch(() => null);
    if (current !== generation.current) throw new Error("Request expired");
    if (!identified(user) || user.role !== "admin" || user.id !== ownerId) {
      generation.current++;
      setBreathItems(null);
      setSelectedKey("");
      setBusy(false);
      setNotice(null);
      setError("We couldn’t verify admin access.");
      throw new Error("Admin access required");
    }
  }, [ownerId]);

  useLayoutEffect(() => {
    const hide = () => {
      generation.current++;
      setBreathItems(null);
      setSelectedKey("");
      setBusy(false);
      setNotice(null);
    };
    const resume = event => {
      if (event.persisted) setAttempt(n => n + 1);
    };
    // Keep an open file selection when returning from a native chooser.
    const verifyReturn = () => {
      if (document.visibilityState === "visible") verify().catch(() => {});
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", verifyReturn);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", verifyReturn);
    };
  }, [verify]);

  useLayoutEffect(() => {
    const current = ++generation.current;
    setError("");
    setBreathItems(null);
    async function load() {
      try {
        await verify();
        const lists = await Promise.all([readItems("BREATHWORK", verify), readItems("MEDITATION", verify)]);
        await verify();
        if (generation.current !== current) return;
        const items = lists.flat().filter(item => typeof item.content_key === "string" && item.content_key.trim());
        const keys = new Set(items.map(item => item.content_key));
        if (keys.size !== items.length || new Set(items.map(item => item.id)).size !== items.length) {
          throw new Error("Duplicate sessions");
        }
        setBreathItems(items.sort((a, b) => a.title.localeCompare(b.title)));
      } catch {
        if (generation.current === current) setError("We couldn’t verify admin access or load sessions.");
      }
    }
    load();
    return () => { generation.current++; };
  }, [attempt, verify]);

  if (error) return <div role="alert" style={card}>{error} <button onClick={() => setAttempt(n => n + 1)}>Try again</button></div>;
  if (!breathItems) return <p role="status">Checking admin access…</p>;

  return (
    <div className="min-h-screen pb-16" style={{ backgroundColor: "var(--ivory)" }}>
      <div className="max-w-2xl mx-auto px-4 pt-10">
        <h1 className="text-2xl font-bold mb-1" style={{ color: "var(--plum)" }}>Audio Manager</h1>
        <p className="text-sm mb-6" style={{ color: "var(--mauve)" }}>Upload and manage audio segments for breathwork and meditation sessions.</p>

        <div style={card}>
          <label htmlFor="audio-session" style={labelStyle}>Select Breathwork / Meditation Session</label>
          <select id="audio-session" disabled={busy} value={selectedKey} onChange={e => {
            setNotice(null);
            setSelectedKey(e.target.value);
          }} style={inputStyle}>
            <option value="">Choose a session</option>
            {breathItems.map((i) => <option key={i.content_key} value={i.content_key}>{i.title}</option>)}
          </select>
        </div>

        {notice && (
          <div role={notice.type === "error" ? "alert" : "status"} className="sticky top-2 z-20 mb-4 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-sm text-white" style={{ backgroundColor: notice.type === "error" ? "#DC4C4C" : "var(--sage)" }}>
            {notice.type === "error" ? <AlertCircle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
            {notice.msg}
          </div>
        )}
        {selectedItem && <Session key={selectedItem.id} item={selectedItem} verify={verify} onSave={fields =>
          setBreathItems(items => items.map(item => item.id === selectedItem.id ? { ...item, ...fields } : item))}
          busy={busy} setBusy={setBusy} setNotice={setNotice} />}
        {breathItems.length === 0 && <p>No breathwork or meditation sessions available.</p>}
      </div>
    </div>
  );
}

function Session({ item, verify, busy, setBusy, setNotice, onSave }) {
  const selectedKey = item.content_key;
  const [segments, setSegments] = useState(null);
  const [itemFields, setItemFields] = useState(() => settingsOf(item));
  const [uploading, setUploading] = useState("");
  const [bulkFiles, setBulkFiles] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState({});
  const [saving, setSaving] = useState(false);
  const baseline = useRef(settingsOf(item));
  const active = useRef(false);
  const lock = useRef(false);
  const focus = useRef(null);

  useLayoutEffect(() => {
    let current = true;
    active.current = true;
    setError("");
    async function load() {
      try {
        await verify();
        if (!current) return;
        const rows = await readSegments(selectedKey);
        await verify();
        if (current) setSegments(rows);
      } catch {
        if (current) setError("We couldn’t verify these audio segments.");
      }
    }
    load();
    return () => { current = false; active.current = false; };
  }, [attempt, selectedKey, verify]);

  useLayoutEffect(() => {
    if (!busy && focus.current) {
      focus.current.focus();
      focus.current = null;
    }
  }, [busy]);

  async function run(button, action) {
    if (lock.current || !segments) return;
    lock.current = true;
    setBusy(true);
    setNotice(null);
    focus.current = button;
    try {
      await verify();
      if (active.current) await action();
    } catch {
      if (active.current) setNotice({ type: "error", msg: "We couldn’t confirm this save. Try again." });
    } finally {
      lock.current = false;
      if (active.current) {
        setSaving(false);
        setUploading("");
        setBusy(false);
      }
    }
  }

  async function saveSegment(entry, file) {
    const { role, order } = entry;
    const original = segments[role];
    let url = pending[role]?.file === file ? pending[role].url : null;
    setUploading(role);
    if (!url) {
      if (pending[role]?.uncertain) throw new Error("Previous upload unconfirmed");
      setPending(old => ({ ...old, [role]: { file } }));
      const upload = await withTimeout(base44.integrations.Core.UploadFile({ file }), 60000, "Upload");
      if (!valid(upload) || !audioUrl(upload.file_url)) throw new Error("Upload unavailable");
      url = upload.file_url;
      if (!active.current) return;
      setPending(old => ({ ...old, [role]: { file, url } }));
    }
    await verify();
    if (!active.current) return;
    const [, rows] = await Promise.all([readItem(item), readSegments(selectedKey)]);
    const row = rows[role];
    const matches = saved => saved?.audio_url === url && (original
      ? saved.id === original.id && saved.is_active === original.is_active
      : saved.is_active === true && saved.sort_order === order);
    if (!matches(row)) {
      if (row?.id !== original?.id || row?.audio_url !== original?.audio_url ||
          row?.is_active !== original?.is_active) throw new Error("Segment changed");
      await verify();
      if (!active.current) return;
      if (!original && pending[role]?.uncertain) throw new Error("Couldn’t verify previous upload");
      const entity = base44.entities.AudioSegments;
      if (!original) setPending(old => ({ ...old, [role]: { file, url, uncertain: true } }));
      const result = await withTimeout(original
        ? entity.update(original.id, { audio_url: url })
        : entity.create({ content_key: selectedKey, segment_role: role, audio_url: url, sort_order: order, is_active: true }));
      if (!identified(result) || result.content_key !== selectedKey || result.segment_role !== role || !matches(result)) {
        throw new Error("Unconfirmed audio");
      }
      await verify();
      if (!active.current) return;
      const confirmed = await readSegments(selectedKey);
      if (!matches(confirmed[role]) || confirmed[role].id !== result.id) throw new Error("Unconfirmed audio");
      rows[role] = confirmed[role];
    }
    await verify();
    if (!active.current) return;
    setSegments(rows);
    setPending(old => {
      const next = { ...old };
      delete next[role];
      return next;
    });
  }

  const upload = (entry, file, button) => {
    if (!file || busy) return;
    if (file.type && !file.type.startsWith("audio/")) {
      setNotice({ type: "error", msg: "Choose an audio file." });
      return;
    }
    run(button, async () => {
      await saveSegment(entry, file);
      if (active.current) {
        focus.current = document.getElementById("upload-" + entry.role);
        setNotice({ msg: entry.label + " uploaded" });
      }
    });
  };

  const selectFiles = event => {
    const files = Array.from(event.target.files);
    event.target.value = "";
    const selected = ROLES.map(entry => ({
      entry, file: files.find(file => file.name.toUpperCase() === entry.role + ".MP3"),
    }));
    if (files.length !== 4 || selected.some(({ file }) => !file || (file.type && !file.type.startsWith("audio/")))) {
      setBulkFiles(null);
      setNotice({ type: "error", msg: "Choose Main.mp3, Loop1.mp3, Loop2.mp3 and Loop3.mp3 together." });
      return;
    }
    setNotice(null);
    setBulkFiles(selected);
  };

  const handleBulkUpload = event => run(event.currentTarget, async () => {
    let completed = 0;
    for (const { entry, file } of bulkFiles) {
      if (!active.current) return;
      try {
        if (completed) await verify();
        if (!active.current) return;
        await saveSegment(entry, file);
        if (!active.current) return;
        completed++;
        setBulkFiles(bulkFiles.slice(completed));
      } catch {
        if (active.current) setNotice({ type: "error", msg: completed + " saved. Couldn’t confirm " + entry.label + ". Retry remaining files." });
        return;
      }
    }
    setBulkFiles(null);
    focus.current = document.getElementById("audio-files");
    setNotice({ msg: "Bulk upload complete" });
  });

  const handleSaveSettings = event => run(event.currentTarget, async () => {
    if (!Number.isInteger(itemFields.target_seconds) || itemFields.target_seconds <= 0 ||
        !PLAYER_STYLES.includes(itemFields.player_style) || !/^#[0-9a-f]{6}$/i.test(itemFields.accent_color)) {
      setNotice({ type: "error", msg: "Check the duration, player style and accent colour." });
      return;
    }
    setSaving(true);
    const current = settingsOf(await readItem(item));
    if (!hasFields(current, itemFields)) {
      if (!hasFields(current, baseline.current)) throw new Error("Settings changed");
      await verify();
      if (!active.current) return;
      const result = await withTimeout(base44.entities.ContentItems.update(item.id, itemFields));
      if (!sameItem(result, item) || !hasFields(result, itemFields)) throw new Error("Settings unconfirmed");
      await verify();
      if (!active.current) return;
      if (!hasFields(await readItem(item), itemFields)) throw new Error("Settings unconfirmed");
    }
    await verify();
    if (!active.current) return;
    baseline.current = itemFields;
    onSave(itemFields);
    setNotice({ msg: "Settings saved" });
  });

  if (error) return <div role="alert" style={card}>{error} <button onClick={() => setAttempt(n => n + 1)}>Try again</button></div>;
  if (!segments) return <p role="status">Checking audio segments…</p>;

  return (
    <>
      <div style={card}>
        <h2 className="font-semibold mb-4" style={{ color: "var(--plum)" }}>Audio Segments</h2>
        <div className="space-y-3">
          {ROLES.map(entry => (
            <div key={entry.role} className="flex flex-wrap items-center gap-3 p-3 rounded-xl" style={{ backgroundColor: "var(--ivory)" }}>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium" style={{ color: "var(--plum)" }}>{entry.label}</p>
                <StatusBadge url={segments[entry.role]?.audio_url} active={segments[entry.role]?.is_active} />
              </div>
              <label className="focus-within:ring-2 focus-within:ring-offset-2 flex items-center gap-1.5 cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium" style={{ backgroundColor: "var(--mauve-subtle)", color: "var(--mauve)" }}>
                {uploading === entry.role ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                {uploading === entry.role ? "Uploading..." : "Upload MP3"}
                <input id={"upload-" + entry.role} type="file" accept="audio/*" className="sr-only" aria-label={"Upload " + entry.label} onChange={event => {
                  const input = event.currentTarget;
                  const file = input.files[0];
                  input.value = "";
                  upload(entry, file, input);
                }} disabled={busy} />
              </label>
              {pending[entry.role] && !bulkFiles && <button className="w-full min-h-11" disabled={busy} onClick={event =>
                upload(entry, pending[entry.role].file, event.currentTarget)}>Retry {entry.label}</button>}
            </div>
          ))}
        </div>
        <div className="mt-4 pt-4" style={{ borderTop: "1px solid var(--border)" }}>
          <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: "var(--mauve)" }}>Replace All (bulk)</p>
          <p className="text-xs mb-2" style={{ color: "var(--mauve)", opacity: 0.7 }}>Select all 4 files at once. Files must be named: Main.mp3, Loop1.mp3, Loop2.mp3, Loop3.mp3</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="focus-within:ring-2 focus-within:ring-offset-2 flex items-center gap-1.5 cursor-pointer px-3 py-2 rounded-lg text-xs" style={{ border: "1px dashed var(--border)", color: "var(--mauve)" }}>
              <Upload className="w-3 h-3" />
              {bulkFiles ? `${bulkFiles.length} file(s) selected` : "Select files"}
              <input type="file" accept="audio/*" multiple className="sr-only" id="audio-files" aria-label="Select all four files" onChange={selectFiles} disabled={busy} />
            </label>
            {bulkFiles && (
              <button onClick={handleBulkUpload} disabled={busy}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium"
                style={{ backgroundColor: "var(--mauve)", color: "white", border: "none", cursor: "pointer", opacity: uploading ? 0.5 : 1 }}>
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                {uploading ? "Uploading..." : bulkFiles.length < 4 ? "Retry remaining" : "Upload All"}
              </button>
            )}
          </div>
        </div>
      </div>
      <div style={card}>
        <h2 className="font-semibold mb-4" style={{ color: "var(--plum)" }}>Session Settings</h2>
        <fieldset disabled={busy} className="space-y-4">
          <div><label htmlFor="target_seconds" style={labelStyle}>Target Duration (seconds)</label><input type="number" min={1} step={1} id="target_seconds" value={itemFields.target_seconds} onChange={(e) => setItemFields((f) => ({ ...f, target_seconds: Number(e.target.value) }))} style={inputStyle} /></div>
          <div><label htmlFor="player_style" style={labelStyle}>Player Style</label><select id="player_style" value={itemFields.player_style} onChange={(e) => setItemFields((f) => ({ ...f, player_style: e.target.value }))} style={inputStyle}>{PLAYER_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <div>
            <label htmlFor="accent_color" style={labelStyle}>Accent Color</label>
            <div className="flex items-center gap-2">
              <input type="color" id="accent_color" value={itemFields.accent_color} onChange={(e) => setItemFields((f) => ({ ...f, accent_color: e.target.value }))} className="w-10 h-10 rounded-lg cursor-pointer" style={{ border: "1px solid var(--border)" }} />
              <input type="text" aria-label="Accent color code" value={itemFields.accent_color} onChange={(e) => setItemFields((f) => ({ ...f, accent_color: e.target.value }))} style={{ ...inputStyle, flex: 1, width: "auto", fontFamily: "monospace" }} />
            </div>
          </div>
          <div><label htmlFor="breath_pattern_label" style={labelStyle}>Breath Pattern Label</label><input type="text" placeholder="e.g. 4-7-8 Breathing" id="breath_pattern_label" value={itemFields.breath_pattern_label} onChange={(e) => setItemFields((f) => ({ ...f, breath_pattern_label: e.target.value }))} style={inputStyle} /></div>
          <div><label htmlFor="breath_safety_note" style={labelStyle}>Safety Note</label><textarea rows={3} placeholder="Optional safety or contraindication note..." id="breath_safety_note" value={itemFields.breath_safety_note} onChange={(e) => setItemFields((f) => ({ ...f, breath_safety_note: e.target.value }))} style={{ ...inputStyle, resize: "none" }} /></div>
        </fieldset>
        <div className="flex gap-3 mt-5">
          <button onClick={handleSaveSettings} disabled={busy} className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium" style={{ backgroundColor: "var(--plum)", color: "white", border: "none", cursor: "pointer", opacity: saving ? 0.5 : 1 }}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? "Saving..." : "Save Settings"}
          </button>
          <a href={createPageUrl("ContentPlayer") + `?key=${encodeURIComponent(selectedKey)}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium" style={{ backgroundColor: "var(--ivory-dark)", color: "var(--plum)", textDecoration: "none" }}>
            <ExternalLink className="w-4 h-4" /> Preview
          </a>
        </div>
      </div>
    </>
  );
}
