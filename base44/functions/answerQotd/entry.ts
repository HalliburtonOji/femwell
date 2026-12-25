// answerQotd (Community M1) — renamed from postQotdResponse (Base44 sticky-failure re-register):
// One anonymous answer to the Question of the Day (1/day per author_hash). Crisis
// content routes to support, never posted. asServiceRole; only author_hash stored.
//
// Body: { user_id, author_hash, prompt_day, prompt_key, body }
// Returns: { ok, response } | { ok, already } | { intercept: true } | { error }

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Crisis check inlined (self-contained — no cross-file import, matching postEcho).
const CRISIS_PATTERNS = [
  /\bkill(ing)?\s+myself\b/i, /\bend(ing)?\s+(it|my life|things)\b/i,
  /\b(want|wanting|going)\s+to\s+die\b/i, /\bdon'?t\s+want\s+to\s+(be here|live|wake up|exist)\b/i,
  /\bno\s+(reason|point)\s+(to|in)\s+(living|going on|being here)\b/i, /\bsuicid(e|al)\b/i,
  /\bself[-\s]?harm(ing)?\b/i, /\bhurt(ing)?\s+myself\b/i, /\bcut(ting)?\s+myself\b/i,
  /\boverdos(e|ing)\b/i, /\bcan'?t\s+(go on|do this|cope)\s+(any\s*more|anymore)?\b/i,
  /\bbetter\s+off\s+without\s+me\b/i, /\bnothing\s+to\s+live\s+for\b/i,
  /\bhe\s+(hits|beats|hurts)\s+me\b/i, /\bnot\s+safe\s+(at home|here|with him|with her)\b/i,
];
function isCrisis(text: string): boolean { return CRISIS_PATTERNS.some((re) => re.test(text || '')); }

const MAX_LEN = 280;

// Timeout guard — an awaited platform read/write that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  const me = await withTimeout(base44.auth.me(), 4000, 'account').catch(() => null);
  if (typeof me?.id !== 'string' || !me.id.trim()) return Response.json({ error: 'Sign in required' }, { status: 401 });

  let p: any;
  try { p = await req.json(); } catch { return Response.json({ error: 'Bad JSON' }, { status: 400 }); }
  const { user_id, author_hash, prompt_day, prompt_key, body } = p || {};
  if (me.id !== user_id) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  // The client sends a device-derived identifier, never the device secret.
  // It identifies an anonymous thread. Only the session authenticates the user.
  if (typeof author_hash !== 'string' || !/^[0-9a-f]{64}$/.test(author_hash)) {
    return Response.json({ error: 'Invalid author' }, { status: 400 });
  }
  const day = typeof prompt_day === 'string' ? new Date(prompt_day + 'T00:00:00Z') : null;
  if (!day || !Number.isFinite(day.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(prompt_day) ||
      day.toISOString().slice(0, 10) !== prompt_day) {
    return Response.json({ error: 'Invalid day' }, { status: 400 });
  }
  if (prompt_key != null && (typeof prompt_key !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(prompt_key))) {
    return Response.json({ error: 'Invalid prompt' }, { status: 400 });
  }
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return Response.json({ error: 'Empty answer' }, { status: 400 });
  if (text.length > MAX_LEN) return Response.json({ error: 'Answer too long' }, { status: 400 });
  if (isCrisis(text)) return Response.json({ ok: false, intercept: true }, { status: 200 });

  const entity = base44.asServiceRole.entities.QotdResponse;
  const scope = { author_hash, prompt_day };
  // Two rows suffice to distinguish a unique answer from an ambiguous read.
  const read = async () => {
    const rows = await withTimeout(entity.filter(scope, '-created_date', 2), 2500, 'answers').catch(() => null);
    if (!Array.isArray(rows) || rows.length > 1 || rows.some(row =>
      typeof row?.id !== 'string' || !row.id.trim() || row.error || row.ok === false || row.success === false ||
      row.author_hash !== author_hash || row.prompt_day !== prompt_day || typeof row.body !== 'string'
    )) return null;
    return rows;
  };
  const matches = (row: any) => row?.hidden === false && row.body === text &&
    (row.prompt_key ?? null) === (prompt_key ?? null);
  const unconfirmed = () => Response.json({ error: 'Answer unconfirmed' }, { status: 503 });
  const mine = await read();
  if (!mine) return unconfirmed();
  if (mine.length) {
    if (!matches(mine[0])) return Response.json({ error: 'Answer unavailable' }, { status: 409 });
    return Response.json({ ok: true, already: true });
  }

  const receipt = await withTimeout(entity.create({
    ...scope, ...(prompt_key ? { prompt_key } : {}), body: text, hidden: false,
  }), 6000, 'create').catch(() => null);
  if (typeof receipt?.id !== 'string' || !receipt.id.trim() || receipt.error ||
      receipt.ok === false || receipt.success === false) {
    return Response.json({ error: 'Write failed' }, { status: 500 });
  }
  const saved = (await read())?.[0];
  if (saved?.id !== receipt.id || !matches(saved)) return unconfirmed();
  return Response.json({ ok: true, response: { id: saved.id, body: saved.body, created_date: saved.created_date } });
});
