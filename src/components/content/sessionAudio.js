import { base44 } from "@/api/base44Client";
import { requireAiConsent } from "@/utils/aiConsent";
import { withTimeout } from "@/utils/safeEntity";

export async function verifySessionOwner(ownerId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!ownerId || account?.id !== ownerId || account.error || account.ok === false || account.success === false) {
    throw new Error("Account changed");
  }
}

export function audioSource(value) {
  if (typeof value !== "string") return null;
  if (/^data:audio\/(mpeg|mp3|wav|ogg|mp4);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export async function resolveSessionAudio(item, ownerId, active) {
  const raw = item?.audio_file_url;
  const script = raw?.startsWith?.("script://") ? raw.slice(9) : !raw ? item?.voice_script_key : null;
  if (script) {
    if (!/^[a-zA-Z0-9_-]{1,160}$/.test(script)) throw new Error("Invalid recording");
    await requireAiConsent(ownerId, active);
    const response = await withTimeout(base44.functions.invoke("voiceTTS", {
      user_id: ownerId, content_id: item.id, voice_script_key: script, content_key: item.content_key || "",
    }), 15000, "Spoken guidance");
    const result = response?.data ?? response;
    if (!active() || result?.error || result?.success === false || result?.ok === false ||
        (result?.voice_script_key && result.voice_script_key !== script)) throw new Error("Voice unavailable");
    const url = audioSource(result?.audio_data_url);
    if (!url) throw new Error("Invalid recording");
    await requireAiConsent(ownerId, active);
    if (!active()) throw new Error("Session ended");
    return url;
  }
  const url = audioSource(raw);
  if (!url) throw new Error("Invalid recording");
  if (item.localVoiceOwner) {
    if (item.localVoiceOwner !== ownerId) throw new Error("Account changed");
    await requireAiConsent(ownerId, active);
  } else await verifySessionOwner(ownerId);
  if (!active()) throw new Error("Session ended");
  return url;
}
