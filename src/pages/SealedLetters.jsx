import { useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { addDays, format, isValid, parseISO } from "date-fns";
import { ArrowLeft, Lock, MailOpen, Plus, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { settingsAccount } from "@/components/profile/profileData";
import { quickChipDates, readyToUnseal, formatLetterDate, formatCountdown } from "@/utils/sealedLetters";
import { cryptoAvailable, decryptText, encryptText, hasDeviceKey, isEncryptedEnvelope } from "@/utils/journalCrypto";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import JournalDialog from "@/components/journal/JournalDialog";
import SealedLettersEmptyState from "@/components/sealedLetters/SealedLettersEmptyState";

const today = () => format(new Date(), "yyyy-MM-dd");

function validDay(day) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && isValid(parseISO(day));
}

function canRead(letter, ownerId) {
  return !!letter?.id && letter.user_id === ownerId && validDay(letter.seal_date) &&
    letter.seal_date <= today() && typeof letter.unsealed_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(letter.unsealed_at) && parseISO(letter.unsealed_at) <= new Date();
}

function summary(letter) {
  // The list never receives the body, including plaintext from old letters.
  const { id, user_id, seal_date, unsealed_at, unseal_seen_at, title, created_at, created_date } = letter;
  return { id, user_id, seal_date, unsealed_at, unseal_seen_at, title: typeof title === "string" ? title.trim() : "", created_at, created_date };
}

async function readLetters(ownerId, query = {}) {
  await settingsAccount(ownerId);
  const exact = Object.keys(query).length > 0;
  const size = exact ? 2 : 100;
  const rows = new Map();
  for (let skip = 0; ; skip += size) {
    const page = await withTimeout(base44.entities.SealedLetters.filter(
      { user_id: ownerId, ...query }, "-created_date", size, skip,
    ), 6000, "Letters");
    if (!Array.isArray(page) || (exact && page.length > 1)) throw new Error("Letters unavailable");
    for (const row of page) {
      if (!row?.id || rows.has(row.id) || row.user_id !== ownerId || row.error || row.success === false ||
          !Object.entries(query).every(([key, value]) => row[key] === value)) throw new Error("Letters unavailable");
      rows.set(row.id, row);
    }
    if (page.length < size) break;
    if (skip >= 900) throw new Error("Incomplete letters");
  }
  await settingsAccount(ownerId);
  return [...rows.values()];
}

async function confirmChange(ownerId, letter, field, active) {
  const [before] = await readLetters(ownerId, { id: letter.id });
  if (!active() || !before || before.seal_date !== letter.seal_date) throw new Error("Letter changed");
  if (field === "unsealed_at") {
    if (canRead(before, ownerId)) return before;
    if (!validDay(before.seal_date) || !readyToUnseal(before)) throw new Error("Letter still held");
  } else if (!canRead(before, ownerId) || before.unsealed_at !== letter.unsealed_at) throw new Error("Letter still held");
  if (before[field]) return before;
  const stamp = new Date().toISOString();
  const result = await withTimeout(base44.entities.SealedLetters.update(letter.id, { [field]: stamp }));
  if (!active() || result?.id !== letter.id || result.user_id !== ownerId || result[field] !== stamp ||
      result.error || result.success === false) throw new Error("Change unconfirmed");
  const [verified] = await readLetters(ownerId, { id: letter.id });
  if (!active() || !canRead(verified, ownerId) || verified.seal_date !== letter.seal_date ||
      verified[field] !== stamp) throw new Error("Change unconfirmed");
  return verified;
}

function Compose({ ownerId, onClose, onSealed }) {
  const [body, setBody] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [custom, setCustom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(null);
  const lock = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const available = cryptoAvailable();
  const canSave = available && body.trim().length >= 10 && validDay(date) && date > today() && !saving;
  const seal = async () => {
    if (!canSave || lock.current) return;
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      await settingsAccount(ownerId);
      if (!active.current) return;
      if (!pending.current) {
        const envelope = await withTimeout(encryptText(body.trim(), {
          type: "future", label: "Opens on a date you chose",
        }), 6000, "Seal letter");
        if (!isEncryptedEnvelope(envelope)) throw new Error("Unable to seal");
        await settingsAccount(ownerId);
        if (!active.current) return;
        if (date <= today()) throw new Error("Choose a future date");
        const payload = {
          user_id: ownerId, title: title.trim(), body: envelope, seal_date: date, created_at: new Date().toISOString(),
        };
        const request = base44.entities.SealedLetters.create(payload).catch(() => null);
        pending.current = { payload, request };
      }
      const { payload, request } = pending.current;
      const receipt = await withTimeout(request, 6000, "Seal letter");
      if (!active.current) return;
      if (receipt?.user_id != null && receipt.user_id !== ownerId) throw new Error("Letter unconfirmed");
      const [saved] = await readLetters(ownerId, receipt?.id ? { id: receipt.id } : { created_at: payload.created_at });
      if (!active.current) return;
      if (!saved && (!receipt || receipt.error || receipt.success === false)) pending.current = null;
      if (receipt?.error || receipt?.success === false) throw new Error("Letter unconfirmed");
      if (!saved || saved.unsealed_at || !matchesPayload(saved, payload)) throw new Error("Letter unconfirmed");
      onSealed(summary(saved));
    } catch {
      if (active.current) setError("We couldn’t confirm your letter. Your words are still here. Try again.");
    } finally {
      lock.current = false;
      if (active.current) setSaving(false);
    }
  };

  return (
    <JournalDialog title="Write a sealed letter" onClose={onClose} busy={saving} focusSelector="textarea">
      <div className="flex justify-between items-center gap-3">
        <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="button" onClick={seal} disabled={!canSave} className="rounded-full px-5"
          style={{ background: C.ink, color: C.surface, opacity: canSave ? 1 : 0.6 }}>
          {saving ? "Sealing…" : "Seal it"}
        </button>
      </div>
      <h2 className="mt-3 text-xl">A letter to a future you</h2>
      <p className="my-3">Write what you want her to know. Pick when she gets to read it.</p>
      {!available && <p role="alert">This browser can’t encrypt your letter. Try a different browser.</p>}
      <fieldset disabled={!available || saving || !!pending.current} className="space-y-3 min-w-0">
        <textarea className="w-full p-3 min-h-40" value={body} aria-label="Your letter"
          onChange={event => setBody(event.target.value)} placeholder="Dear future me…" />
        <input className="w-full p-3" aria-label="Letter title" value={title}
          placeholder="(optional) Give it a name" onChange={event => setTitle(event.target.value)} />
        <legend className="sr-only">Your letter and opening date</legend>
        <p>Open on</p>
        <div className="flex flex-wrap gap-2">
          {quickChipDates().map(chip => (
            <button type="button" key={chip.label} className="rounded-xl border px-3"
              aria-pressed={date === chip.dateISO && !custom}
              onClick={() => { setDate(chip.dateISO); setCustom(false); }}>{chip.label}</button>
          ))}
          <button type="button" className="rounded-xl border px-3" aria-pressed={custom} onClick={() => setCustom(!custom)}>Custom</button>
        </div>
        {custom && <input aria-label="Opening date" type="date" value={date} min={format(addDays(new Date(), 1), "yyyy-MM-dd")}
          onChange={event => setDate(event.target.value)} className="p-3" />}
        {date && <p>{validDay(date) && date > today() ? "Opens " + formatLetterDate(date) : "Choose a future date."}</p>}
      </fieldset>
      {error && <p role="alert" className="mt-3">{error}</p>}
      <p className="mt-4 text-sm">Your letter is encrypted on this device. Keep this browser to open it later.</p>
    </JournalDialog>
  );
}

function matchesPayload(row, payload) {
  return ["user_id", "body", "seal_date", "title"].every(key => row[key] === payload[key]);
}

export default function SealedLetters() {
  const { user } = useAuth();
  if (!user?.id) return <p role="status">Sign in to open your letters.</p>;
  return <Vault ownerId={user.id} key={user.id} />;
}

function Vault({ ownerId }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [letters, setLetters] = useState([]);
  const [reader, setReader] = useState(null);
  const [opening, setOpening] = useState(false);
  const [compose, setCompose] = useState(false);
  const [error, setError] = useState("");
  const [seenError, setSeenError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [saved, setSaved] = useState(false);
  const [failedLetter, setFailedLetter] = useState(null);
  const direct = useRef(location.key === "default");
  const generation = useRef(0);
  const returnFocus = useRef(null);
  const close = useRef(null);
  const heading = useRef(null);
  const busyReading = useRef(false);

  async function openLetter(letter, active) {
    if (!canRead(letter, ownerId) || busyReading.current || !active()) return;
    busyReading.current = true;
    setOpening(true);
    setError("");
    setFailedLetter(null);
    setSeenError(false);
    setReader(null);
    try {
      const [current] = await readLetters(ownerId, { id: letter.id });
      if (!active() || !canRead(current, ownerId) || current.seal_date !== letter.seal_date ||
          current.unsealed_at !== letter.unsealed_at || typeof current.body !== "string") throw new Error("Letter unavailable");
      const encrypted = isEncryptedEnvelope(current.body);
      if (encrypted && !hasDeviceKey()) throw new Error("Missing key");
      const text = encrypted
        ? await withTimeout(decryptText(current.body), 6000, "Open letter")
        : current.body;
      await settingsAccount(ownerId);
      if (!active()) return;
      if (typeof text !== "string" || !text.trim()) throw new Error("Letter unavailable");
      setReader({ ...summary(current), text });
      if (!current.unseal_seen_at) await markSeen(current, active);
    } catch {
      if (active()) {
        setFailedLetter(letter);
        setError("We couldn’t open this letter here. Try again on the device you used to seal it.");
      }
    } finally {
      if (active()) {
        setOpening(false);
        busyReading.current = false;
      }
    }
  }

  async function markSeen(letter, active) {
    setSeenError(false);
    try {
      const confirmed = await confirmChange(ownerId, letter, "unseal_seen_at", active);
      if (active()) setLetters(previous => previous.map(row => row.id === letter.id ? summary(confirmed) : row));
    } catch {
      if (!active()) return;
      try {
        await settingsAccount(ownerId);
        if (active()) setSeenError(true);
      } catch {
        if (active()) {
          setReader(null);
          setLetters([]);
          setError("We couldn’t verify your account.");
        }
      }
    }
  }

  useLayoutEffect(() => {
    const token = ++generation.current;
    const active = () => token === generation.current;
    const query = new URLSearchParams(location.search);
    const targets = query.getAll("open");
    setLoading(true);
    setError("");
    setReader(null);
    setLetters([]);
    setFailedLetter(null);
    setCompose(false);
    setOpening(false);
    busyReading.current = false;
    async function load() {
      try {
        const rows = targets.length
          ? (targets.length === 1 && targets[0] ? await readLetters(ownerId, { id: targets[0] }) : [])
          : await readLetters(ownerId);
        if (!active()) return;
        const resolved = [];
        let failed = false;
        for (const row of rows) {
          if (!active()) return;
          if (!validDay(row.seal_date)) { failed = true; continue; }
          let current = row;
          if (readyToUnseal(row)) {
            try { current = await confirmChange(ownerId, row, "unsealed_at", active); }
            catch { failed = true; }
          }
          if (current.unsealed_at && !canRead(current, ownerId)) failed = true;
          resolved.push(summary(current));
        }
        await settingsAccount(ownerId);
        if (!active()) return;
        setLetters(resolved);
        if (failed) setError("Some letters couldn’t open.");
        if (targets.length) {
          const selected = targets.length === 1 && resolved.find(row => row.id === targets[0]);
          if (canRead(selected, ownerId)) await openLetter(selected, active);
          else setError("This letter isn’t ready or available.");
        } else if (query.get("compose") === "1") setCompose(true);
      } catch {
        if (active()) {
          setLetters([]);
          setError("We couldn’t check your letters.");
        }
      } finally {
        if (active()) setLoading(false);
      }
    }
    load();
    return () => { generation.current += 1; };
  }, [ownerId, location.search, retry]);

  useLayoutEffect(() => {
    if (reader) close.current?.focus({ preventScroll: true });
  }, [reader]);

  const dismiss = () => {
    setCompose(false);
    setReader(null);
    setError("");
    setFailedLetter(null);
    setSeenError(false);
    const params = new URLSearchParams(location.search);
    if (params.has("open") || params.has("compose")) {
      params.delete("open");
      params.delete("compose");
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true, state: location.state });
    }
    const target = returnFocus.current;
    requestAnimationFrame(() => (target?.isConnected ? target : heading.current)?.focus({ preventScroll: true }));
  };
  const read = (event, letter) => {
    returnFocus.current = event.currentTarget;
    const token = generation.current;
    openLetter(letter, () => token === generation.current);
  };
  const write = event => {
    returnFocus.current = event.currentTarget;
    setSaved(false);
    setCompose(true);
  };
  const ready = letters.filter(row => canRead(row, ownerId));
  const held = letters.filter(row => !canRead(row, ownerId));
  const back = () => {
    if (direct.current) navigate("/Profile", { replace: true });
    else navigate(-1);
  };

  return (
    <main className="fw-clean fw-letters min-h-screen pb-28" style={CLEAN_BG}>
      <style>{CLEAN_CSS}{".fw-letters button{min-height:44px;min-width:44px}.fw-letters button:focus-visible{outline:2px solid #51444e;outline-offset:3px}.fw-letters{overflow-wrap:anywhere}"}</style>
      <div className="max-w-xl mx-auto px-4 pt-10 pb-6 space-y-4">
        <button onClick={back} className="flex gap-2 items-center"><ArrowLeft size={18} /> Back</button>
        <h1 className="fw-display" ref={heading} tabIndex={-1}>Letters to yourself</h1>
        <p>Held in private until the date you picked.</p>
        {loading && <p role="status">Gathering your letters…</p>}
        {error && <div role="alert">{error} <button disabled={opening} onClick={() => {
          const token = generation.current;
          if (failedLetter) openLetter(failedLetter, () => token === generation.current);
          else setRetry(n => n + 1);
        }}>Try again</button></div>}
        {new URLSearchParams(location.search).has("open") && !reader && !loading && <button onClick={dismiss}>All letters</button>}
        {saved && <p role="status">Letter sealed. We’ll keep it for you.</p>}
        {reader && <article className="rounded-2xl bg-white p-5 space-y-4">
          <button ref={close} className="flex gap-2 items-center" onClick={dismiss} aria-label="Close letter"><X size={19} /> Close</button>
          <p>From you{reader.created_at || reader.created_date ? " · " + formatLetterDate(reader.created_at || reader.created_date) : ""}</p>
          <p className="whitespace-pre-wrap text-lg leading-relaxed">{reader.text}</p>
          <p>Opened {formatLetterDate(reader.unsealed_at)}</p>
          {seenError && <div role="alert">We couldn’t mark your letter as read.
            <button onClick={() => {
              const token = generation.current;
              markSeen(reader, () => token === generation.current);
            }}>Try again</button>
          </div>}
        </article>}
        {!loading && !error && !letters.length && <SealedLettersEmptyState onCompose={write} />}
        {ready.length > 0 && <section className="space-y-2">
          <h2>Ready to read</h2>
          {ready.map(row => <button key={row.id} disabled={loading || opening} onClick={event => read(event, row)}
            className="flex items-center gap-3 p-4 rounded-xl bg-white text-left w-full">
            <MailOpen size={17} className="shrink-0" />
            <span className="flex-1">{row.title || "A letter from you"} · {formatLetterDate(row.seal_date)}</span>
            {!row.unseal_seen_at && <span className="text-sm">Unread</span>}
          </button>)}
        </section>}
        {held.length > 0 && <section className="space-y-2">
          <h2>Still held</h2>
          {held.map(row => <div key={row.id} className="flex items-center gap-3 p-4 rounded-xl bg-white">
            <Lock size={17} className="shrink-0" />
            <span className="flex-1">{row.title || "A sealed letter"}</span>
            <span>{formatLetterDate(row.seal_date)} · {formatCountdown(row.seal_date)}</span>
          </div>)}
        </section>}
        {!loading && letters.length > 0 && <button disabled={opening} onClick={write} className="flex gap-2 items-center rounded-full px-5"
          style={{ backgroundColor: C.ink, color: C.surface }}>
          <Plus size={16} /> Write a new letter
        </button>}
      </div>
      {compose && <Compose ownerId={ownerId} onClose={dismiss}
        onSealed={letter => {
          setLetters(previous => [letter, ...previous.filter(row => row.id !== letter.id)]);
          dismiss();
          setSaved(true);
        }} />}
    </main>
  );
}
