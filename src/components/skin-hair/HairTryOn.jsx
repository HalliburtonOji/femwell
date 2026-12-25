import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { C } from "@/components/brand/cleanTokens";
import { Card } from "@/components/brand/cleanKit";
import { checkPhotoConsent, safeUrl, TrackerAccountError, verifyOwner } from "./skinHairData";

const examples = {
  colour: "e.g. dark auburn",
  style: "e.g. loose waves",
  length: "e.g. shoulder length",
};

function PreviewForm({ owner, onAccountChange }) {
  const [photo, setPhoto] = useState("");
  const [type, setType] = useState("colour");
  const [description, setDescription] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState("");
  const reader = useRef(null);
  const active = useRef(true);
  const pending = useRef(false);
  const request = useRef(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      reader.current?.abort();
    };
  }, []);

  function choosePhoto(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    reader.current?.abort();
    setImage("");
    setError("");
    setPhoto("");
    setConfirmed(false);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setError("Choose a JPEG, PNG or WebP image up to 8 MB.");
      return;
    }
    const next = new FileReader();
    reader.current = next;
    next.onload = () => {
      if (active.current && reader.current === next && typeof next.result === "string") setPhoto(next.result);
    };
    next.onerror = () => {
      if (active.current && reader.current === next) setError("We couldn’t open that photo. Choose another.");
    };
    next.readAsDataURL(file);
  }

  async function generate() {
    if (!confirmed || !photo || !description.trim() || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!await checkPhotoConsent(owner)) {
        if (active.current) setError("Allow AI processing in Privacy settings before using try-on.");
        return;
      }
      if (!active.current) return;
      // Only the explicit Generate button sends a picture. A timeout keeps this
      // request available for a retry instead of starting another generation.
      if (!request.current) {
        const prompt = "Portrait photo of this exact person with " + description.trim() +
          " hair " + type + ". Same face, skin tone and expression. Photorealistic natural lighting.";
        request.current = base44.integrations.Core.GenerateImage({ prompt, existing_image_urls: [photo] });
        request.current.catch(() => { request.current = null; });
      }
      const result = await withTimeout(request.current, 45000, "Hairstyle preview");
      await verifyOwner(owner);
      if (!active.current) return;
      const url = safeUrl(result?.url);
      if (!url) {
        request.current = null;
        throw new Error("Missing image");
      }
      setImage(url);
      request.current = null;
    } catch (error) {
      if (!active.current) return;
      if (error instanceof TrackerAccountError) {
        onAccountChange();
        return;
      }
      if (active.current) setError("We couldn’t confirm the preview. Try again.");
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  return (
    <>
      <Dialog.Close className="absolute right-3 top-3 grid place-items-center" aria-label="Close">
        <X size={20} aria-hidden />
      </Dialog.Close>
      <Dialog.Title className="text-xl pr-12 mb-3">Hairstyle try-on</Dialog.Title>
      <Dialog.Description className="text-sm mb-4" style={{ color: C.slate }}>
        Pick a photo for a local preview. Generate sends the photo and description to the AI image service.
      </Dialog.Description>
      <fieldset className="min-w-0 space-y-3" disabled={busy || !!request.current}>
        <label>Your photo
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="user" onChange={choosePhoto} />
        </label>
        {photo && <img className="max-h-52 w-full object-contain rounded-xl" alt="Your photo" src={photo} />}
        <div role="group" aria-label="What to change" className="flex flex-wrap gap-2">
          {Object.keys(examples).map(name => <button key={name} type="button" className="skin-action capitalize"
            aria-pressed={name === type} onClick={() => { setType(name); setImage(""); }}>{name}</button>)}
        </div>
        <label>Describe the change
          <input placeholder={examples[type]} maxLength={160} value={description}
            onChange={event => { setDescription(event.target.value); setImage(""); }} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          I agree to send this photo for my hairstyle preview.
        </label>
      </fieldset>
      {error && <p role="alert" className="mt-3 text-sm">{error}</p>}
      {image ? (
        <div className="mt-4 space-y-3">
          <img className="w-full max-h-80 object-contain rounded-2xl" alt="Your new look" src={image} referrerPolicy="no-referrer" />
          <div className="flex flex-wrap gap-2">
            <a className="skin-action skin-primary" target="_blank" rel="noopener noreferrer" href={image}>Open image to save</a>
            <button type="button" className="skin-action" onClick={() => {
              setImage(""); setDescription(""); setConfirmed(false);
            }}>Try again</button>
          </div>
        </div>
      ) : (
        <button type="button" className="skin-action skin-primary w-full mt-4"
          disabled={busy || !confirmed || !photo || !description.trim()} onClick={generate}>
          {busy ? "Generating…" : error ? "Retry preview" : "Generate"}
        </button>
      )}
    </>
  );
}

export default function HairTryOn({ owner, onAccountChange }) {
  return (
    <Dialog.Root>
      <Card style={{ padding: 16 }}>
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-lg">Hairstyle try-on</h2>
            <p className="text-sm" style={{ color: C.slate }}>See a different colour, style or length.</p>
          </div>
          <Dialog.Trigger className="skin-action skin-primary shrink-0 ml-auto">Try it</Dialog.Trigger>
        </div>
      </Card>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40" style={{ zIndex: 10049 }} />
        <Dialog.Content className="fw-clean fw-skin-hair fw-sheet-safe fixed bottom-0 inset-x-0 mx-auto max-w-lg rounded-t-3xl overflow-y-auto p-5"
          style={{ background: C.surface, color: C.ink, maxHeight: "87dvh", zIndex: 10050 }}>
          <PreviewForm owner={owner} onAccountChange={onAccountChange} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
