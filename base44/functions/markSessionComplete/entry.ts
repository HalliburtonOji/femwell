import { createClientFromRequest } from 'npm:@base44/sdk@0.8.20';

function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(label)), ms);
    p.then((value) => { clearTimeout(t); resolve(value); }, (error) => { clearTimeout(t); reject(error); });
  });
}

function failed(value: any) {
  return !value || value.error || value.failed || value.partial || value.success === false || value.ok === false;
}

function validId(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim() === value;
}

// Guard simultaneous requests handled by the same worker. The exact day and
// owner lookup also protects a later retry after a lost response.
const pending = new Set<string>();

Deno.serve(async (req) => {
  let lock: string | undefined;
  try {
    const base44 = createClientFromRequest(req);
    const user = await withTimeout(base44.auth.me(), 4000, 'Account');
    if (failed(user) || !validId(user.id)) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ error: 'Invalid session' }, { status: 400 });
    const { user_id, content_key, content_id, duration_seconds, target_seconds, completion_source, notes } = body;
    if (user_id !== undefined && user_id !== user.id) return Response.json({ error: 'Account changed' }, { status: 403 });
    if ((!validId(content_id) && !validId(content_key)) ||
        (content_id != null && content_id !== '' && !validId(content_id)) ||
        (content_key != null && content_key !== '' && !validId(content_key)) ||
        [duration_seconds, target_seconds].some(value => value != null && (!Number.isFinite(value) || value < 0)) ||
        (completion_source && !['CONTENT_PLAYER', 'TODAY', 'TRACK'].includes(completion_source)) ||
        (notes != null && typeof notes !== 'string')) {
      return Response.json({ error: 'Invalid session' }, { status: 400 });
    }
    const guard = async () => {
      const current = await withTimeout(base44.auth.me(), 4000, 'Account');
      if (failed(current) || current.id !== user.id) throw new Error('Account changed');
    };
    const now = new Date().toISOString();
    const query = {
      user_id: user.id, session_date: now.slice(0, 10), is_deleted: false,
      ...(content_id ? { content_id } : { content_key }),
    };
    const key = JSON.stringify(query);
    if (pending.has(key)) return Response.json({ error: 'Session already saving' }, { status: 409 });
    pending.add(key);
    lock = key;
    const history = base44.entities.ContentHistory;
    const read = async () => {
      const rows = await withTimeout(history.filter(query, '-created_date', 2), 6000, 'Session history');
      if (failed(rows) || !Array.isArray(rows) || rows.length > 1 ||
          rows.some((row: any) => failed(row) || !validId(row.id) ||
            Object.entries(query).some(([field, value]) => row[field] !== value))) {
        throw new Error('Session unavailable');
      }
      return rows[0] || null;
    };
    const before = await read();
    await guard();
    if (before && ((content_key && before.content_key && before.content_key !== content_key) ||
        (content_id && before.content_id !== content_id))) throw new Error('Session changed');
    const record = {
      ...query,
      content_id: content_id || before?.content_id || '',
      content_key: content_key || before?.content_key || '',
      completed_at: now,
      duration_seconds: duration_seconds ?? 0,
      target_seconds: target_seconds ?? 0,
      completion_method: 'MANUAL',
      completion_source: completion_source || 'CONTENT_PLAYER',
      notes: notes || '',
    };
    const matches = (row: any) => Object.entries(record).every(([field, value]) => row?.[field] === value);
    const result = await withTimeout(before ? history.update(before.id, record) : history.create(record), 6000, 'Save session');
    if (failed(result) || !validId(result.id) || (before && result.id !== before.id) ||
        Object.entries(record).some(([field, value]) => field in result && result[field] !== value)) {
      throw new Error('Session unconfirmed');
    }
    await guard();
    const confirmed = await read();
    await guard();
    if (!confirmed || confirmed.id !== result.id || !matches(confirmed)) throw new Error('Session unconfirmed');
    return Response.json({ success: true, record: confirmed });
  } catch {
    return Response.json({ error: 'Could not confirm session' }, { status: 503 });
  } finally {
    if (lock) pending.delete(lock);
  }
});
