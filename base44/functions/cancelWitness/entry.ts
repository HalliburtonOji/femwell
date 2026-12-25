// cancelWitness:
// The writer pulls their handoff back within the 2h cancellation window. Proves
// authorship the anonymous way — the caller's writer_hash must match the row —
// then deletes it via asServiceRole (the writer isn't the service-owned row's
// owner, so a plain client delete would be denied). Refuses once a receiver has
// already responded, or once the 2h window has closed.
//
// Body: { user_id, request_id, writer_hash }
// Returns: { ok, deleted } | { ok, alreadyGone } | { error }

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
  try { p = await req.json(); }
  catch { return Response.json({ error: 'Bad JSON' }, { status: 400 }); }

  const { user_id, request_id, writer_hash } = p || {};
  if (user_id && me.role !== 'admin' && me.id !== user_id) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (typeof request_id !== 'string' || !request_id.trim() || typeof writer_hash !== 'string' || !writer_hash.trim()) {
    return Response.json({ error: 'request_id + writer_hash required' }, { status: 400 });
  }

  const sb = base44.asServiceRole;
  const read = async () => {
    try {
      const record = await withTimeout(sb.entities.WitnessRequest.get(request_id), 2500, 'get');
      if (record?.id === request_id && !record.error && record.ok !== false && record.success !== false) return record;
    } catch (error: any) {
      if (error?.status === 404 || error?.response?.status === 404) return null;
    }
    return undefined;
  };
  const row = await read();
  if (row === undefined) return Response.json({ error: 'Read unconfirmed' }, { status: 503 });
  if (!row) return Response.json({ ok: true, alreadyGone: true });
  if (me.role !== 'admin' && row.writer_hash !== writer_hash) {
    return Response.json({ error: 'Not your request' }, { status: 403 });
  }
  if (row.status === 'responded' || row.status === 'passed') {
    return Response.json({ error: 'already-answered' }, { status: 409 });
  }
  const nowISO = new Date().toISOString();
  if (me.role !== 'admin' && (row.cancel_until || '') < nowISO) {
    return Response.json({ error: 'window-closed' }, { status: 409 });
  }

  try {
    const receipt = await withTimeout(sb.entities.WitnessRequest.delete(request_id), 6000, 'delete');
    if (receipt === false || receipt?.error || receipt?.ok === false || receipt?.success === false) {
      return Response.json({ error: 'Delete unconfirmed' }, { status: 503 });
    }
  } catch {
    return Response.json({ error: 'Delete unconfirmed' }, { status: 503 });
  }
  if (await read() !== null) return Response.json({ error: 'Delete unconfirmed' }, { status: 503 });
  return Response.json({ ok: true, deleted: true });
});
