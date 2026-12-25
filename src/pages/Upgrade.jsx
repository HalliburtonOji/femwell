import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Check, X, Sparkles, Shield, Lock } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { withTimeout } from "@/utils/safeEntity";

const sLabel = { fontSize: 13, fontWeight: 600, color: C.ink };

const FEATURES = [
  { label: "Cycle tracking",       free: true,  plus: true  },
  { label: "All programs",         free: false, plus: true  },
  { label: "Condition tracks",     free: false, plus: true  },
  { label: "Unlimited AI coach",   free: false, plus: true  },
  { label: "Wearable data",        free: false, plus: true  },
  { label: "Lab tracker",          free: false, plus: true  },
  { label: "Doctor Export",        free: false, plus: true  },
  { label: "Partner mode",         free: false, plus: true  },
];

const TRUST = ["No ads", "Cancel anytime", "Your data never sold", "GDPR compliant"];

async function currentAccount() {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (typeof account?.id !== "string" || !account.id.trim()) throw new Error("Account unavailable");
  return account;
}

function Waitlist({ close }) {
  const [owner, setOwner] = useState(null);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const active = useRef(false);
  const pending = useRef(false);
  const done = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    if (status !== "loading") return;
    let cancelled = false;
    currentAccount().then(account => {
      if (cancelled) return;
      setOwner(account.id);
      setEmail(account.email || "");
      setStatus("ready");
    }).catch(() => {
      if (!cancelled) setStatus("unavailable");
    });
    return () => { cancelled = true; };
  }, [status]);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (status === "joined") done.current?.focus();
    if (status === "ready") input.current?.focus();
  }, [status]);

  const handleJoinWaitlist = async event => {
    event.preventDefault();
    if (!owner || !email.trim() || pending.current || status !== "ready") return;
    pending.current = true;
    setStatus("saving");
    setError("");
    const body = email.trim();
    try {
      const account = await currentAccount();
      if (!active.current) return;
      if (account.id !== owner) throw new Error("Account changed");
      const saved = await withTimeout(base44.entities.NotificationLog.create({
        user_id: owner,
        notification_type: "waitlist",
        body,
        created_at: new Date().toISOString(),
      })).catch(() => null);
      if (!active.current) return;
      const verified = await currentAccount();
      if (!active.current) return;
      if (verified.id !== owner) throw new Error("Account changed");
      if (typeof saved?.id !== "string" || !saved.id.trim() || saved.user_id !== owner ||
          saved.notification_type !== "waitlist" || saved.body !== body || saved.error || saved.success === false) {
        setError("We couldn’t confirm your place. Please try again.");
        setStatus("ready");
        return;
      }
      setStatus("joined");
    } catch {
      if (active.current) {
        setEmail("");
        setOwner(null);
        setStatus("unavailable");
      }
    } finally {
      pending.current = false;
    }
  };

  const joined = status === "joined";
  const saving = status === "saving";
  const buttonStyle = { background: C.ink, color: C.surface, minHeight: 48, borderRadius: 12, fontSize: 16, fontWeight: 600 };
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
      <Dialog.Content className="fw-clean fw-sheet-safe fixed inset-x-0 bottom-0 z-[61] mx-auto max-w-lg overflow-y-auto rounded-t-3xl px-6 pt-6 text-center"
        style={{ background: C.surface, color: C.ink, maxHeight: "95dvh", boxShadow: CLEAN_SHADOW }}>
        <Dialog.Close aria-label="Close" className="absolute right-3 top-3 grid h-11 w-11 place-items-center">
          <X size={20} />
        </Dialog.Close>
        <Sparkles className="mx-auto mb-4" color={C.crimson} aria-hidden="true" />
        <Dialog.Title style={{ fontSize: 22 }}>{joined ? "You're on the list!" : "Plus is launching soon"}</Dialog.Title>
        <Dialog.Description className="my-4" style={{ color: C.slate, fontSize: 16, lineHeight: 1.5 }}>
          {joined ? "We'll notify you the moment Plus launches." : "Join the waitlist and we'll notify you first."} Early members get a special discount.
        </Dialog.Description>
        {joined ? (
          <button ref={done} className="w-full" style={buttonStyle} onClick={close}>Done</button>
        ) : status === "unavailable" ? (
          <>
            <p role="alert" className="mb-4">We couldn’t confirm your account or your place. Please try again.</p>
            <button className="w-full" style={buttonStyle} onClick={() => setStatus("loading")}>Try again</button>
          </>
        ) : status === "loading" ? (
          <p role="status">Checking your account…</p>
        ) : (
          <form onSubmit={handleJoinWaitlist} className="text-left">
            <label htmlFor="waitlist-email">Email address</label>
            <input ref={input} id="waitlist-email" type="email" autoComplete="email" required readOnly={saving}
              value={email} onChange={event => { setEmail(event.target.value); setError(""); }}
              placeholder="Your email address" className="my-3 w-full rounded-xl px-4 py-3 text-base"
              style={{ border: `1px solid ${C.slate}`, background: C.sunk, color: C.ink }}
            />
            {error && <p className="mb-3" role="alert" style={{ color: C.crimson }}>{error}</p>}
            <button type="submit" className="w-full disabled:opacity-60" style={buttonStyle} disabled={!email.trim() || saving}>
              {saving ? "Joining…" : "Join waitlist"}
            </button>
          </form>
        )}
      </Dialog.Content>
    </Dialog.Portal>
  );
}

export default function Upgrade() {
  const [showModal, setShowModal] = useState(false);
  const navigate = useNavigate();
  const { search } = useLocation();
  const returnTo = new URLSearchParams(search).get("return_to");
  const back = () => {
    if (/^\/(ProgramsHub|ProgramsHubClassic|ProgramDetail|ProgramDay)(?:[?#]|$)/.test(returnTo)) {
      navigate(returnTo, { replace: true });
    } else {
      window.history.back();
    }
  };

  return (
    <div className="fw-clean fw-sheet-safe min-h-screen" style={CLEAN_BG}>
      <style>{CLEAN_CSS + `.fw-clean button:focus-visible,.fw-clean input:focus-visible{outline:3px solid ${C.crimson};outline-offset:3px}`}</style>
      <div className="max-w-2xl mx-auto px-4">

        {/* Back */}
        <div className="pt-12 pb-6 flex items-center gap-3">
          <button aria-label="Back" onClick={back} className="w-11 h-11 rounded-full flex items-center justify-center" style={{ backgroundColor: C.surface, border: `1px solid ${C.hair}` }}>
            <ArrowLeft size={20} color={C.ink} />
          </button>
        </div>

        {/* Hero */}
        <div className="text-center mb-10">
          <div className="w-14 h-14 rounded-2xl mx-auto mb-5 flex items-center justify-center" style={{ backgroundColor: C.surface, border: `1px solid ${C.hair}` }}>
            <Sparkles className="w-6 h-6" style={{ color: C.crimson }} />
          </div>
          <h1 className="fw-display">FemWell Plus</h1>
          <p style={{ fontSize: 15, color: C.slate, marginTop: 8 }}>Unlock the full picture of your health.</p>
        </div>

        {/* Plan cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">

          {/* Free */}
          <div style={{ backgroundColor: C.surface, border: `1px solid ${C.hair}`, borderRadius: 20, padding: 20 }}>
            <p style={{ fontSize: 16, fontWeight: 700, color: C.ink, marginBottom: 4 }}>Free</p>
            <p style={{ fontSize: 15, color: C.slate, marginBottom: 16 }}>Always free</p>
            <ul className="space-y-2">
              {["Cycle tracking", "Basic check-in", "2 programs", "5 AI messages/month"].map(f => (
                <li key={f} className="flex items-center gap-2">
                  <Check style={{ width: 14, height: 14, color: C.ink, flexShrink: 0 }} />
                  <span style={{ fontSize: 15, color: C.slate, }}>{f}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Plus — highlighted */}
          <div style={{ backgroundColor: C.ink, border: `2px solid ${C.ink}`, borderRadius: 20, padding: 20, position: "relative" }}>
            <div style={{ position: "absolute", top: -10, left: "50%", transform: "translateX(-50%)", backgroundColor: C.crimson, color: "white", borderRadius: 9999, padding: "2px 12px", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>
              Most popular
            </div>
            <p style={{ fontSize: 16, fontWeight: 700, color: "white", marginBottom: 2 }}>Plus</p>
            <p style={{ fontSize: 16, fontWeight: 700, color: C.surface, marginBottom: 2 }}>£6.99/month</p>
            <p style={{ fontSize: 14, color: "rgba(255,255,255,0.8)", marginBottom: 16 }}>or £49.99/year</p>
            <ul className="space-y-2">
              {["Everything free", "All programs + condition tracks", "Unlimited AI coach", "Correlation insights", "Wearable data", "Lab tracker", "Doctor Export", "Partner mode"].map(f => (
                <li key={f} className="flex items-center gap-2">
                  <Check style={{ width: 14, height: 14, color: C.surface, flexShrink: 0 }} />
                  <span style={{ fontSize: 15, color: "rgba(255,255,255,0.85)", }}>{f}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Pro — coming soon */}
          <div style={{ backgroundColor: C.surface, border: `1px solid ${C.hair}`, borderRadius: 20, padding: 20 }}>
            <div className="flex items-center gap-2 mb-1">
              <p style={{ fontSize: 16, fontWeight: 700, color: C.ink, }}>Pro</p>
              <span style={{ fontSize: 12, fontWeight: 700, color: C.slate, backgroundColor: C.sunk, borderRadius: 9999, padding: "2px 8px", }}>COMING SOON</span>
            </div>
            <p style={{ fontSize: 15, color: C.slate, marginBottom: 16 }}>£12.99/month</p>
            <ul className="space-y-2">
              {["Everything Plus", "Priority support", "Early access features"].map(f => (
                <li key={f} className="flex items-center gap-2">
                  <Lock style={{ width: 13, height: 13, color: C.slate, flexShrink: 0 }} />
                  <span style={{ fontSize: 15, color: C.slate, }}>{f}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Main CTA */}
        <Dialog.Root open={showModal} onOpenChange={setShowModal}>
          <Dialog.Trigger
            style={{ width: "100%", padding: "16px", borderRadius: 16, backgroundColor: C.ink, color: C.surface, fontSize: 16, fontWeight: 600, marginBottom: 32, boxShadow: CLEAN_SHADOW }}
          >
            Join the Plus waitlist
          </Dialog.Trigger>
          {showModal && <Waitlist close={() => setShowModal(false)} />}
        </Dialog.Root>

        {/* Feature comparison */}
        <div style={{ backgroundColor: C.surface, border: `1px solid ${C.hair}`, borderRadius: 20, overflow: "hidden", marginBottom: 32 }}>
          <div style={{ padding: "14px 18px 10px", borderBottom: `1px solid ${C.hair}` }}>
            <p style={sLabel}>What's included in Plus</p>
          </div>
          {FEATURES.map((row, i) => (
            <div key={row.label} style={{ display: "flex", alignItems: "center", padding: "11px 18px", borderBottom: i < FEATURES.length - 1 ? `1px solid ${C.hair}` : "none", backgroundColor: i % 2 === 0 ? "transparent" : C.sunk }}>
              <span style={{ flex: 1, fontSize: 14, color: C.ink, }}>{row.label}</span>
              <div style={{ display: "flex", gap: 24 }}>
                <span style={{ width: 44, textAlign: "center" }}>
                  <span className="sr-only">Free {row.free ? "included" : "not included"}</span>
                  {row.free ? <Check style={{ width: 15, height: 15, color: C.ink, display: "inline" }} /> : <X style={{ width: 14, height: 14, color: C.slate, display: "inline" }} />}
                </span>
                <span style={{ width: 44, textAlign: "center" }}>
                  <span className="sr-only">Plus {row.plus ? "included" : "not included"}</span>
                  {row.plus ? <Check style={{ width: 15, height: 15, color: C.crimson, display: "inline" }} /> : <X style={{ width: 14, height: 14, color: C.slate, display: "inline" }} />}
                </span>
              </div>
            </div>
          ))}
          <div style={{ display: "flex", padding: "8px 18px 10px", justifyContent: "flex-end" }}>
            <div style={{ display: "flex", gap: 24 }}>
              <span style={{ width: 44, textAlign: "center", fontSize: 13, fontWeight: 600, color: C.slate, }}>Free</span>
              <span style={{ width: 44, textAlign: "center", fontSize: 13, fontWeight: 600, color: C.ink, }}>Plus</span>
            </div>
          </div>
        </div>

        {/* Trust signals */}
        <div className="flex flex-wrap justify-center gap-3 mb-10">
          {TRUST.map(t => (
            <div key={t} className="flex items-center gap-1.5" style={{ backgroundColor: C.surface, border: `1px solid ${C.hair}`, borderRadius: 9999, padding: "6px 14px" }}>
              <Shield style={{ width: 12, height: 12, color: C.ink }} />
              <span style={{ fontSize: 14, fontWeight: 600, color: C.ink, }}>{t}</span>
            </div>
          ))}
        </div>

      </div>

    </div>
  );
}
