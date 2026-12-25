import { useLayoutEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { hasAiConsent } from "@/utils/consent";
import { readJessSettings, readJessPrivacy, allowsJessMemory } from "@/services/jessMemoryService";

const micErrors = {
  "not-allowed": "Microphone access is blocked. Check your browser permissions or type instead.",
  "service-not-allowed": "Speech recognition is unavailable. You can type instead.",
  "audio-capture": "We couldn’t find a microphone. You can type instead.",
  "no-speech": "We didn’t hear anything. Try again or type instead.",
  network: "Speech recognition lost its connection. Try again or type instead.",
};

// The native top layer keeps the floating calendar and navigation beneath
// the voice sheet, including when Jess is opened inside another overlay.
export function useVoiceDialog() {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    element.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      if (element.open) element.close?.();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return dialog;
}

export function useJessVoice(owner) {
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(!owner);
  const active = useRef(false);
  const operation = useRef(0);
  const mic = useRef(null);
  const speech = useRef(null);
  const timer = useRef(null);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canSpeak = !!window.speechSynthesis && !!window.SpeechSynthesisUtterance;

  function stop() {
    operation.current += 1;
    clearTimeout(timer.current);
    const rec = mic.current;
    mic.current = null;
    if (rec) {
      rec.onresult = rec.onerror = rec.onend = rec.onstart = null;
      try { rec.abort(); } catch { try { rec.stop(); } catch {} }
    }
    if (speech.current) {
      speech.current.onend = speech.current.onerror = null;
      speech.current = null;
      try { window.speechSynthesis.cancel(); } catch {}
    }
    if (active.current) setStatus("idle");
  }

  useLayoutEffect(() => {
    active.current = true;
    function hide() {
      if (document.hidden) stop();
    }
    function onSettingsChange(event) {
      if (event.detail?.owner !== owner) return;
      stop();
      setError("Jess settings changed. Check your message before continuing.");
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    window.addEventListener("jess-memory-change", onSettingsChange);
    return () => {
      active.current = false;
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("jess-memory-change", onSettingsChange);
    };
  }, [owner]);

  function begin(next) {
    stop();
    const ticket = operation.current;
    setStatus(next);
    setError("");
    const valid = () => active.current && operation.current === ticket;
    let privacy;
    let memoryAllowed = false;
    const guard = async (ownerOnly = false) => {
      if (!valid() || !owner) throw new Error("Voice session closed");
      const account = await withTimeout(base44.auth.me({ fresh: true }), 3500, "Account");
      if (!valid()) throw new Error("Voice session closed");
      if (account?.id !== owner || account.error || account.ok === false || account.success === false) {
        stop();
        setBlocked(true);
        throw new Error("Account changed");
      }
      if (!ownerOnly && (next === "thinking" || next === "processing")) {
        const profile = await readJessSettings(owner);
        if (!valid()) throw new Error("Voice session closed");
        const settings = readJessPrivacy(profile);
        const allowed = allowsJessMemory(profile);
        const snapshot = JSON.stringify([profile?.id, settings, allowed]);
        if (profile?.user_id !== owner || !hasAiConsent(profile) || (privacy && privacy !== snapshot)) {
          stop();
          setError("Check AI insights and privacy settings before sending your message.");
          throw new Error("Jess settings changed");
        }
        privacy = snapshot;
        memoryAllowed = settings.reference_past && allowed;
      }
      return owner;
    };
    return { valid, guard, mayReferencePast: () => memoryAllowed };
  }

  async function listen() {
    if (!Recognition || blocked || status !== "idle") return;
    const { valid, guard } = begin("starting");
    try {
      await guard();
      const rec = new Recognition();
      mic.current = rec;
      rec.lang = "en-GB";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let heard = false;
      const prefix = draft.trim();
      rec.onstart = () => { if (valid()) setStatus("listening"); };
      rec.onresult = event => {
        if (!valid()) return;
        const text = Array.from(event.results, row => row[0]?.transcript?.trim()).filter(Boolean).join(" ");
        if (text) {
          heard = true;
          setDraft([prefix, text].filter(Boolean).join(" ").slice(0, 1500));
        }
      };
      rec.onerror = event => {
        if (!valid()) return;
        stop();
        setError(micErrors[event.error] || "The microphone stopped. Try again or type instead.");
      };
      rec.onend = () => {
        if (!valid()) return;
        mic.current = null;
        stop();
        if (!heard) setError(micErrors["no-speech"]);
      };
      timer.current = setTimeout(() => {
        if (!valid()) return;
        stop();
        if (!heard) setError(micErrors["no-speech"]);
      }, 60000);
      rec.start();
    } catch {
      if (valid()) {
        stop();
        setError("We couldn’t start the microphone. Try again or type instead.");
      }
    }
  }

  async function speak(text) {
    if (!canSpeak || blocked || status !== "idle" || !text) return;
    const { valid, guard } = begin("speaking");
    const failed = () => {
      if (!valid()) return;
      stop();
      setError("We couldn’t play this reply. You can read it here or try again.");
    };
    try {
      await guard();
      const utterance = new window.SpeechSynthesisUtterance(text);
      speech.current = utterance;
      utterance.lang = "en-GB";
      utterance.rate = 0.95;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const voice = voices.find(v => /^en[-_]GB/i.test(v.lang) && v.localService) ||
        voices.find(v => /^en/i.test(v.lang) && v.localService);
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (!valid()) return;
        speech.current = null;
        stop();
      };
      utterance.onerror = failed;
      timer.current = setTimeout(failed, 60000);
      window.speechSynthesis.speak(utterance);
    } catch { failed(); }
  }

  return { draft, setDraft, status, error, setError, listen, speak, stop, begin, blocked, canSpeak, canListen: !!Recognition };
}

// An uncertain create can be checked again without submitting a second row.
export async function saveVoiceRecord(entity, payload, receipt, guard) {
  await guard();
  if (!receipt.started) {
    if (receipt.daily) {
      const rows = await withTimeout(entity.filter({ date: payload.date, user_id: payload.user_id }, "-created_date", 2), 5000, "Check date");
      await guard();
      if (!Array.isArray(rows) || rows.length > 1 || rows.some(row =>
        !row?.id || row.user_id !== payload.user_id || row.date !== payload.date)) throw new Error("Date unavailable");
      receipt.id = rows[0]?.id;
    }
    receipt.started = true;
    if (receipt.id) {
      const changes = { ...payload };
      delete changes.user_id;
      delete changes.date;
      await withTimeout(entity.update(receipt.id, changes), 6000, "Save");
    } else {
      if (!receipt.daily) payload.created_at = new Date().toISOString();
      const created = await withTimeout(entity.create(payload), 6000, "Save");
      if (created?.user_id && created.user_id !== payload.user_id) throw new Error("Save unconfirmed");
      receipt.id = created?.id;
    }
  }
  await guard();
  const query = receipt.id ? { id: receipt.id } : receipt.daily ? { date: payload.date } : { created_at: payload.created_at };
  const rows = await withTimeout(entity.filter({ ...query, user_id: payload.user_id }, "-created_date", 2), 5000, "Confirm");
  await guard();
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0]?.id || (receipt.id && rows[0].id !== receipt.id) ||
      !Object.entries(payload).every(([key, value]) => rows[0][key] === value)) {
    throw new Error("Save unconfirmed");
  }
}
