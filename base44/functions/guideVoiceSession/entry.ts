import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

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

Deno.serve(async (req: Request) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => null);
    const { user_id, instructions, voice = 'shimmer', turn_detection_mode = 'server_vad' } = body || {};
    if (!await hasConsent(base44, user_id)) return denied();
    if ((instructions != null && (typeof instructions !== 'string' || instructions.length > 8000)) ||
        !['shimmer', 'alloy', 'nova', 'echo'].includes(voice) ||
        !['semantic', 'server_vad'].includes(turn_detection_mode)) {
      return Response.json({ error: 'Invalid voice settings' }, { status: 400 });
    }

    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) return Response.json({ error: 'Voice not configured.' }, { status: 503 });
    const sessionRes = await withTimeout(fetch('https://api.openai.com/v1/realtime/sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o-realtime-preview-2024-12-17',
        voice,
        instructions: instructions || 'You are a warm, intelligent, action-oriented wellness guide.',
        modalities: ['text', 'audio'],
        input_audio_transcription: { model: 'whisper-1' },
        turn_detection: {
          type: 'server_vad',
          threshold: 0.5,
          prefix_padding_ms: 300,
          silence_duration_ms: turn_detection_mode === 'semantic' ? 1200 : 700,
        },
      }),
      signal: AbortSignal.timeout(8000),
    }), 8000, 'fetch');
    if (!sessionRes.ok) throw new Error('Voice unavailable');
    const session = await withTimeout(sessionRes.json(), 3000, 'voice session');
    if (typeof session?.client_secret?.value !== 'string' || !session.client_secret.value.trim() ||
        typeof session.id !== 'string' || !session.id.trim() || session.error) throw new Error('Invalid session');
    if (!await hasConsent(base44, user_id)) return denied();
    return Response.json({
      user_id,
      client_secret: { value: session.client_secret.value, expires_at: session.client_secret.expires_at },
      session_id: session.id,
      expires_at: session.expires_at,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ error: 'Could not start voice session. Please try again.' }, { status: 502 });
  }
});
