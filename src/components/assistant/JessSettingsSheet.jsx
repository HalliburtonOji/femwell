import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X, Check, Trash2, AlertTriangle, Pencil, Plus, Leaf, Zap, FlaskConical, Sun } from "lucide-react";
import { C as palette, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { useAuth } from "@/lib/AuthContext";
import { hasAiConsent } from "@/utils/consent";
import {
  allowsJessMemory,
  readJessPrivacy,
  loadManagedMemories,
  saveJessPreferences,
  deactivateMemory,
  deactivateAllMemories,
  createUserMemory,
  updateMemoryContent,
  memoryTypeBadge,
} from "@/services/jessMemoryService";
import { useScrollLock } from "@/utils/useScrollLock";

const C = {
  cream: palette.ground, creamDark: palette.surface,
  paper: palette.surface, paperHi: palette.sunk,
  espresso: palette.ink, sage: "#486849",
  muted: palette.slate, mutedText: palette.slate,
  gold: palette.crimson, border: palette.hair,
};

const CHARACTERS = [
  { id: "nurturing", Icon: Leaf,         label: "Nurturing", desc: "Warm, supportive, checks in on how you're feeling" },
  { id: "coach",     Icon: Zap,          label: "Coach",     desc: "Direct, motivational, focuses on habits and goals" },
  { id: "clinical",  Icon: FlaskConical, label: "Clinical",  desc: "Factual, precise, minimal emotional framing" },
  { id: "friend",    Icon: Sun,          label: "Friend",    desc: "Casual, playful, uses humour" },
];

const PROACTIVITY_LEVELS = [
  { value: 1, label: "Gentle nudges" },
  { value: 2, label: "Regular check-ins" },
  { value: 3, label: "Active coaching" },
];

export default function JessSettingsSheet({ open, onClose, user, onProfileChange }) {
  const auth = useAuth();
  useScrollLock(open);
  if (!open) return null;
  const verified = auth.isAuthenticated && user?.id && auth.user?.id === user.id;
  return <SettingsDialog key={verified ? user.id : "signed-out"} user={verified ? user : null}
    onClose={onClose} onProfileChange={onProfileChange} />;
}

function SettingsDialog({ user, onClose, onProfileChange }) {
  const [profile, setProfile] = useState(null);
  const [jessName, setJessName] = useState("");
  const [character, setCharacter] = useState("nurturing");
  const [proEnabled, setProEnabled] = useState(true);
  const [proLevel, setProLevel] = useState(2);
  const [privacy, setPrivacy] = useState({});
  const [memories, setMemories] = useState([]);
  const [visible, setVisible] = useState(10);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState("");
  const [addDraft, setAddDraft] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(!!user);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const active = useRef(false);
  const busy = useRef(false);
  const root = useRef(null);
  const close = useRef(null);
  const feedback = useRef(null);
  const enabled = hasAiConsent(profile) && readJessPrivacy(profile).reference_past && privacy.reference_past;
  const unavailable = loading || !ready || saving;

  useLayoutEffect(() => {
    active.current = true;
    const previous = document.activeElement;
    close.current?.focus({ preventScroll: true });
    return () => {
      active.current = false;
      if (previous?.isConnected && (document.activeElement === document.body || root.current?.contains(document.activeElement))) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoading(true);
    setReady(false);
    setError("");
    loadManagedMemories(user.id).then(({ profile: fresh, rows }) => {
      if (cancelled) return;
      const pro = typeof fresh?.jess_proactivity === "string" ? safeParse(fresh.jess_proactivity) : fresh?.jess_proactivity;
      setProfile(fresh);
      setJessName(typeof fresh?.jess_name === "string" ? fresh.jess_name : "Jess");
      setCharacter(CHARACTERS.some(c => c.id === fresh?.jess_character) ? fresh.jess_character : "nurturing");
      setProEnabled(pro?.enabled !== false);
      setProLevel([1, 2, 3].includes(pro?.level) ? pro.level : 2);
      setPrivacy(readJessPrivacy(fresh));
      setMemories(rows);
      setReady(true);
    }).catch(() => {
      if (!cancelled) setError("We couldn’t verify your Jess settings.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [user?.id, attempt]);

  function dismiss() {
    if (!busy.current) onClose?.();
  }

  useEffect(() => {
    function handleKey(event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape" && !event.repeat) {
        event.preventDefault();
        if (showClearConfirm) setShowClearConfirm(false);
        else dismiss();
      }
      if (event.key !== "Tab") return;
      const controls = [...root.current.querySelectorAll("button:not(:disabled),input:not(:disabled),textarea:not(:disabled)")];
      const first = controls[0];
      const last = controls.at(-1);
      if (!controls.includes(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, showClearConfirm]);

  useLayoutEffect(() => {
    if (notice || error) feedback.current?.focus({ preventScroll: true });
  }, [notice, error]);

  async function commit(task, message, after) {
    if (busy.current || !ready) return;
    busy.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await task();
      if (!active.current) return;
      after(result);
      setNotice(message);
    } catch {
      if (active.current) setError("We couldn’t confirm the change. Check your settings before trying again.");
    } finally {
      busy.current = false;
      if (active.current) setSaving(false);
    }
  }

  function addMemoryNow() {
    if (!enabled || addDraft.trim().length < 4) return;
    commit(() => createUserMemory(user.id, addDraft), "Memory saved.", row => {
      setMemories(old => [row, ...old.filter(item => item.id !== row.id)]);
      setAddDraft("");
    });
  }

  function handleSave() {
    const patch = {
      jess_name: jessName.trim() || "Jess",
      jess_character: character,
      jess_proactivity: { enabled: proEnabled, level: proLevel },
      jess_privacy: privacy,
    };
    commit(() => saveJessPreferences(user, profile, patch), "Preferences saved.", saved => {
      setProfile(saved);
      onProfileChange?.(saved);
      if (!allowsJessMemory(saved)) {
        setMemories([]);
        setEditId(null);
        setEditDraft("");
        setAddDraft("");
      } else if (!allowsJessMemory(profile)) {
        setAttempt(n => n + 1);
      }
    });
  }

  return (
    <>
      <style>{CLEAN_CSS + `
        .fw-jess-settings :is(button, input, textarea) { min-height: 44px; min-width: 44px; }
        .fw-jess-settings :focus-visible { outline: 3px solid ${C.gold} !important; outline-offset: 2px; }
        .fw-jess-settings { overflow-wrap: anywhere; }
        .fw-jess-settings fieldset { min-width: 0; padding: 0; margin: 0; border: 0; }
        .fw-jess-settings .settings-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
        .fw-jess-overlay .fw-jess-settings .settings-footer { padding-bottom: 14px !important; }
        @media (prefers-reduced-motion: reduce) { .fw-jess-settings { animation: none !important; } }
        @keyframes jess-sheet-slide {
          from { transform: translateY(8%); opacity: 0.6; }
          to   { transform: translateY(0);  opacity: 1; }
        }
      `}</style>
      <div
        onClick={dismiss}
        style={{
          position: "fixed", inset: 0, zIndex: 200,
          background: "rgba(42,30,14,0.45)",
          backdropFilter: "blur(6px)",
        }}
      />
      <div
        ref={root}
        className="fw-clean fw-jess-settings"
        role="dialog"
        aria-label="Jess settings"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "fixed",
          left: "50%", bottom: "var(--jess-bottom, 0px)",
          transform: "translateX(-50%)",
          width: "min(100vw, 460px)",
          maxHeight: "min(92dvh, var(--jess-height, 92vh))",
          background: C.cream,
          borderRadius: "20px 20px 0 0",
          boxShadow: CLEAN_SHADOW,
          zIndex: 201,
          display: "flex", flexDirection: "column",
          overflow: "hidden",
          animation: "jess-sheet-slide 260ms cubic-bezier(0.22,1,0.36,1)",
          paddingBottom: "max(env(safe-area-inset-bottom), 0px)",
        }}
      >
        {/* Drag handle */}
        <div style={{ display: "flex", justifyContent: "center", paddingTop: 8, paddingBottom: 4 }}>
          <span aria-hidden style={{
            width: 36, height: 4, borderRadius: 9999, background: C.border,
          }} />
        </div>

        {/* Header */}
        <div style={{
          padding: "8px 18px 14px",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          gap: 10,
        }}>
          <h2 style={{
            margin: 0, fontSize: 22, fontWeight: 600, color: C.espresso, letterSpacing: "-0.01em",
          }}>Settings</h2>
          <button
            type="button"
            onClick={dismiss}
            ref={close}
            aria-label="Close settings"
            disabled={saving}
            style={{
              width: 36, height: 36, borderRadius: 9999, border: "none",
              background: C.paper, color: C.espresso,
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
            }}
          ><X size={16} /></button>
        </div>

        {!user && <p className="p-5" role="status">Sign in to manage Jess settings.</p>}
        {loading && <p className="p-5" role="status">Opening Jess settings…</p>}
        {/* Body */}
        {ready && <div className="settings-scroll">
          <fieldset disabled={saving} style={{
            padding: "0 18px 16px",
            display: "flex", flexDirection: "column", gap: 18,
          }}>
          {/* Rename */}
          <Section title="Rename Jess">
            <input
              aria-label="Name for Jess"
              type="text"
              value={jessName}
              onChange={(e) => setJessName(e.target.value)}
              placeholder="What would you like to call your companion?"
              maxLength={24}
              style={{
                width: "100%", boxSizing: "border-box",
                padding: "12px 14px", minHeight: 44, borderRadius: 12,
                border: `1px solid ${C.border}`, background: C.paperHi,
                fontSize: 16,
                color: C.espresso,
              }}
            />
            <p style={{
              margin: "8px 0 0", fontSize: 12, color: C.mutedText,
              fontStyle: "italic",
            }}>Hi {(jessName || "Jess").trim()}, I'm here for you.</p>
          </Section>

          {/* Character preset */}
          <Section title="Character preset" hint="Character affects Jess's tone and how she frames insights.">
            <div role="radiogroup" aria-label="Character preset" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {CHARACTERS.map((c) => {
                const active = character === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setCharacter(c.id)}
                    style={{
                      textAlign: "left",
                      background: active ? C.paperHi : C.paper,
                      border: active ? `2px solid ${C.gold}` : `1px solid ${C.border}`,
                      borderRadius: 14, padding: "12px 12px",
                      minHeight: 88, cursor: "pointer",
                      display: "flex", flexDirection: "column", gap: 4,
                    }}
                  >
                    <c.Icon size={18} style={{ color: C.gold }} aria-hidden />
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.espresso }}>{c.label}</span>
                    <span style={{ fontSize: 11, color: C.mutedText, lineHeight: 1.4 }}>{c.desc}</span>
                  </button>
                );
              })}
            </div>
          </Section>

          {/* Proactivity */}
          <Section title="Proactivity">
            <ToggleRow
              label="Jess checks in proactively"
              checked={proEnabled}
              onChange={() => setProEnabled((v) => !v)}
            />
            <div style={{ opacity: proEnabled ? 1 : 0.45, pointerEvents: proEnabled ? "auto" : "none", marginTop: 8 }}>
              <div role="radiogroup" aria-label="Proactivity level" style={{ display: "flex", gap: 6 }}>
                {PROACTIVITY_LEVELS.map((lvl) => {
                  const active = proLevel === lvl.value;
                  return (
                    <button
                      key={lvl.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={!proEnabled}
                      onClick={() => setProLevel(lvl.value)}
                      style={{
                        flex: 1, minHeight: 44,
                        background: active ? C.espresso : C.paperHi,
                        color: active ? C.cream : C.espresso,
                        border: active ? "1px solid " + C.espresso : `1px solid ${C.border}`,
                        borderRadius: 12, cursor: "pointer",
                        fontSize: 12, fontWeight: 700, padding: "6px 8px",
                      }}
                    >{lvl.label}</button>
                  );
                })}
              </div>
            </div>
          </Section>

          {/* WHAT JESS KNOWS — J2-5 (editable, addable memory cards) */}
          <Section title="What Jess knows" hint="Edit, remove, or add things you want Jess to remember.">
            {!enabled && <p role="status" style={{ fontSize: 14, color: C.muted }}>
              {!hasAiConsent(profile) ? "Enable AI insights in Settings to use memories." :
                "Turn on past conversations and save your preferences to use memories."}
            </p>}
            {enabled && !memories && <div role="alert">
              Memories are unavailable. <button type="button" onClick={() => setAttempt(n => n + 1)}>Reload settings</button>
            </div>}
            {enabled && memories && <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {memories.slice(0, visible).map((m) => {
                const badge = memoryTypeBadge(m.memory_type);
                const isEditing = editId === m.id;
                return (
                  <li key={m.id} style={{
                    display: "flex", alignItems: "flex-start", gap: 10,
                    padding: "10px 12px", borderRadius: 12,
                    background: C.creamDark, border: `1px solid ${C.border}`,
                  }}>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                      <span style={{
                        alignSelf: "flex-start",
                        display: "inline-flex", alignItems: "center",
                        padding: "2px 8px", borderRadius: 9999,
                        background: badge.bg, color: badge.fg,
                        fontSize: 10, fontWeight: 700, letterSpacing: "0.06em",
                        textTransform: "uppercase",
                      }}>{badge.label}</span>
                      {isEditing ? (
                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={2}
                          aria-label="Edit memory"
                          maxLength={240}
                          autoFocus
                          style={{
                            width: "100%", boxSizing: "border-box",
                            padding: "8px 10px", borderRadius: 8,
                            border: `1px solid ${C.border}`, background: C.paperHi,
                            fontSize: 16,
                            color: C.espresso, resize: "vertical",
                            lineHeight: 1.45,
                          }}
                        />
                      ) : (
                        <span style={{
                          fontSize: 13, lineHeight: 1.45, color: C.espresso,
                          }}>{m.content}</span>
                      )}
                      {isEditing && (
                        <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                          <button
                            type="button"
                            disabled={editDraft.trim().length < 4}
                            onClick={() => {
                              const draft = editDraft.trim();
                              commit(() => updateMemoryContent(m.id, draft, user.id), "Memory updated.", () => {
                                setMemories(old => old.map(row => row.id === m.id ? { ...row, content: draft } : row));
                                setEditId(null);
                                setEditDraft("");
                              });
                            }}
                            style={{
                              padding: "6px 12px", minHeight: 32,
                              background: C.espresso, color: C.cream, border: "none",
                              borderRadius: 9999, cursor: "pointer",
                              fontSize: 12, fontWeight: 700,
                            }}
                          >Save</button>
                          <button
                            type="button"
                            onClick={() => { setEditId(null); setEditDraft(""); }}
                            style={{
                              padding: "6px 12px", minHeight: 32,
                              background: "transparent", color: C.muted,
                              border: `1px solid ${C.border}`,
                              borderRadius: 9999, cursor: "pointer",
                              fontSize: 12, fontWeight: 600,
                            }}
                          >Cancel</button>
                        </div>
                      )}
                    </div>
                    {!isEditing && (
                      <>
                        <button
                          type="button"
                          aria-label={`Edit: ${m.content}`}
                          onClick={() => { setEditId(m.id); setEditDraft(m.content || ""); }}
                          style={{
                            width: 32, height: 32, borderRadius: 9999, border: "none",
                            background: "transparent", color: C.muted, cursor: "pointer",
                            display: "inline-flex", alignItems: "center", justifyContent: "center",
                            flexShrink: 0,
                          }}
                        ><Pencil size={13} /></button>
                        <button
                          type="button"
                          aria-label={`Forget: ${m.content}`}
                          onClick={() => commit(() => deactivateMemory(m.id, user.id), "Memory removed.", () => {
                            setMemories(old => old.filter(row => row.id !== m.id));
                          })}
                          style={{
                            width: 32, height: 32, borderRadius: 9999, border: "none",
                            background: "transparent", color: C.muted, cursor: "pointer",
                            display: "inline-flex", alignItems: "center", justifyContent: "center",
                            flexShrink: 0,
                          }}
                        ><X size={14} /></button>
                      </>
                    )}
                  </li>
                );
              })}
              {memories.length === 0 && (
                <li style={{
                  padding: "12px 14px", borderRadius: 12,
                  background: C.paper, border: `1px dashed ${C.border}`,
                  fontSize: 12, color: C.mutedText, fontStyle: "italic",
                  textAlign: "center",
                }}>Add something you’d like Jess to remember.</li>
              )}
            </ul>}
            {enabled && visible < memories?.length && <button type="button" onClick={() => setVisible(n => n + 10)}>
              Show more memories
            </button>}
            {/* J2-5 — add-a-memory input. Saves as user-authored. */}
            {enabled && memories && <div style={{
              display: "flex", gap: 8, marginTop: 10,
              alignItems: "stretch",
            }}>
              <input
                type="text"
                aria-label="New memory"
                value={addDraft}
                onChange={(e) => setAddDraft(e.target.value)}
                placeholder="Add something for Jess to remember…"
                maxLength={240}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && addDraft.trim().length >= 4 && !saving) {
                    e.preventDefault();
                    addMemoryNow();
                  }
                }}
                style={{
                  flex: 1, minWidth: 0, boxSizing: "border-box",
                  padding: "10px 12px", minHeight: 40, borderRadius: 12,
                  border: `1px solid ${C.border}`, background: C.paperHi,
                  fontSize: 16,
                  color: C.espresso,
                }}
              />
              <button
                type="button"
                onClick={addMemoryNow}
                disabled={saving || addDraft.trim().length < 4}
                aria-label="Add memory"
                style={{
                  minWidth: 44, minHeight: 40, borderRadius: 12,
                  background: C.espresso, color: C.cream, border: "none",
                  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4,
                  cursor: (saving || addDraft.trim().length < 4) ? "not-allowed" : "pointer",
                  opacity: (saving || addDraft.trim().length < 4) ? 0.45 : 1,
                  fontSize: 13, fontWeight: 700,
                  padding: "0 12px",
                }}
              ><Plus size={14} /> Add</button>
            </div>}
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              style={{
                marginTop: 10, padding: "10px 14px", minHeight: 44,
                background: "white", color: "#B91C1C",
                border: "1.5px solid #FCA5A5", borderRadius: 9999,
                display: "inline-flex", alignItems: "center", gap: 6,
                cursor: "pointer",
                fontSize: 13, fontWeight: 700,
              }}
            ><Trash2 size={14} /> Clear all memory</button>
            {showClearConfirm && (
              <div style={{
                marginTop: 10, padding: 12, borderRadius: 12,
                background: "#FFF1F2", border: "1px solid #FCA5A5",
                }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
                  <AlertTriangle size={16} style={{ color: "#B91C1C", flexShrink: 0, marginTop: 2 }} />
                  <p style={{ margin: 0, fontSize: 13, color: "#7A1B1B", lineHeight: 1.5 }}>
                    Clear saved memories and this device’s recent turns? Your conversation history stays available.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => commit(() => deactivateAllMemories(user.id), "Memory cleared.", () => {
                      setMemories([]);
                      setShowClearConfirm(false);
                      setEditId(null);
                      setEditDraft("");
                      setAddDraft("");
                    })}
                    style={{
                      flex: 1, minHeight: 40, padding: "8px 14px",
                      background: "#B91C1C", color: "white", border: "none",
                      borderRadius: 9999, cursor: "pointer",
                      fontSize: 13, fontWeight: 700,
                    }}
                  >Yes, clear memory</button>
                  <button
                    type="button"
                    onClick={() => setShowClearConfirm(false)}
                    style={{
                      flex: 1, minHeight: 40, padding: "8px 14px",
                      background: "white", color: "var(--plum, #3A2C1A)",
                      border: `1px solid ${C.border}`, borderRadius: 9999, cursor: "pointer",
                      fontSize: 13, fontWeight: 600,
                    }}
                  >Cancel</button>
                </div>
              </div>
            )}
          </Section>

          {/* Privacy */}
          <Section title="Privacy">
            <ToggleRow
              label="Allow Jess to read my journal entries"
              checked={privacy.read_journal}
              onChange={() => setPrivacy((p) => ({ ...p, read_journal: !p.read_journal }))}
            />
            <ToggleRow
              label="Allow Jess to reference past conversations"
              checked={privacy.reference_past}
              onChange={() => setPrivacy((p) => ({ ...p, reference_past: !p.reference_past }))}
            />
            <ToggleRow
              label="Share anonymised patterns to improve Jess"
              checked={privacy.share_anon}
              onChange={() => setPrivacy((p) => ({ ...p, share_anon: !p.share_anon }))}
            />
          </Section>
          </fieldset>
        </div>}

        {/* Save footer */}
        <div className="settings-footer" style={{
          padding: "12px 18px var(--fw-sheet-safe)",
          borderTop: `1px solid ${C.border}`,
          background: C.cream,
          display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
        }}>
          {error && <span ref={feedback} tabIndex={-1} role="alert" style={{ fontSize: 13, color: C.gold }}>{error}</span>}
          {error && !ready && <button type="button" onClick={() => setAttempt(n => n + 1)}>Try again</button>}
          {notice && <span ref={feedback} tabIndex={-1} role="status" style={{ fontSize: 13, color: C.sage }}>
            <Check size={14} aria-hidden /> {notice}
          </span>}
          {ready && <button
            type="button"
            onClick={handleSave}
            disabled={unavailable}
            style={{
              flex: 1, minHeight: 48,
              padding: "12px 18px", borderRadius: 14,
              background: C.espresso, color: C.cream, border: "none",
              fontSize: 14, fontWeight: 700,
              cursor: saving ? "default" : "pointer",
              opacity: saving ? 0.6 : 1,
            }}
          >{saving ? "Saving…" : "Save preferences"}</button>}
        </div>
      </div>
    </>
  );
}

function Section({ title, hint, children }) {
  return (
    <section>
      <h3 style={{
        margin: "0 0 8px",
        fontSize: 11, fontWeight: 700,
        letterSpacing: "0.18em", textTransform: "uppercase",
        color: C.muted,
      }}>{title}</h3>
      {hint && (
        <p style={{
          margin: "0 0 8px", fontSize: 12, color: C.mutedText,
          lineHeight: 1.5,
        }}>{hint}</p>
      )}
      {children}
    </section>
  );
}

function ToggleRow({ label, checked, onChange }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      gap: 12, padding: "10px 0",
    }}>
      <span style={{
        flex: 1, fontSize: 13, color: C.espresso, fontWeight: 600,
        }}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={`Toggle ${label}`}
        onClick={onChange}
        style={{
          flexShrink: 0,
          width: 44, height: 44, borderRadius: 9999,
          background: checked ? C.sage : "#D1D5DB",
          border: "none", cursor: "pointer",
          position: "relative",
          transition: "background 180ms ease",
        }}
      >
        <span aria-hidden style={{
          position: "absolute", top: 12,
          left: checked ? 22 : 2,
          width: 20, height: 20, borderRadius: 9999,
          background: "white",
          transition: "left 180ms ease",
          boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
        }} />
      </button>
    </div>
  );
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}
