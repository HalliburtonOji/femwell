import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Heart } from "lucide-react";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import PartnerPreviewBody from "@/components/partner/PartnerPreviewBody";
import { readPublicPreview, validCode } from "@/components/partner/partnerPreview";

// Public legacy links are independent of the token-based PartnerView.
// Never let a previous link's snapshot survive a change in the URL.
export default function Partner() {
  const { search } = useLocation();
  const codes = new URLSearchParams(search).getAll("code");
  const code = codes.length === 1 ? codes[0].trim().toUpperCase() : "";
  return (
    <main className="fw-clean min-h-screen px-4 py-8" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS}</style>
      <header className="text-center">
        <Heart className="mx-auto" size={22} color={C.crimson} aria-hidden="true" />
        <h1 className="fw-display">Partner</h1>
      </header>
      {validCode(code) ? <SharedView key={code} code={code} /> : (
        <p className="max-w-sm mx-auto mt-4 text-center" role="alert">
          This link needs a valid code. Ask the sender for a fresh partner link.
        </p>
      )}
    </main>
  );
}

function SharedView({ code }) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const preview = await readPublicPreview(code);
        if (active) setSnapshot(preview);
      } catch {
        if (active) setError(true);
      }
    }
    load();
    return () => { active = false; };
  }, [code, attempt]);

  if (error) return (
    <div className="max-w-sm mx-auto text-center mt-5">
      <p role="alert">We couldn’t open this link. Try again or ask the sender for a fresh partner link.</p>
      <button className="rounded-full mt-4 px-5 min-h-11" style={{ background: C.ink, color: C.surface }}
        onClick={() => { setError(false); setAttempt(n => n + 1); }}>Try again</button>
    </div>
  );
  return snapshot ? <PartnerPreviewBody {...snapshot} /> : (
    <p className="text-center mt-4" role="status">Checking this link…</p>
  );
}
