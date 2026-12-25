import { useState, useEffect, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { ArrowLeft, Copy, Check, Trash2, Plus, Loader2, Users, Heart } from "lucide-react";

const PERMISSIONS = [
  { key: "cycle_phase", label: "Cycle phase", desc: "Current phase & weekly message" },
  { key: "mood", label: "Mood", desc: "Today's mood (emoji only)" },
  { key: "energy", label: "Energy", desc: "Today's energy (emoji only)" },
  { key: "programs", label: "Programmes", desc: "Active programme progress" },
];
const DEFAULT_PERMISSIONS = ["cycle_phase", "mood", "energy"];

class AccountUnavailable extends Error {}

async function accountId(expected) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account").catch(() => null);
  if (!user?.id || (expected && user.id !== expected)) throw new AccountUnavailable();
  return user.id;
}

async function readLinks(owner, match = {}) {
  const rows = new Map();
  const limit = 100;
  for (;;) {
    const page = await withTimeout(base44.entities.PartnerAccess.filter(
      { owner_user_id: owner, ...match }, "-created_date", limit, rows.size,
    ), 6000, "Partner links");
    if (!Array.isArray(page)) throw new Error("Links unavailable");
    for (const row of page) {
      if (!row?.id || row.owner_user_id !== owner || rows.has(row.id) ||
          Object.entries(match).some(([key, value]) => row[key] !== value)) {
        throw new AccountUnavailable();
      }
      rows.set(row.id, row);
    }
    if (page.length < limit) break;
  }
  await accountId(owner);
  return [...rows.values()];
}

async function confirmedLink(owner, access) {
  await accountId(owner);
  const [link] = await readLinks(owner, { id: access.id });
  if (!link || link.access_token !== access.access_token || link.partner_email !== access.partner_email ||
      JSON.stringify(link.permissions) !== JSON.stringify(access.permissions)) {
    throw new Error("Link changed");
  }
  return link;
}

function generateToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(18))).map(b => b.toString(16).padStart(2, '0')).join('');
}

export default function PartnerSettings() {
  const [owner, setOwner] = useState(null);
  const [accesses, setAccesses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [revokeId, setRevokeId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [partnerEmail, setPartnerEmail] = useState('');
  const [selectedPerms, setSelectedPerms] = useState(DEFAULT_PERMISSIONS);
  const [copiedId, setCopiedId] = useState(null);
  const draft = useRef(null);
  const mounted = useRef(false);
  const createButton = useRef(null);
  const emailInput = useRef(null);
  const status = useRef(null);
  const revokePrompt = useRef(null);
  const revokeButtons = useRef(new Map());
  const previousRevokeId = useRef(null);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    (async () => {
      try {
        const id = await accountId();
        if (cancelled) return;
        const links = await readLinks(id);
        if (cancelled) return;
        setOwner(id);
        setAccesses(links);
      } catch {
        if (!cancelled) setError("We couldn’t load your partner links. Please try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (copiedId === null) return;
    const timer = setTimeout(() => setCopiedId(null), 2500);
    return () => clearTimeout(timer);
  }, [copiedId]);

  useEffect(() => {
    if (showForm) emailInput.current?.focus();
  }, [showForm]);

  useEffect(() => {
    if (notice || error) status.current?.focus();
  }, [notice, error]);

  useEffect(() => {
    if (revokeId) revokePrompt.current?.focus();
    else if (previousRevokeId.current) revokeButtons.current.get(previousRevokeId.current)?.focus();
    previousRevokeId.current = revokeId;
  }, [revokeId]);

  const togglePerm = (key) => {
    setSelectedPerms(prev => prev.includes(key) ? prev.filter(p => p !== key) : [...prev, key]);
  };

  const closeForm = () => {
    draft.current = null;
    setPartnerEmail("");
    setSelectedPerms(DEFAULT_PERMISSIONS);
    setShowForm(false);
  };

  const act = async (action, failure) => {
    if (busy || !owner) return;
    setBusy(true);
    setError("");
    setNotice("");
    setCopiedId(null);
    try {
      await action();
    } catch (err) {
      if (err instanceof AccountUnavailable) {
        setOwner(null);
        setAccesses([]);
        closeForm();
        setRevokeId(null);
        setError("We couldn’t verify your account. Please reload your partner links.");
      } else {
        setError(failure);
      }
    } finally {
      setBusy(false);
    }
  };

  const createAccess = () => act(async () => {
    const email = partnerEmail.trim();
    if (!email) return;
    await accountId(owner);
    if (!mounted.current) return;
    // A lost response may still have created the link. Recheck the same token on retry.
    let payload = draft.current;
    let saved;
    if (payload) {
      const matches = await readLinks(owner, { access_token: payload.access_token });
      if (matches.length > 1) throw new Error("Duplicate partner links");
      [saved] = matches;
    } else {
      payload = {
        owner_user_id: owner, partner_email: email, access_token: generateToken(),
        permissions: selectedPerms, is_active: true, created_at: new Date().toISOString(),
      };
      draft.current = payload;
    }
    if (!saved) {
      if (!mounted.current) return;
      const result = await withTimeout(base44.entities.PartnerAccess.create(payload), 6000, "Create link");
      if (result?.owner_user_id && result.owner_user_id !== owner) throw new AccountUnavailable();
      const matches = await readLinks(owner, { access_token: payload.access_token });
      if (matches.length !== 1 || (result?.id && result.id !== matches[0].id)) throw new Error("Link changed");
      [saved] = matches;
    }
    if (saved?.is_active !== true || saved.partner_email !== email ||
        !Array.isArray(saved.permissions) || saved.permissions.length !== selectedPerms.length ||
        !selectedPerms.every(key => saved.permissions.includes(key))) {
      throw new Error("Link unconfirmed");
    }
    setAccesses(previous => [...previous.filter(row => row.id !== saved.id), saved]);
    closeForm();
    setNotice("Partner link created. Copy it when you’re ready to share.");
  }, "We couldn’t confirm the new link. Try again to check whether it was created.");

  const deactivate = access => act(async () => {
    let link = await confirmedLink(owner, access);
    if (link.is_active === true) {
      if (!mounted.current) return;
      await withTimeout(base44.entities.PartnerAccess.update(link.id, { is_active: false }), 6000, "Revoke link");
      link = await confirmedLink(owner, access);
    }
    if (link.is_active !== false) throw new Error("Revocation unconfirmed");
    setAccesses(previous => previous.map(row => row.id === link.id ? link : row));
    setRevokeId(null);
    setNotice("Partner link revoked.");
  }, "We couldn’t confirm revocation. This link may still work. Please try again.");

  const copyLink = access => act(async () => {
    const link = await confirmedLink(owner, access);
    if (!mounted.current) return;
    if (link.is_active !== true || !link.access_token ||
        (link.expires_at && !(Date.parse(link.expires_at) > Date.now()))) {
      throw new Error("Link unavailable");
    }
    await navigator.clipboard.writeText(`${window.location.origin}/PartnerView?token=${encodeURIComponent(link.access_token)}`);
    setCopiedId(link.id);
  }, "We couldn’t copy this link. Please try again.");

  const card = { background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 20, padding: 20, marginBottom: 12, boxShadow: CLEAN_SHADOW };
  const sLabel = { fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.12em", color: C.slate };

  return (
    <div className="fw-clean fw-partner min-h-screen pb-32" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS}{`
        #main-content > .fw-partner { background-image: none !important; }
        .fw-partner :is(button, input, label) { min-height: 44px; }
        .fw-partner :is(button, input):focus-visible { outline: 2px solid ${C.ink}; outline-offset: 3px; }
        .fw-partner button:disabled { opacity: .6; }
        .fw-partner .partner-action {
          display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          border-radius: 24px; padding: 8px 16px; font-size: 14px; font-weight: 600;
          color: ${C.ink}; background: ${C.surface}; border: 1px solid ${C.slate};
        }
        .fw-partner .partner-primary { color: ${C.surface}; background: ${C.ink}; }
        .fw-partner .partner-revoke { color: ${C.crimson}; border-color: ${C.crimson}; }
      `}</style>
      <div className="max-w-2xl mx-auto px-4">
        <header className="flex items-center gap-3 pt-10 pb-6">
          <button onClick={() => window.history.back()} aria-label="Back"
            className="w-11 shrink-0 rounded-full grid place-items-center" style={{ background: C.surface }}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <div>
            <p style={sLabel}>Settings</p>
            <h1 className="fw-display">Partner</h1>
            <h2 className="fw-heading">Partner access</h2>
            <p style={{ color: C.slate }}>Share a read-only view with someone you trust</p>
          </div>
        </header>

        <section style={card} className="flex items-start gap-3">
          <Users size={20} className="shrink-0 mt-1" aria-hidden="true" />
          <div>
            <h3 className="font-semibold">What partners can see</h3>
            <p style={{ color: C.slate }}>
              Only what you choose. Your symptoms, journal entries and sexual health data stay private.
            </p>
          </div>
        </section>

        {error && <p ref={status} tabIndex={-1} role="alert" style={{ color: C.crimson }} className="mb-4">{error}</p>}
        {notice && <p ref={status} tabIndex={-1} role="status" className="mb-4">{notice}</p>}
        {loading ? (
          <p role="status" className="flex items-center gap-2">
            <Loader2 className="motion-safe:animate-spin" size={18} aria-hidden="true" />
            Loading your partner links…
          </p>
        ) : !owner ? (
          <button className="partner-action partner-primary w-full" onClick={() => {
            setError("");
            setLoading(true);
            setAttempt(previous => previous + 1);
          }}>Try again</button>
        ) : (
          <>
            {showForm ? (
              <form style={card} onSubmit={event => {
                event.preventDefault();
                createAccess();
              }}>
                <h3 className="font-semibold mb-3">New partner link</h3>
                <label htmlFor="partner-email" className="block">Partner’s email (for your reference)</label>
                <input
                  id="partner-email" type="email" required autoComplete="off" ref={emailInput}
                  value={partnerEmail} onChange={event => setPartnerEmail(event.target.value)}
                  disabled={busy || !!draft.current}
                  className="w-full rounded-xl p-3 mb-4"
                  style={{ fontSize: 16, color: C.ink, background: C.sunk, border: `1px solid ${C.slate}` }}
                />
                <fieldset disabled={busy || !!draft.current} className="min-w-0 space-y-2 mb-5">
                  <legend style={sLabel}>What to share</legend>
                  {PERMISSIONS.map(permission => (
                    <label key={permission.key} className="flex items-center gap-3 rounded-xl px-3 py-2"
                      style={{ background: C.sunk }}>
                      <input type="checkbox" className="w-5 shrink-0" style={{ accentColor: C.ink }}
                        checked={selectedPerms.includes(permission.key)} onChange={() => togglePerm(permission.key)} />
                      <span>
                        <strong className="block">{permission.label}</strong>
                        <span style={{ color: C.slate }}>{permission.desc}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="partner-action flex-1" disabled={busy} onClick={() => {
                    closeForm();
                    setError("");
                    requestAnimationFrame(() => createButton.current?.focus());
                  }}>Cancel</button>
                  <button className="partner-action partner-primary flex-1" disabled={busy || !partnerEmail.trim()}>
                    {busy ? "Creating…" : draft.current ? "Try again" : "Create link"}
                  </button>
                </div>
              </form>
            ) : (
              <button ref={createButton} disabled={busy} className="partner-action partner-primary w-full mb-4"
                onClick={() => {
                  setError("");
                  setNotice("");
                  setRevokeId(null);
                  setShowForm(true);
                }}>
                <Plus size={18} aria-hidden="true" /> Create partner link
              </button>
            )}

            {accesses.length > 0 && (
              <section>
                <h3 style={sLabel} className="mb-3">Your partner links</h3>
                {accesses.map(access => (
                  <article key={access.id} style={card}>
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <h4 className="font-semibold break-words">{access.partner_email || "Unnamed partner"}</h4>
                        <div className="flex flex-wrap gap-1 mt-2">
                          {PERMISSIONS.filter(p => access.permissions?.includes(p.key)).map(p => (
                            <span key={p.key} className="rounded-full px-2 py-1 text-sm" style={{ background: C.sunk }}>
                              {p.label}
                            </span>
                          ))}
                        </div>
                        {access.last_accessed_at && (
                          <p className="text-sm mt-2" style={{ color: C.slate }}>
                            Last viewed: {new Date(access.last_accessed_at).toLocaleDateString("en-GB")}
                          </p>
                        )}
                      </div>
                      <span className="text-sm font-semibold shrink-0" style={{ color: C.slate }}>
                        {access.is_active === true ? "Active" : "Inactive"}
                      </span>
                    </div>
                    {access.is_active === true && (
                      <div className="mt-4">
                        {revokeId === access.id ? (
                          <>
                            <p ref={revokePrompt} tabIndex={-1} className="mb-3">Revoke this link? Anyone with it will lose access.</p>
                            <div className="flex flex-wrap gap-2">
                              <button className="partner-action" disabled={busy} onClick={() => {
                                setRevokeId(null);
                                setError("");
                              }}>Keep link</button>
                              <button className="partner-action partner-revoke" disabled={busy}
                                onClick={() => deactivate(access)}>
                                {busy ? "Revoking…" : "Confirm revoke"}
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <button disabled={busy || showForm} className="partner-action" onClick={() => copyLink(access)}>
                              {copiedId === access.id ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                              <span aria-live="polite">{copiedId === access.id ? "Copied!" : "Copy link"}</span>
                            </button>
                            <button disabled={busy || showForm} className="partner-action partner-revoke"
                              ref={button => {
                                if (button) revokeButtons.current.set(access.id, button);
                                else revokeButtons.current.delete(access.id);
                              }}
                              onClick={() => {
                                setError("");
                                setNotice("");
                                setRevokeId(access.id);
                              }}>
                              <Trash2 size={16} aria-hidden="true" /> Revoke
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </section>
            )}

            {accesses.length === 0 && !showForm && (
              <div className="text-center py-10 px-5">
                <Heart className="mx-auto mb-3" size={36} color={C.crimson} fill={C.crimson} aria-hidden="true" />
                <h3 className="font-semibold mb-2">No partner links yet</h3>
                <p style={{ color: C.slate }}>Share a read-only view with a partner, family member or friend who supports you.</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
