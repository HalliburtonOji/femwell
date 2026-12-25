import { useState, useEffect, useRef, useMemo } from "react";
import { Feather, Plus, Frown, Meh, Smile, Mic, Square, Moon, Lock, Sparkles, ArrowLeft, ArrowRight, Waves, ChevronDown, ChevronUp } from "lucide-react";
import { C } from "@/components/brand/cleanTokens";
import JournalDialog from "./JournalDialog";
import { changeEntry, createEntry } from "./journalWrites";
import { T, UI, HAND, SERIF, PRESS, Script, Hand, Heart, Eyebrow, Rule, Chip } from "./Editorial";
import ShareAsEchoSheet from "./echo/ShareAsEchoSheet";
import { liveTranscript, tidyTranscript } from "./voiceTranscribe";


// Card colours (kept — saved to card_color, used by pinned strip / future surfaces).
const COLOR_MAP = {
  rose: "#FFE4E8", peach: "#FFE8D6", yellow: "#FFF3C4", mint: "#D4F0E0",
  sky: "#D6EEFF", lavender: "#EDE4FF", lilac: "#F0D6FF", sage: "#DFF0DC",
};
const COLOR_NAMES = Object.keys(COLOR_MAP);

// Brand rule — no emoji. Text labels (editorial type row) + Lucide icons only.
// Wholeness taxonomy: health/productivity types + life-dimension types.
const CARD_TYPES = [
  // Core
  { id: "free",         label: "Free write",   group: "core" },
  { id: "reflection",   label: "Reflection",   group: "core" },
  { id: "gratitude",    label: "Gratitude",    group: "core" },
  { id: "mood",         label: "Mood",         group: "core" },
  { id: "affirmation",  label: "Affirmation",  group: "core" },
  { id: "dream",        label: "Dream",        group: "core" },
  { id: "todo",         label: "To-do",        group: "core" },
  // Wholeness dimensions
  { id: "relationships", label: "Relationships", group: "wholeness" },
  { id: "career",        label: "Career",        group: "wholeness" },
  { id: "creativity",    label: "Creativity",    group: "wholeness" },
  { id: "money",         label: "Money",         group: "wholeness" },
  { id: "grief",         label: "Grief",         group: "wholeness" },
  { id: "joy",           label: "Joy",           group: "wholeness" },
  { id: "identity",      label: "Identity",      group: "wholeness" },
];
const LABEL_OF = Object.fromEntries(CARD_TYPES.map((t) => [t.id, t.label]));

// Compose modes — all five are built in Phase 2:
//   Write · Guided · One-line · Voice (Web Speech transcription) · Burn (release, never saved).
const COMPOSE_MODES = ["Write", "Guided", "One-line", "Voice", "Burn"];

// TASK 1 redesign — the SUBJECT axis ("what it's about"), split into two clear tiers
// so it never competes with the MODE axis ("how you capture"):
//   FORMAT — changes the INPUT form (a note, three gratitudes, a mood face, a checklist)
//   TOPIC  — an optional lens; all freeform, just a different prompt
// (cardType is still ONE field that takes every value below — no data change.)
const FORMATS = [
  { id: "free",      label: "Note" },
  { id: "gratitude", label: "Gratitude" },
  { id: "mood",      label: "Mood" },
  { id: "todo",      label: "To-do" },
];
const TOPICS = [
  { id: "reflection",   label: "Reflection" },
  { id: "affirmation",  label: "Affirmation" },
  { id: "dream",        label: "Dream" },
  { id: "relationships", label: "Relationships" },
  { id: "career",       label: "Career" },
  { id: "creativity",   label: "Creativity" },
  { id: "money",        label: "Money" },
  { id: "grief",        label: "Grief" },
  { id: "joy",          label: "Joy" },
  { id: "identity",     label: "Identity" },
];
const SPECIAL_FORMATS = new Set(["gratitude", "mood", "todo"]); // these change the input form
const TOPIC_IDS = new Set(TOPICS.map((t) => t.id));

const PHASE_PROMPTS = {
  menstrual:  ["What do I need to release this cycle?", "How can I be gentler with myself today?", "What am I letting go of?"],
  follicular: ["What new thing am I excited to try?", "What intention am I setting this week?", "What feels possible right now?"],
  ovulatory:  ["Who or what am I showing up for today?", "What am I most proud of this week?", "How am I connecting with others?"],
  luteal:     ["What's weighing on me that I haven't said out loud?", "What does my body need right now?", "What patterns do I notice in myself?"],
  default:    ["How am I feeling right now?", "What made today meaningful?", "What do I want to remember about today?"],
};

// Wholeness-dimension prompts — phase-aware where relevant, honest otherwise.
const WHOLENESS_PROMPTS = {
  relationships: {
    menstrual:  ["What do I need from others right now that I haven't asked for?", "Which relationship feels heavy — and why might that be?"],
    follicular: ["Who do I want to grow closer to, and what's one small step?", "What do I want more of in my connections?"],
    ovulatory:  ["What am I giving to others right now? Is it sustainable?", "Where am I at my most magnetic — and who sees it?"],
    luteal:     ["Which relationship is draining me, and what boundary do I need?", "What unsaid thing is sitting between me and someone I love?"],
    default:    ["What does a good relationship feel like in my body?", "Who do I feel most myself around, and why?"],
  },
  career: {
    menstrual:  ["What part of my work feels misaligned with who I am right now?", "If I could pause one obligation this week, what would it be?"],
    follicular: ["What professional risk have I been too cautious to take?", "What does ambition feel like in my body today?"],
    ovulatory:  ["What am I building and who benefits from it?", "Where is my confidence loudest at work right now?"],
    luteal:     ["What resentment am I carrying about work that I haven't named?", "What would I do professionally if failure weren't possible?"],
    default:    ["What does meaningful work look like for me?", "What am I proud of professionally that no one else knows about?"],
  },
  creativity: {
    menstrual:  ["What creative thing am I resting so it can be born later?", "What wants to emerge from this quiet time?"],
    follicular: ["What creative idea has been circling me that I keep dismissing?", "What would I make if no one would ever see it?"],
    ovulatory:  ["What creative work feels alive in me right now?", "Who inspires me, and what do they give me permission to try?"],
    luteal:     ["What creative project have I abandoned that deserves honesty?", "What am I afraid to make, and why?"],
    default:    ["What am I making, even in small ways?", "Where do I feel most creative — and when did I last go there?"],
  },
  money: {
    default: ["What feeling does money most often carry for me?", "What story about money did I inherit that I'm still living by?", "What would financial safety actually feel like?"],
  },
  grief: {
    menstrual:  ["What am I mourning that I haven't given space to?", "What grief is living in my body right now?"],
    luteal:     ["What loss am I still carrying that I haven't been allowed to name?"],
    default:    ["What have I lost that I haven't fully grieved?", "What would I want to say to someone or something I've lost?", "What does grief feel like — not look like — for me?"],
  },
  joy: {
    follicular: ["What delights me that I've been too serious to admit?", "What made me laugh or feel light this week?"],
    ovulatory:  ["What is joy actually asking of me right now?", "What is the most joyful version of my day?"],
    default:    ["What brings me joy that requires no explanation?", "When did I last feel uncomplicated happiness, and what was I doing?"],
  },
  identity: {
    menstrual:  ["Who am I when no one needs anything from me?", "What part of myself do I hide, and from whom?"],
    follicular: ["What is becoming true about me that I haven't said out loud yet?", "What do I believe about myself that used to not be true?"],
    luteal:     ["Which version of myself am I most afraid people see?", "What identity am I ready to shed?"],
    default:    ["Who am I outside of my roles?", "What do I know about myself that I can't yet explain to anyone else?"],
  },
};

// Guided compose — a short, phase-aware question sequence. Each step is a
// prompt the writer answers in turn; the answers compose into one ordinary
// reflection entry (same save path, same payload — nothing special stored).
const GUIDED_FLOW = {
  menstrual:  ["What are you ready to release this cycle?", "Where do you feel it in your body right now?", "What would rest actually look like today?"],
  follicular: ["What is beginning for you right now?", "What are you curious enough to try?", "What is one small first step you could take?"],
  ovulatory:  ["Who or what are you showing up for today?", "What are you quietly proud of this week?", "What do you want to carry forward from it?"],
  luteal:     ["What is weighing on you that you haven't said out loud?", "Where do you feel it in your body?", "What would help, even a little?"],
  default:    ["How are you, really, right now?", "What happened today that stayed with you?", "What do you want to remember about today?"],
};

// 5-point face scale — Lucide Frown/Meh/Smile, no emoji.
const MOOD_FACES = [
  null,
  { Icon: Frown, fill: "#D45E52", label: "Low" },
  { Icon: Frown, fill: "#C17B4E", label: "Down" },
  { Icon: Meh,   fill: "#6E6557", label: "Neutral" },
  { Icon: Smile, fill: "#6B8F5A", label: "Good" },
  { Icon: Smile, fill: T.ink, label: "Bright" },
];

function randomColor() { return COLOR_NAMES[Math.floor(Math.random() * COLOR_NAMES.length)]; }
function norm(s) { return String(s || "").trim().toLowerCase(); }

// Editorial input styling on the cream insets.
const inputStyle = {
  width: "100%", padding: "11px 13px", borderRadius: 3, boxSizing: "border-box",
  background: C.surface, border: `1px solid ${C.hair}`,
  fontFamily: UI, fontSize: 14, color: T.ink, outline: "none",
};

export default function NewEntrySheet({
  user, phase, cycleDay = null, onClose, onSaved, editEntry = null,
  seedText = "", seedCardType = null, seedThread = "", threads = [],
  initialMode = "Write", restoreFocus,
}) {
  const pending = useRef(null);
  const savingLock = useRef(false);
  const active = useRef(true);
  const releaseTimer = useRef(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearTimeout(releaseTimer.current);
    };
  }, []);
  // Existing tags -> primary thread (tags[0]) + the rest (extra tags).
  const initTags = editEntry?.tags
    ? (Array.isArray(editEntry.tags) ? editEntry.tags : String(editEntry.tags).split(",").map((s) => s.trim()).filter(Boolean))
    : [];

  const [mode, setMode] = useState(initialMode); // all five modes built (Phase 2); hub can open straight into Voice
  const [justSaved, setJustSaved] = useState(false); // post-save: Jess offers one gentle follow-up
  const [showShareEcho, setShowShareEcho] = useState(false);
  const echoButton = useRef(null);
  const topic = editEntry?.content_id?.replace(/_entry$/, "");
  const initialType = editEntry?.card_type === "reflection" && WHOLENESS_PROMPTS[topic]
    ? topic : editEntry?.card_type || seedCardType;
  const [cardType, setCardType] = useState(LABEL_OF[initialType] ? initialType : "free");
  const [topicOpen, setTopicOpen] = useState(() => TOPIC_IDS.has(initialType));  // TASK1: topic tray open if editing a topic entry
  const [color, setColor] = useState(editEntry?.card_color || randomColor());
  const [text, setText] = useState(editEntry?.text || seedText || "");
  const [mood, setMood] = useState(editEntry?.mood_rating || 0);
  const [thread, setThread] = useState(initTags[0] || seedThread || "");
  const [extraTags, setExtraTags] = useState(initTags.slice(1).join(", "));
  const [gratitudes, setGratitudes] = useState(["", "", ""]);
  const [todoItems, setTodoItems] = useState(Array.isArray(editEntry?.todo_items) ? editEntry.todo_items : []);
  const [newTodoText, setNewTodoText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  // Guided state
  const [guidedStep, setGuidedStep] = useState(0);
  const [guidedAnswers, setGuidedAnswers] = useState([]);

  // Burn state — the release lifecycle (write -> release -> gone, never saved).
  // M3: burn has its OWN buffer, isolated from `text`, so switching modes can never
  // carry a burn into a saveable entry (or show the real entry in the burn box).
  const [burning, setBurning] = useState(false);
  const [burnText, setBurnText] = useState("");

  // Voice state — real on-device transcription via the Web Speech API
  // (same engine the Planner's VoiceScheduler ships). Whisper-small on-device
  // remains the master-plan upgrade; this is the honest interim real path.
  const recRef = useRef(null);
  const wantRef = useRef(false);     // user wants to keep listening (drives auto-restart)
  const finalRef = useRef("");       // accumulated FINAL transcript (raw, pre-tidy)
  const [listening, setListening] = useState(false);
  const [voiceText, setVoiceText] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const voiceSupported = useMemo(() => {
    if (typeof window === "undefined") return false;
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }, []);

  // Resolve prompts — wholeness types get their own dimension-aware set.
  const isWholeness = ["relationships","career","creativity","money","grief","joy","identity"].includes(cardType);
  const wholenessBank = isWholeness ? (WHOLENESS_PROMPTS[cardType] || {}) : null;
  const prompts = isWholeness
    ? (wholenessBank[phase] || wholenessBank.default || PHASE_PROMPTS.default)
    : (PHASE_PROMPTS[phase] || PHASE_PROMPTS.default);
  const guidedSteps = GUIDED_FLOW[phase] || GUIDED_FLOW.default;

  // Pre-fill gratitudes from existing text if editing a gratitude entry.
  useEffect(() => {
    if (editEntry?.card_type === "gratitude" && editEntry.text) {
      const parts = editEntry.text.split("\n").filter(Boolean);
      setGratitudes([parts[0] || "", parts[1] || "", parts[2] || ""]);
    }
  }, [editEntry]);

  // Stop any live recognition when the sheet unmounts.
  useEffect(() => () => { wantRef.current = false; try { recRef.current && recRef.current.abort(); } catch { /* swallow */ } }, []);

  // ── save logic — payload shape UNCHANGED; tags rebuilt from thread + extras ──
  const handleSave = async () => {
    if (savingLock.current || saveDisabled) return;
    savingLock.current = true;
    setSaving(true);
    setSaveError("");
    let finalText = text;
    if (cardType === "gratitude") finalText = gratitudes.map(value => value.trim()).filter(Boolean).join("\n");

    // Primary thread is tags[0]; de-dup (case-insensitive) against extra tags.
    const extra = extraTags.split(",").map((t) => t.trim()).filter(Boolean);
    const tagArr = [];
    const seen = new Set();
    [thread.trim(), ...extra].forEach((t) => {
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); tagArr.push(t); }
    });

    const persistedType = isWholeness ? "reflection" : cardType;
    const fields = {
      text: finalText,
      card_type: persistedType,
      card_color: color,
      tags: tagArr,
      ...(mood ? { mood_rating: mood } : {}),
      ...(cardType === "todo" ? { todo_items: todoItems } : {}),
    };
    if (!editEntry) fields.content_id = `${cardType}_entry`;
    if (editEntry && editEntry.card_type === "todo" && cardType !== "todo") fields.todo_items = [];
    if (editEntry && editEntry.content_id === `${initialType}_entry` && initialType !== cardType) {
      fields.content_id = `${cardType}_entry`;
    }
    try {
      const saved = editEntry
        ? await changeEntry(user.id, editEntry, fields)
        : await createEntry(user.id, fields, pending);
      if (!active.current) return;
      onSaved(saved);
      if (editEntry) onClose(saved);
      else setJustSaved(true);
    } catch (error) {
      if (active.current) setSaveError(error.message === "Entry changed"
        ? "This entry changed elsewhere. Your draft is still here."
        : "We couldn’t confirm your entry. Your words are still here. Try again.");
    } finally {
      savingLock.current = false;
      if (active.current) setSaving(false);
    }
  };

  const addTodo = () => {
    if (!newTodoText.trim()) return;
    setTodoItems((prev) => [...prev, { text: newTodoText.trim(), done: false }]);
    setNewTodoText("");
  };
  const removeTodo = (idx) => setTodoItems((prev) => prev.filter((_, i) => i !== idx));

  // ── Guided helpers ──
  const setAnswer = (i, val) => setGuidedAnswers((prev) => {
    const next = [...prev];
    while (next.length < guidedSteps.length) next.push("");
    next[i] = val;
    return next;
  });
  const hasAnyGuided = guidedSteps.some((_, i) => (guidedAnswers[i] || "").trim());
  const finishGuided = () => {
    const composed = guidedSteps
      .map((q, i) => { const a = (guidedAnswers[i] || "").trim(); return a ? `${q}\n${a}` : null; })
      .filter(Boolean)
      .join("\n\n");
    setText(composed);
    setCardType("reflection");
    setGuidedStep(0);
    setMode("Write"); // land on the normal form to add thread / mood / colour and save
  };

  // ── Voice helpers (Web Speech API) — on-device, quality-tidied ──
  // Web Speech stops itself after a pause or ~a minute; while the user still
  // wants to dictate we AUTO-RESTART, so long entries don't get cut off. Each
  // final chunk is run through liveTranscript (spoken punctuation + caps) so the
  // words read cleanly as they land, and once more (tidyTranscript) on "keep".
  const beginRec = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = "en-GB";
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      if (!active.current || recRef.current !== rec) return;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalRef.current += piece + " ";
        else interim += piece;
      }
      setVoiceText(liveTranscript(finalRef.current + interim));
    };
    rec.onerror = (ev) => {
      if (!active.current || recRef.current !== rec) return;
      const err = ev?.error;
      if (err === "not-allowed" || err === "service-not-allowed") {
        wantRef.current = false;
        setVoiceError("Microphone access is off. Allow it in your browser to dictate.");
        setListening(false);
      }
      // no-speech / network / aborted: let onend decide whether to restart
    };
    rec.onend = () => {
      if (!active.current || recRef.current !== rec) return;
      if (wantRef.current) {
        try { rec.start(); }              // resume — Web Speech ended on a pause
        catch {                            // L2: couldn't auto-resume — tell her, don't die silent
          wantRef.current = false; setListening(false);
          setVoiceError("Dictation paused — tap the mic to pick up where you left off.");
        }
      } else {
        setListening(false);
      }
    };
    recRef.current = rec;
    try { rec.start(); } catch {
      wantRef.current = false;
      setListening(false);
      setVoiceError("Dictation couldn’t start. Try again or write instead.");
    }
  };
  const startVoice = () => {
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) return;
    setVoiceError("");
    finalRef.current = voiceText ? voiceText + " " : "";
    wantRef.current = true;
    setListening(true);
    beginRec();
  };
  const stopVoice = () => {
    wantRef.current = false;
    try { recRef.current && recRef.current.stop(); } catch { /* swallow */ }
    setListening(false);
  };
  const useVoice = () => {
    stopVoice();
    const tidy = tidyTranscript(voiceText);
    if (tidy) setText((t) => (t ? t + "\n" : "") + tidy);
    setVoiceText("");
    finalRef.current = "";
    setMode("Write");
  };

  // ── Burn helpers — release, never persisted (no entity is ever created) ──
  const handleRelease = () => {
    if (!burnText.trim()) { onClose(); return; }
    setBurning(true);
    releaseTimer.current = setTimeout(() => { setBurnText(""); onClose(); }, 720);
  };

  const chooseMode = (m) => {
    if (m === mode || saving || burning) return;
    if (mode === "Voice" && m !== "Voice") stopVoice();
    setMode(m);
    if (m === "Guided") setGuidedStep(0);
    if (m === "One-line") setCardType("free");
  };

  // TASK1 subject-axis derivations (one cardType field, presented as format + topic)
  const formatActiveId = SPECIAL_FORMATS.has(cardType) ? cardType : "free";  // free + topics → "Note"
  const selectedTopic = TOPIC_IDS.has(cardType) ? cardType : null;
  const isFreeformKind = !SPECIAL_FORMATS.has(cardType);                      // a note (incl. a topic)
  const pickFormat = (id) => { setCardType(id); if (SPECIAL_FORMATS.has(id)) setTopicOpen(false); };
  const pickTopic = (id) => { setCardType(selectedTopic === id ? "free" : id); };

  const guided = mode === "Guided";
  const oneLine = mode === "One-line";
  const voice = mode === "Voice";
  const burn = mode === "Burn";

  const titleText = guided ? "A guided entry"
    : oneLine ? "One line"
    : voice ? "Say it"
    : burn ? "Let it go"
    : (LABEL_OF[cardType] || "Entry");

  const saveDisabled = saving
    || (cardType === "gratitude" && !gratitudes.some(value => value.trim()))
    || (cardType === "todo" && todoItems.length === 0)
    || (cardType !== "gratitude" && cardType !== "todo" && !text.trim());

  // ── post-save: Jess offers ONE gentle follow-up (opt-in), never a demand ──
  if (justSaved) {
    const FOLLOWUPS = {
      menstrual: "Is there a quieter truth underneath that you could name in one more line?",
      follicular: "What would it look like to act on that, even in the smallest way?",
      ovulatory: "If you said that out loud to someone, who would it be?",
      luteal: "What is the discerning part of you noticing about it?",
    };
    const q = FOLLOWUPS[phase] || "Is there one more line that wants to come — the bit you almost didn't write?";
    const continueWriting = () => {
      setJustSaved(false);
      setText("");
      setMood(0);
      setMode("Write");
      setCardType("free");
      setGratitudes(["", "", ""]);
      setTodoItems([]);
      setNewTodoText("");
      setGuidedAnswers([]);
    };
    return (
      <JournalDialog full title="Entry saved" onClose={onClose} restoreFocus={restoreFocus}>
        <div style={{ maxWidth: 560, margin: "12vh auto 0", textAlign: "center" }}>
          <Eyebrow mb={10}>Held in your Journal</Eyebrow>
          <Script size={34} style={{ marginBottom: 16 }}>It{"’"}s saved.</Script>
          <div style={{ background: C.surface, borderRadius: 14, padding: "18px 18px 16px", marginBottom: 22, textAlign: "left" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <Heart size={14} />
              <span style={{ fontFamily: UI, fontSize: 12, letterSpacing: 1.4, color: C.slate, textTransform: "uppercase", fontWeight: 700 }}>A nudge from Jess</span>
            </div>
            <Hand size={19} color={C.ink} carve={false}>{q}</Hand>
          </div>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={continueWriting} style={{
              display: "inline-flex", alignItems: "center", gap: 7, background: T.crimson, color: T.paper, border: "none",
              borderRadius: 12, padding: "12px 20px", cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase",
            }}><Feather size={14} /> Add another line</button>
            <button onClick={onClose} style={{
              background: "transparent", color: T.ink, border: `1px solid ${C.hair}`, borderRadius: 12, padding: "12px 20px",
              cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase",
            }}>Done</button>
          </div>
        </div>
      </JournalDialog>
    );
  }

  return (
    <JournalDialog full busy={saving || burning} title={editEntry ? "Edit journal entry" : "New journal entry"}
      onClose={onClose} restoreFocus={restoreFocus}>
      <style>{`
        @keyframes fwReleaseAway { 0% { opacity: 1; transform: translateY(0); filter: blur(0); } 100% { opacity: 0; transform: translateY(-14px); filter: blur(3px); } }
        @media (prefers-reduced-motion: reduce) { .fw-burning { animation: none !important; opacity: 0.2 !important; } }
      `}</style>
      <fieldset disabled={saving || burning} style={{ maxWidth: 620, margin: "0 auto", border: 0, minWidth: 0, padding: 0 }}>
        {/* header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <Eyebrow>{editEntry ? "Editing an entry" : "A new entry"}</Eyebrow>
          <button disabled={saving || burning} onClick={onClose} style={{ background: "transparent", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 14, color: C.ink, fontWeight: 600 }}>Close</button>
        </div>

        <Script size={46} style={{ marginBottom: 14 }}>{titleText}</Script>

        {/* HOW you capture — one bounded segmented control (was a loose tab row) */}
        <div style={{ fontFamily: UI, fontSize: 12, letterSpacing: 1.4, fontWeight: 700, textTransform: "uppercase", color: T.muted, marginBottom: 7 }}>How you write</div>
        <style>{`.fw-modeseg::-webkit-scrollbar{display:none}`}</style>
        <div className="fw-modeseg" style={{
          display: "flex", gap: 3, marginBottom: 20, padding: 3, borderRadius: 999,
          background: C.sunk, border: `1px solid ${C.hair}`, overflowX: "auto", scrollbarWidth: "none",
        }}>
          {COMPOSE_MODES.map((m) => {
            const on = m === mode;
            return (
              <button key={m} aria-pressed={on} onClick={() => chooseMode(m)} style={{
                flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer",
                background: on ? T.ink : "transparent", color: on ? C.surface : T.muted,
                border: "none", borderRadius: 999, padding: "7px 13px",
                fontFamily: UI, fontSize: 12, fontWeight: on ? 800 : 600, letterSpacing: 0.3, whiteSpace: "nowrap",
              }}>
                {m === "Voice" && <Mic size={12} />}
                {m === "Guided" && <Sparkles size={12} />}
                {m === "Burn" && <Moon size={12} />}
                {m}
              </button>
            );
          })}
        </div>

        {/* metadata chip — phase · cycle day */}
        {(phase || cycleDay) && (
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
            <Chip>{phase ? phase.charAt(0).toUpperCase() + phase.slice(1) : "Today"}{cycleDay ? ` · Day ${cycleDay}` : ""}</Chip>
          </div>
        )}

        {/* ══ GUIDED MODE — a phase-aware question sequence ══ */}
        {guided && (
          <div style={{ marginBottom: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
              {guidedSteps.map((_, i) => (
                <span key={i} style={{
                  width: i === guidedStep ? 22 : 8, height: 8, borderRadius: 999,
                  background: i === guidedStep ? T.gold : (((guidedAnswers[i] || "").trim()) ? T.inkSoft : C.hair),
                  transition: "all 0.2s",
                }} />
              ))}
              <span style={{ marginLeft: 4, fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", color: T.muted }}>
                Step {guidedStep + 1} of {guidedSteps.length}
              </span>
            </div>

            <Hand size={26} color={T.ink} style={{ marginBottom: 6 }}>{guidedSteps[guidedStep]}</Hand>
            <Rule w={28} c={T.gold} mb={14} />

            <textarea
              value={guidedAnswers[guidedStep] || ""}
              onChange={(e) => setAnswer(guidedStep, e.target.value)}
              placeholder="Take your time. A sentence is enough."
              style={{
                width: "100%", minHeight: 150, background: C.surface,
                border: `1px solid ${C.hair}`, padding: "16px 18px", borderRadius: 3, resize: "none",
                fontFamily: SERIF, fontSize: 20, lineHeight: 1.6, color: T.ink, outline: "none", boxSizing: "border-box",
              }} />

            <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginTop: 16 }}>
              {guidedStep > 0 && (
                <button onClick={() => setGuidedStep((s) => s - 1)} style={{
                  display: "inline-flex", alignItems: "center", gap: 5, background: "transparent", border: "none",
                  cursor: "pointer", padding: 0, fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.6,
                  textTransform: "uppercase", color: T.muted,
                }}><ArrowLeft size={13} /> Back</button>
              )}
              {guidedStep < guidedSteps.length - 1 ? (
                <button onClick={() => setGuidedStep((s) => s + 1)} style={{
                  marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, background: "transparent",
                  border: "none", cursor: "pointer", padding: 0, paddingBottom: 3,
                  fontFamily: HAND, fontWeight: 600, fontSize: 20, color: T.ink, textShadow: PRESS, borderBottom: `1px solid ${T.gold}`,
                }}>Next <ArrowRight size={14} /></button>
              ) : (
                <button onClick={finishGuided} disabled={!hasAnyGuided} style={{
                  marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, background: "transparent",
                  border: "none", cursor: hasAnyGuided ? "pointer" : "default", padding: 0, paddingBottom: 3, opacity: hasAnyGuided ? 1 : 0.5,
                  fontFamily: HAND, fontWeight: 600, fontSize: 20, color: T.ink, textShadow: PRESS, borderBottom: `1px solid ${T.gold}`,
                }}>Review &amp; save <ArrowRight size={14} /></button>
              )}
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 22, fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.6, fontWeight: 600 }}>
              <Lock size={11} /> Your answers stay on this device. Jess reads them only if you hand them to her.
            </div>
          </div>
        )}

        {/* ══ ONE-LINE MODE — a single quick line, saved as an ordinary entry ══ */}
        {oneLine && (
          <div style={{ marginBottom: 22 }}>
            <Hand size={20} color={T.inkSoft} style={{ marginBottom: 10 }}>One line — just the truth of today.</Hand>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (text.trim() && !saving) handleSave(); } }}
              placeholder="Say it in a sentence…"
              rows={2}
              style={{
                width: "100%", minHeight: 70, background: C.surface, border: `1px solid ${C.hair}`,
                padding: "14px 16px", borderRadius: 3, resize: "none", fontFamily: SERIF, fontSize: 22,
                lineHeight: 1.5, color: T.ink, outline: "none", boxSizing: "border-box", marginBottom: 16,
              }} />
            <button onClick={handleSave} disabled={saving || !text.trim()} style={{
              background: "transparent", border: `1px solid ${T.gold}`, padding: "11px 26px",
              cursor: (saving || !text.trim()) ? "default" : "pointer", fontFamily: HAND, fontWeight: 600, fontSize: 19,
              color: T.ink, textShadow: PRESS, borderRadius: 3, opacity: (saving || !text.trim()) ? 0.5 : 1,
            }}>{saving ? "Saving…" : "Save line"}</button>
            {saveError && (
              <div role="alert" style={{ marginTop: 12, fontFamily: UI, fontSize: 12.5, color: T.crimson, lineHeight: 1.5 }}>{saveError}</div>
            )}
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18, marginLeft: 14, fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.6, fontWeight: 600 }}>
              <Lock size={11} /> Locked to you, always.
            </div>
          </div>
        )}

        {/* ══ VOICE MODE — real Web Speech transcription, reviewed before saving ══ */}
        {voice && (
          <div style={{ marginBottom: 22 }}>
            {!voiceSupported ? (
              <div style={{ background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 3, padding: "18px 20px" }}>
                <Hand size={20} color={T.inkSoft} style={{ marginBottom: 8 }}>
                  Voice capture isn{"’"}t available in this browser yet. You can still type — switch to Write.
                </Hand>
                <button onClick={() => chooseMode("Write")} style={{
                  background: "transparent", border: `1px solid ${T.gold}`, padding: "9px 20px", cursor: "pointer",
                  fontFamily: HAND, fontWeight: 600, fontSize: 18, color: T.ink, textShadow: PRESS, borderRadius: 3,
                }}>Write instead</button>
              </div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
                  <button onClick={listening ? stopVoice : startVoice} aria-label={listening ? "Stop" : "Start speaking"} style={{
                    width: 56, height: 56, borderRadius: "50%", flexShrink: 0, cursor: "pointer",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    background: listening ? T.crimson : T.wax, border: `1.5px solid ${listening ? T.crimson : T.gold}`,
                    color: listening ? "#fff" : T.gold,
                  }}>{listening ? <Square size={18} /> : <Mic size={20} />}</button>
                  <Hand size={19} color={T.inkSoft}>{listening ? "Listening… tap to stop." : "Tap the mic and speak."}</Hand>
                </div>
                {voiceError && (
                  <div style={{ fontFamily: UI, fontSize: 12.5, color: T.crimson, marginBottom: 10 }}>{voiceError}</div>
                )}
                <div style={{ fontFamily: UI, fontSize: 12, color: T.muted, marginBottom: 10, lineHeight: 1.5 }}>
                  Say {"“"}full stop{"”"}, {"“"}comma{"”"} or {"“"}new line{"”"} for punctuation — it tidies as you go. Edit anything before you keep it.
                </div>
                <textarea
                  value={voiceText}
                  onChange={(e) => setVoiceText(e.target.value)}
                  placeholder="Your words will appear here as you speak — edit anything before you keep it."
                  style={{
                    width: "100%", minHeight: 160, background: C.surface, border: `1px solid ${C.hair}`,
                    padding: "16px 18px", borderRadius: 3, resize: "none", fontFamily: SERIF, fontSize: 20,
                    lineHeight: 1.6, color: T.ink, outline: "none", boxSizing: "border-box", marginBottom: 14,
                  }} />
                <button onClick={useVoice} disabled={!voiceText.trim()} style={{
                  background: "transparent", border: `1px solid ${T.gold}`, padding: "11px 26px",
                  cursor: voiceText.trim() ? "pointer" : "default", fontFamily: HAND, fontWeight: 600, fontSize: 19,
                  color: T.ink, textShadow: PRESS, borderRadius: 3, opacity: voiceText.trim() ? 1 : 0.5,
                }}>Keep these words</button>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18, marginLeft: 14, fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.6, fontWeight: 600 }}>
                  <Lock size={13} /> Review your words before saving them to your journal.
                </div>
              </>
            )}
          </div>
        )}

        {/* ══ BURN MODE — write to release; never written down ══ */}
        {burn && (
          <div style={{ marginBottom: 22 }}>
            <Hand size={20} color={T.inkSoft} style={{ marginBottom: 10 }}>
              For the thing you need to say once and not keep. Write it, release it — it is never saved.
            </Hand>
            <textarea
              className={burning ? "fw-burning" : undefined}
              value={burnText}
              onChange={(e) => setBurnText(e.target.value)}
              disabled={burning}
              placeholder="Say it here. No one will ever read this — not even you."
              style={{
                width: "100%", minHeight: 240, background: C.surface, border: `1px solid ${C.hair}`,
                padding: "18px 20px", borderRadius: 3, resize: "none", fontFamily: SERIF, fontSize: 21,
                lineHeight: 1.6, color: T.ink, outline: "none", boxSizing: "border-box", marginBottom: 16,
                animation: burning ? "fwReleaseAway 700ms ease-in forwards" : "none",
              }} />
            <button onClick={handleRelease} disabled={burning} style={{
              display: "inline-flex", alignItems: "center", gap: 7,
              background: "transparent", border: `1px solid ${T.muted}`, padding: "11px 26px",
              cursor: burning ? "default" : "pointer", fontFamily: HAND, fontWeight: 600, fontSize: 19,
              color: T.inkSoft, textShadow: PRESS, borderRadius: 3, opacity: burning ? 0.5 : 1,
            }}><Moon size={15} /> {burning ? "Letting go…" : "Release it"}</button>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18, marginLeft: 14, fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.6, fontWeight: 600 }}>
              <Lock size={11} /> Never written down. It leaves no trace in your journal, insights, or exports.
            </div>
          </div>
        )}

        {/* ══ WRITE MODE (the normal form) ══ */}
        {mode === "Write" && (
          <>
            {/* WHAT it's about — Tier 1: FORMAT chips (always visible) ───────────── */}
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontFamily: UI, fontSize: 12, letterSpacing: 1.4, fontWeight: 700, textTransform: "uppercase", color: T.muted, marginBottom: 8 }}>What kind</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {FORMATS.map((f) => (
                  <Chip key={f.id} active={f.id === formatActiveId} onClick={() => pickFormat(f.id)}>{f.label}</Chip>
                ))}
              </div>

              {/* Tier 2: TOPIC — an optional lens, collapsed by default (only for a Note) */}
              {isFreeformKind && (
                <div style={{ marginTop: 12 }}>
                  <button onClick={() => setTopicOpen((v) => !v)} style={{
                    display: "inline-flex", alignItems: "center", gap: 6, background: "transparent", border: "none",
                    cursor: "pointer", padding: 0, fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.muted, letterSpacing: 0.3,
                  }}>
                    {topicOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    {selectedTopic ? `About · ${(TOPICS.find((t) => t.id === selectedTopic) || {}).label}` : "Add a topic"}
                    <span style={{ fontWeight: 500, color: T.muted, opacity: 0.7 }}>(optional)</span>
                  </button>
                  {topicOpen && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 10 }}>
                      {TOPICS.map((t) => (
                        <Chip key={t.id} active={t.id === selectedTopic} onClick={() => pickTopic(t.id)}>{t.label}</Chip>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── per-type form ── */}

            {/* Gratitude */}
            {cardType === "gratitude" && (
              <div style={{ marginBottom: 18 }}>
                <Eyebrow mb={10}>Three things you're grateful for</Eyebrow>
                {gratitudes.map((g, i) => (
                  <input key={i} value={g}
                    onChange={(e) => { const arr = [...gratitudes]; arr[i] = e.target.value; setGratitudes(arr); }}
                    placeholder={`${i + 1}. Something you appreciate…`}
                    style={{ ...inputStyle, marginBottom: 8 }} />
                ))}
              </div>
            )}

            {/* Mood */}
            {cardType === "mood" && (
              <div style={{ marginBottom: 18 }}>
                <Eyebrow mb={10}>How are you actually feeling?</Eyebrow>
                <div style={{ display: "flex", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const f = MOOD_FACES[n]; const I = f.Icon;
                    return (
                      <button key={n} aria-pressed={mood === n} onClick={() => setMood(n)} aria-label={f.label} style={{
                        background: "none", border: "none", cursor: "pointer", color: f.fill,
                        transform: mood === n ? "scale(1.3)" : "scale(1)", transition: "transform 0.15s",
                        padding: 7, minWidth: 44, minHeight: 44,   /* P2: ~44px tap target */
                      }}><I size={30} strokeWidth={2} /></button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* To-do */}
            {cardType === "todo" && (
              <div style={{ marginBottom: 18 }}>
                <Eyebrow mb={10}>Your list</Eyebrow>
                {todoItems.map((item, idx) => (
                  <div key={idx} style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 7 }}>
                    <span style={{ width: 14, height: 14, borderRadius: 3, border: `1.5px solid ${T.gold}`, flexShrink: 0 }} />
                    <span style={{ flex: 1, fontFamily: SERIF, fontSize: 17, color: T.ink }}>{item.text}</span>
                    <button onClick={() => removeTodo(idx)} aria-label="Remove" style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontFamily: UI, fontSize: 16, lineHeight: 1 }}>×</button>
                  </div>
                ))}
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <input value={newTodoText} onChange={(e) => setNewTodoText(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addTodo()} placeholder="Add item…"
                    style={{ ...inputStyle, flex: 1 }} />
                  <button onClick={addTodo} aria-label="Add item" style={{ background: T.ink, color: T.paper, border: "none", borderRadius: 3, width: 40, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Plus style={{ width: 14, height: 14 }} />
                  </button>
                </div>
              </div>
            )}

            {/* Textarea (free / reflection / dream / affirmation / mood-extra) */}
            {cardType !== "gratitude" && cardType !== "todo" && (
              <div style={{ marginBottom: 18 }}>
                {!text && (
                  <div style={{ paddingLeft: 16, borderLeft: `1px solid ${T.gold}`, marginBottom: 16 }}>
                    <Eyebrow mb={8}>A way in</Eyebrow>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {prompts.map((p) => (
                        <button key={p} onClick={() => setText(p + " ")} style={{
                          textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: 0,
                          fontFamily: HAND, fontSize: 19, color: T.inkSoft, lineHeight: 1.3,
                        }}>{p}</button>
                      ))}
                    </div>
                  </div>
                )}
                <textarea aria-label="Your entry" value={text} onChange={(e) => setText(e.target.value)}
                  placeholder="Begin…"
                  style={{
                    width: "100%", minHeight: 280, background: C.surface,
                    border: `1px solid ${C.hair}`, padding: "18px 20px", borderRadius: 3, resize: "none",
                    fontFamily: SERIF, fontSize: 21, lineHeight: 1.6, color: T.ink, outline: "none", boxSizing: "border-box",
                  }} />
              </div>
            )}

            {/* Mood bar for non-mood types */}
            {cardType !== "mood" && (
              <div style={{ marginBottom: 18 }}>
                <Eyebrow mb={8}>Mood (optional)</Eyebrow>
                <div style={{ display: "flex", gap: 12 }}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const f = MOOD_FACES[n]; const I = f.Icon;
                    return (
                      <button key={n} onClick={() => setMood(mood === n ? 0 : n)} aria-label={f.label} style={{
                        background: "none", border: "none", cursor: "pointer", color: f.fill,
                        transform: mood === n ? "scale(1.25)" : "scale(1)", transition: "transform 0.15s",
                        opacity: mood && mood !== n ? 0.4 : 1, padding: 2,
                      }}><I size={24} strokeWidth={2} /></button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Thread — the series this entry belongs to */}
            <div style={{ marginBottom: 18 }}>
              <Eyebrow mb={8}>Thread — a series this belongs to (optional)</Eyebrow>
              {threads.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 10 }}>
                  {threads.slice(0, 12).map((name) => (
                    <Chip key={name} active={norm(thread) === norm(name)}
                      onClick={() => setThread(norm(thread) === norm(name) ? "" : name)}>{name}</Chip>
                  ))}
                </div>
              )}
              <input aria-label="Thread" value={thread} onChange={(e) => setThread(e.target.value)}
                placeholder="Name a thread — e.g. the hard stuff, sleep, becoming" style={inputStyle} />
              <div style={{ marginTop: 10 }}>
                <Eyebrow mb={6}>More tags (optional, comma-separated)</Eyebrow>
                <input aria-label="More tags" value={extraTags} onChange={(e) => setExtraTags(e.target.value)}
                  placeholder="e.g. work, rest" style={inputStyle} />
              </div>
            </div>

            {/* Colour */}
            <div style={{ marginBottom: 26 }}>
              <Eyebrow mb={8}>Card colour</Eyebrow>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {COLOR_NAMES.map((c) => (
                  <button key={c} aria-pressed={color === c} onClick={() => setColor(c)} aria-label={c} style={{
                    width: 24, height: 24, borderRadius: "50%", backgroundColor: COLOR_MAP[c],
                    border: color === c ? `2.5px solid ${T.ink}` : `1.5px solid ${C.hair}`,
                    cursor: "pointer", flexShrink: 0, transition: "transform 0.15s",
                    transform: color === c ? "scale(1.2)" : "scale(1)",
                  }} />
                ))}
              </div>
            </div>

            {/* Save + on-device privacy line */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <button onClick={handleSave} disabled={saveDisabled} style={{
                background: "transparent", border: `1px solid ${T.gold}`, padding: "11px 26px",
                cursor: saveDisabled ? "default" : "pointer", fontFamily: HAND, fontWeight: 600, fontSize: 19,
                color: T.ink, textShadow: PRESS, borderRadius: 3, opacity: saveDisabled ? 0.5 : 1,
              }}>{saving ? "Saving…" : editEntry ? "Save changes" : "Save entry"}</button>
            </div>
            {saveError && (
              <div role="alert" style={{ marginTop: 12, fontFamily: UI, fontSize: 12.5, color: T.crimson, lineHeight: 1.5 }}>{saveError}</div>
            )}
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18, fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.6, fontWeight: 600 }}>
              <Lock size={13} /> Saved to your journal. Choose what to share.
            </div>

            {/* Share-as-Echo entry point — one scrubbed, anonymous line to the wall */}
            {text.trim().length > 0 && (
              <button ref={echoButton} onClick={() => setShowShareEcho(true)} style={{
                display: "inline-flex", alignItems: "center", gap: 8, marginTop: 18,
                background: "transparent", border: "none", cursor: "pointer", padding: 0,
                fontFamily: HAND, fontWeight: 600, fontSize: 18, color: T.ink,
                borderBottom: `1px solid ${T.gold}`, paddingBottom: 2,
              }}>
                <Waves size={14} style={{ color: T.gold }} /> Share a line from this as an echo
              </button>
            )}
          </>
        )}
      </fieldset>

      {/* Share-as-Echo composer overlay (Echo Wall entry point) */}
      {showShareEcho && (
        <ShareAsEchoSheet
          user={user}
          phase={phase}
          cycleDay={cycleDay}
          seedText={text}
          sourceEntryId={editEntry?.id || null}
          restoreFocus={() => echoButton.current?.focus({ preventScroll: true })}
          onClose={() => setShowShareEcho(false)}
        />
      )}
    </JournalDialog>
  );
}
