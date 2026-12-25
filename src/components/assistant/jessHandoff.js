import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

const text = value => typeof value === "string" ? value.trim() : "";

// A launch belongs to the person who opened it. Verify the current session
// before giving either the panel or its agent any conversation text.
export async function resolveJessHandoff(ownerId, detail = {}) {
  if (!text(ownerId) || (detail?.ownerId !== undefined && detail.ownerId !== ownerId)) {
    throw new Error("Jess account unavailable");
  }
  const account = await withTimeout(base44.auth.me({ fresh: true }), 5000, "Jess account");
  if (account?.id !== ownerId || account.error || account.success === false || account.ok === false) throw new Error("Jess account changed");

  const initialView = ["voice", "history", "settings"].includes(detail?.initialView) ? detail.initialView : null;
  const initialPrompt = initialView ? null : text(detail?.prompt) || text(detail?.initialPrompt) || null;
  const context = text(detail?.context);
  const sky = text(detail?.seed);
  const draft = text(detail?.initialDraft) ||
    (context ? `Can we talk about “${context}”?` : "") ||
    (sky ? `Help me think about this sky reading: ${sky}` : "");
  return { expectedOwnerId: ownerId, initialPrompt, initialDraft: initialPrompt ? null : draft || null, initialView };
}

// Navigation must never send a question or import a previous account's
// session. Only a labelled, owner-bound handoff may populate the composer.
export function jessRouteDraft(ownerId, state) {
  const handoff = state?.jessHandoff;
  if (!text(ownerId) || handoff?.ownerId !== ownerId) return null;
  const initialDraft = text(handoff.initialDraft);
  const initialView = ["voice", "history", "settings"].includes(handoff.initialView) ? handoff.initialView : null;
  return initialDraft || initialView ? { ownerId, initialDraft, initialView } : null;
}
