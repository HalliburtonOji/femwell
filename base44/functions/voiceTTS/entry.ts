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

function recording(value: unknown) {
  if (typeof value !== 'string') return null;
  if (/^data:audio\/(mpeg|mp3|wav|ogg|mp4);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

Deno.serve(async (req: Request) => {
  try {
    const client = createClientFromRequest(req);
    const body = await req.json().catch(() => null);
    const { user_id, voice_script_key, dynamic_text, voice_profile_key } = body || {};
    if (!await ownsRequest(client, user_id)) return denied();
    const scriptRequest = typeof voice_script_key === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(voice_script_key);
    const dynamicRequest = typeof dynamic_text === 'string' && !!dynamic_text.trim();
    if (scriptRequest === dynamicRequest || (voice_script_key != null && !scriptRequest) ||
        (dynamic_text != null && !dynamicRequest)) return Response.json({ error: 'Invalid audio request' }, { status: 400 });

    const cue = ['cue_inhale', 'cue_hold', 'cue_exhale', 'cue_finish'].includes(voice_script_key);
    const item = body.content_key || body.content_id ? await readItem(client, body) : null;
    if (!item && (!cue || body.content_id || body.content_key)) return denied();
    let text = dynamic_text;
    let profileKey = voice_profile_key;
    if (scriptRequest) {
      if (!cue && item.voice_script_key !== voice_script_key && item.audio_file_url !== 'script://' + voice_script_key) {
        return denied();
      }
      const scripts = await withTimeout(client.entities.VoiceScripts.filter(
        { voice_script_key }, '-created_date', 2,
      ), 5000, 'script');
      const script = scripts?.[0];
      if (!available(scripts, user_id) || script.voice_script_key !== voice_script_key) {
        return Response.json({ error: 'Script unavailable.' }, { status: 404 });
      }
      if (script.audio_data) {
        const audio_data_url = recording(script.audio_data);
        if (!audio_data_url) throw new Error('Invalid recording');
        if (!await ownsRequest(client, user_id)) return denied();
        return Response.json({ audio_data_url, cached: true, voice_script_key });
      }
      text = script.text;
      profileKey = script.voice_profile_key || profileKey;
    }
    if (typeof text !== 'string' || !text.trim() || text.length > 4096) {
      return Response.json({ error: 'Invalid audio text' }, { status: 400 });
    }

    let speed = 0.9;
    if (profileKey) {
      if (typeof profileKey !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(profileKey)) return denied();
      const profiles = await withTimeout(client.entities.VoiceProfiles.filter(
        { profile_key: profileKey }, '-created_date', 2,
      ), 5000, 'voice profile');
      if (!Array.isArray(profiles) || profiles.length > 1) throw new Error('Invalid voice profile');
      if (profiles.length) {
        const profile = profiles[0];
        if (!available(profiles, user_id) || profile.profile_key !== profileKey) throw new Error('Invalid voice profile');
        if (Number.isFinite(profile.speed)) speed = Math.min(Math.max(profile.speed, 0.25), 4);
      }
    }

    if (!await hasConsent(client, user_id)) return denied();
    const buffer = await speak(text, speed);
    if (!await hasConsent(client, user_id)) return denied();
    return Response.json({ audio_data_url: audioUrl(buffer), cached: false, voice_script_key }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json({ error: 'Audio unavailable.' }, { status: 502 });
  }
});
