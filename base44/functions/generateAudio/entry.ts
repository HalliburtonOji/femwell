/* eslint-disable no-undef */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Timeout guard — an awaited platform/AI call that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const denied = () => Response.json({ error: 'Account or AI consent unavailable' }, { status: 403 });

async function ownsRequest(client: any, userId: unknown) {
  if (typeof userId !== 'string' || !userId.trim()) return false;
  const actor = await withTimeout(client.auth.me(), 4000, 'account').catch(() => null);
  return actor?.id === userId && !actor.error && !actor.failed && actor.ok !== false && actor.success !== false;
}

async function hasConsent(client: any, userId: string) {
  if (!await ownsRequest(client, userId)) return false;
  const rows = await withTimeout(client.asServiceRole.entities.UserProfile.filter(
    { user_id: userId }, '-updated_date', 100,
  ), 5000, 'consent').catch(() => null);
  return rows && !rows.error && !rows.partial && !rows.failed && rows.ok !== false && rows.success !== false &&
    Array.isArray(rows) && rows.length > 0 && rows.length < 100 &&
    rows.every(row => typeof row?.id === 'string' && row.id.trim() && row.user_id === userId &&
      row.consent_ai_processing === true && !row.error && !row.failed && row.ok !== false && row.success !== false) &&
    new Set(rows.map(row => row.id)).size === rows.length && await ownsRequest(client, userId);
}

function available(rows: any, owner: string) {
  if (!Array.isArray(rows) || rows.length !== 1 || rows.error || rows.partial || rows.failed ||
      rows.ok === false || rows.success === false) return false;
  const row = rows[0];
  if (typeof row?.id !== 'string' || !row.id.trim() || row.error || row.failed || row.partial ||
      row.ok === false || row.success === false || row.hidden || row.is_hidden || row.is_active === false ||
      row.deleted || row.is_deleted || row.archived || row.visibility === 'hidden' ||
      (row.status && !['PUBLISHED', 'ACTIVE'].includes(String(row.status).toUpperCase()))) return false;
  if ((row.user_id != null && row.user_id !== owner) || (row.owner_id != null && row.owner_id !== owner)) return false;
  return !(row.private || row.is_private || row.visibility === 'private') ||
    row.user_id === owner || row.owner_id === owner;
}

async function readItem(client: any, body: any) {
  const { content_key, content_id, user_id } = body;
  const query = content_id ? { id: content_id } : { content_key };
  if (!Object.values(query).every(value => typeof value === 'string' && value.trim())) return null;
  const rows = await withTimeout(client.entities.ContentItems.filter(query, '-created_date', 2), 5000, 'content');
  const item = rows?.[0];
  if (!available(rows, user_id) || (content_id && item.id !== content_id) ||
      (content_key && item.content_key !== content_key)) return null;
  const tier = item.access_tier || 'free';
  if (tier === 'free') return item;
  const plans = await withTimeout(client.entities.Entitlements.filter({ user_id }, '-updated_date', 2), 5000, 'access');
  if (!available(plans, user_id) || plans[0].user_id !== user_id) return null;
  const plan = plans[0].plan;
  return (tier === 'plus' && plan === 'plus') || (['plus', 'pro'].includes(tier) && plan === 'pro') ? item : null;
}

function audioUrl(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  if (!bytes.length || bytes.length > 16 * 1024 * 1024) throw new Error('Invalid audio');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return 'data:audio/mpeg;base64,' + btoa(binary);
}

async function speak(text: string, speed: number, voice = 'nova') {
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) throw new Error('Audio unavailable');
  const result = await withTimeout(fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'tts-1', input: text, voice, speed, response_format: 'mp3' }),
    signal: AbortSignal.timeout(12000),
  }), 12000, 'speech');
  if (!result.ok || !result.headers.get('content-type')?.startsWith('audio/')) throw new Error('Audio unavailable');
  return withTimeout(result.arrayBuffer(), 6000, 'audio');
}

Deno.serve(async (req: Request) => {
  try {
    const client = createClientFromRequest(req);
    const body = await req.json().catch(() => null);
    const { user_id, text, speed = 0.9, voice = 'nova', cacheKey } = body || {};
    if (!await ownsRequest(client, user_id)) return denied();
    if (typeof text !== 'string' || !text.trim() || text.length > 4096 ||
        !['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'].includes(voice) ||
        !Number.isFinite(speed) || speed < 0.25 || speed > 4 ||
        (cacheKey != null && (typeof cacheKey !== 'string' || cacheKey.length > 200))) {
      return Response.json({ error: 'Invalid audio request' }, { status: 400 });
    }
    if (!await readItem(client, body)) return denied();
    if (!await hasConsent(client, user_id)) return denied();
    const buffer = await speak(text, speed, voice);
    if (!await hasConsent(client, user_id)) return denied();
    // This is a private playback request. Only the editorial workflow publishes recordings.
    return Response.json({ audio_url: audioUrl(buffer), cache_key: cacheKey ?? null }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json({ error: 'Audio unavailable.' }, { status: 502 });
  }
});
