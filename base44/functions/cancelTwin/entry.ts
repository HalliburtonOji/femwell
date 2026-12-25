// cancelTwin (M11):
// Lets a member drop a PENDING pairing they opened (the "cancel the search" action)
// so it doesn't linger in the pool as a stale match candidate until the 72h lapse.
// Only acts on a pending pair the caller is a member of; an active pairing is left
// alone (use the normal archive lifecycle). asServiceRole; hashes only.
//
// Body: { user_id, twin_hash, pair_id }
// Returns: { ok } | { error }

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Timeout guard — an awaited platform read/write that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  const me = await base44.auth.me().catch(() => null);
  if (!me?.id) return Response.json({ error: 'Sign in required' }, { status: 401 });

  let p: any;
  try { p = await req.json(); } catch { return Response.json({ error: 'Bad JSON' }, { status: 400 }); }
  const { user_id, twin_hash, pair_id } = p || {};
  if (user_id && me.role !== 'admin' && me.id !== user_id) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (typeof twin_hash !== 'string' || !twin_hash.trim() || typeof pair_id !== 'string' || !pair_id.trim()) {
    return Response.json({ error: 'twin_hash + pair_id required' }, { status: 400 });
  }

  const sb = base44.asServiceRole;
  const unavailable = () => Response.json({ error: 'Cancellation unconfirmed' }, { status: 503 });
  let pair;
  try {
    pair = await withTimeout(sb.entities.TwinPair.get(pair_id), 2500, 'get');
  } catch (error: any) {
    if (error?.status === 404 || error?.response?.status === 404) return Response.json({ ok: true, pair_id, gone: true });
    return unavailable();
  }
  if (pair?.id !== pair_id || pair.error || pair.ok === false || pair.success === false) return unavailable();
  if (pair.a_hash !== twin_hash && pair.b_hash !== twin_hash) {
    return Response.json({ error: 'Not your pairing' }, { status: 403 });
  }
  // Only a still-pending search can be cancelled here.
  if (pair.status !== 'pending') return Response.json({ ok: true, pair_id, status: pair.status });
  if (pair.a_hash !== twin_hash || pair.b_hash) return unavailable();

  const updated = await withTimeout(sb.entities.TwinPair.update(pair_id, { status: 'abandoned' }), 6000, 'update').catch(() => null);
  if (!updated || updated.error || updated.ok === false || updated.success === false) return unavailable();
  const after = await withTimeout(sb.entities.TwinPair.get(pair_id), 2500, 'get').catch(() => null);
  if (after?.id !== pair_id || after.a_hash !== twin_hash || after.b_hash || after.status !== 'abandoned') return unavailable();
  return Response.json({ ok: true, pair_id, status: 'abandoned' });
});
