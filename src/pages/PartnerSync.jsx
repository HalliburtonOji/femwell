import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { Calendar, ChevronLeft, Copy, Eye, Moon, Share2, Sparkles, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { computeCycleDay } from "@/hooks/useCycleDay";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import PartnerPreviewBody from "@/components/partner/PartnerPreviewBody";
import {
  confirmedChoices, readCheckin, readOwnerProfile, sameSharing,
} from "@/components/partner/partnerPreview";

const choices = [
  { key: "show_mood_energy", Icon: Moon, label: "How I’m feeling", detail: "Today’s mood and energy, in words." },
  { key: "show_phase", Icon: Calendar, label: "My cycle phase", detail: "Your current phase or life stage." },
  { key: "show_tips", Icon: Sparkles, label: "Support tips", detail: "Ideas for how your partner could help." },
];

const card = {
  background: C.surface, border: "1px solid " + C.hair, borderRadius: 20,
  padding: 18, boxShadow: CLEAN_SHADOW,
};
const button = "flex items-center gap-2 justify-center rounded-full min-h-11 px-4 py-2 font-semibold";
const primary = { background: C.ink, color: C.surface };
const secondary = { background: C.surface, color: C.ink, border: "1px solid " + C.slate };

export default function PartnerSync() {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const owner = isAuthenticated && user?.id;
  return (
    <div className="fw-clean min-h-screen pb-32" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS}{`
        #main-content > .fw-clean { background-image: none !important }
        .fw-clean :is(a, button):focus-visible { outline: 2px solid ${C.ink}; outline-offset: 3px }
        .fw-clean button:disabled { opacity: .65 }
      `}</style>
      <div className="max-w-xl mx-auto px-4 pt-10 space-y-5">
        <header>
          <button className="flex items-center gap-1 min-h-11" onClick={() =>
            location.key === "default" ? navigate("/Profile") : navigate(-1)
          }><ChevronLeft size={18} aria-hidden="true" /> Back</button>
          <h1 className="fw-display mt-3">Partner Sync</h1>
        </header>
        {owner ? <Sharing key={owner} owner={owner} /> : <p role="status">Sign in to see your partner settings.</p>}
        <Link to="/PartnerSettings" className={button} style={primary}>Manage partner links</Link>
      </div>
    </div>
  );
}

function Sharing({ owner }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const pending = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    readOwnerProfile(owner).then(row => {
      if (active) setProfile(row);
    }).catch(() => {
      if (active) setError("We couldn’t verify your partner settings.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; mounted.current = false; };
  }, [owner, attempt]);

  function retry() {
    setError("");
    setLoading(true);
    setAttempt(n => n + 1);
  }

  // A link can change elsewhere while this screen is open. Recheck it before
  // every action and only publish a change after reading the saved row back.
  async function act(action, failure) {
    if (pending.current || !profile) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const current = await readOwnerProfile(owner);
      if (!mounted.current) return;
      if (!sameSharing(profile, current)) throw new Error("Link changed");
      await action(current);
    } catch {
      if (mounted.current) {
        setProfile(null);
        setError(failure);
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function change(key, value) {
    act(async current => {
      const settings = { ...current.partner_sharing_settings, [key]: value };
      const expected = { ...current, partner_sharing_settings: settings };
      const saved = await withTimeout(base44.entities.UserProfile.update(current.id, { partner_sharing_settings: settings }));
      if (!mounted.current) return;
      if (!saved || saved.error || saved.success === false || !sameSharing(expected, saved)) {
        throw new Error("Missing receipt");
      }
      const confirmed = await readOwnerProfile(owner);
      if (!sameSharing(expected, confirmed)) throw new Error("Unconfirmed choices");
      if (mounted.current) {
        setProfile(confirmed);
        setNotice("Sharing choices saved.");
      }
    }, "We couldn’t confirm the change. Check your sharing choices again.");
  }

  function openPreview() {
    act(async current => {
      const checkin = await readCheckin(current);
      if (!mounted.current) return;
      const verified = await readOwnerProfile(owner);
      if (!sameSharing(current, verified)) throw new Error("Link changed");
      const settings = verified.partner_sharing_settings;
      const lifeStage = ["perimenopause", "menopause", "post-menopause"].includes(verified.life_stage);
      const phase = settings.show_phase ? (lifeStage ? verified.life_stage : computeCycleDay(verified).phase) : null;
      if (mounted.current) setPreview({
        settings, phase,
        mood: checkin?.mood_score ?? checkin?.mood,
        energy: checkin?.energy ?? checkin?.energy_level,
      });
    }, "We couldn’t open the preview. Check your partner settings again.");
  }

  function send(share) {
    act(async current => {
      if (!confirmedChoices(current)) throw new Error("Unconfirmed choices");
      const url = window.location.origin + "/partner?code=" + current.partner_share_code;
      try {
        if (share && navigator.share) {
          await navigator.share({ title: "FemWell partner view", url });
        } else {
          await navigator.clipboard.writeText(url);
          if (mounted.current) setNotice("Link copied.");
        }
      } catch (err) {
        if (mounted.current && err?.name !== "AbortError") {
          setError("We couldn’t share the link. Try copying it again.");
        }
      }
    }, "We couldn’t verify this link. Check your partner settings again.");
  }

  if (loading) return <p role="status">Checking your partner settings…</p>;
  if (!profile && error) return (
    <div className="space-y-3">
      <p role="alert">{error}</p>
      <button className={button} style={secondary} onClick={retry}>Try again</button>
    </div>
  );
  if (!profile) return (
    <section style={card}>
      <h2 className="fw-heading">Share what you choose</h2>
      <p className="mt-2" style={{ color: C.slate }}>
        You can create a read-only link for someone you trust in Partner settings.
      </p>
    </section>
  );

  const settings = profile.partner_sharing_settings || {};
  const ready = confirmedChoices(profile);
  const url = window.location.origin + "/partner?code=" + profile.partner_share_code;
  return (
    <>
      <section style={card}>
        <h2 className="fw-heading">What you’re sharing</h2>
        <p className="my-3" style={{ color: C.slate }}>
          {ready ? "Choose what appears in your existing partner link." : "Confirm each choice before sharing this link."}
        </p>
        <fieldset disabled={busy} className="space-y-3 min-w-0">
          {choices.map(({ key, Icon, label, detail }) => (
            <div key={key} className="border-t pt-3" style={{ borderColor: C.hair }}>
              <div className="flex gap-3 items-center">
                <Icon size={18} className="shrink-0" color={C.crimson} aria-hidden="true" />
                <div className="flex-1">
                  <p className="font-semibold">{label}</p>
                  <p className="text-sm" style={{ color: C.slate }}>{detail}</p>
                </div>
                {typeof settings[key] === "boolean" && (
                  <button type="button" role="switch" aria-label={label} aria-checked={settings[key]}
                    onClick={() => change(key, !settings[key])} className={button}
                    style={settings[key] ? primary : secondary}>{settings[key] ? "On" : "Off"}</button>
                )}
              </div>
              {typeof settings[key] !== "boolean" && (
                <div className="flex gap-2 mt-2">
                  <button className={button} style={secondary} aria-label={"Hide " + label}
                    onClick={() => change(key, false)}>Hide</button>
                  <button className={button} style={secondary} aria-label={"Show " + label}
                    onClick={() => change(key, true)}>Show</button>
                </div>
              )}
            </div>
          ))}
        </fieldset>
      </section>
      {busy && <p role="status">Checking your choices…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {ready && (
        <section className="space-y-3" style={card}>
          <h2 className="fw-heading">Your partner link</h2>
          <p className="text-sm break-all" style={{ color: C.slate }}>{url}</p>
          <Dialog.Root open={!!preview} onOpenChange={open => { if (!open) setPreview(null); }}>
            <Dialog.Trigger asChild>
              <button className={button + " w-full"} style={secondary} disabled={busy}
                onClick={event => { event.preventDefault(); openPreview(); }}>
                <Eye size={18} aria-hidden="true" /> Preview partner view
              </button>
            </Dialog.Trigger>
            {preview && (
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-[250] bg-black/30" />
                <Dialog.Content aria-describedby={undefined} className="fw-clean fixed inset-0 z-[251] overflow-y-auto"
                  style={{ ...CLEAN_BG, paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
                  <div className="mx-auto max-w-xl">
                    <header className="flex items-center justify-between p-4">
                      <Dialog.Title className="fw-heading">Preview</Dialog.Title>
                      <Dialog.Close aria-label="Close preview" className="grid place-items-center rounded-full w-11 h-11"
                        style={secondary}><X size={18} aria-hidden="true" /></Dialog.Close>
                    </header>
                    <PartnerPreviewBody {...preview} />
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            )}
          </Dialog.Root>
          <div className="flex flex-wrap gap-2">
            <button className={button + " flex-1"} style={secondary} disabled={busy} onClick={() => send(false)}>
              <Copy size={17} aria-hidden="true" /> Copy link
            </button>
            <button className={button + " flex-1"} style={primary} disabled={busy} onClick={() => send(true)}>
              <Share2 size={17} aria-hidden="true" /> Share
            </button>
          </div>
        </section>
      )}
    </>
  );
}
