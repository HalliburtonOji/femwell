import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Older clients still call this on posting and opening threads. A reader cannot
// authorize processing for the author. Keep the skip contract without reading
// the post, contacting a provider or publishing under Jess's name.
Deno.serve(async (req) => {
  const me = await createClientFromRequest(req).auth.me().catch(() => null);
  if (typeof me?.id !== 'string' || !me.id.trim()) {
    return Response.json({ error: 'Sign in required' }, { status: 401 });
  }

  const payload = await req.json().catch(() => null);
  if (typeof payload?.post_id !== 'string' || !payload.post_id.trim()) {
    return Response.json({ error: 'post_id required' }, { status: 400 });
  }
  return Response.json({ ok: true, skipped: 'automatic-replies-disabled' });
});
