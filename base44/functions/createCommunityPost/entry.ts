// createCommunityPost — Community dispatcher (consolidated for the 50-fn cap). One function,
// four anonymous actions, all asServiceRole (created_by is the service, never the author; only
// the device-derived author_hash is stored). Self-contained; NOTHING after Deno.serve.
//   action "post" (default) → create a room/circle/club post (crisis intercept, keyword floor,
//                             per-day cap; OpenAI screen runs out-of-band via screenContent)
//   action "comment"        → flat anonymous comment on an open post (crisis/keyword screen)
//   action "react"          → kind one-way reaction (dedup; NEVER a count/leaderboard)
//   action "report"         → +1 report_count, auto-hide past threshold
// (Merged faithfully from createCommunityPost/addComment/reactCommunity/reportCommunity.)

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import webpush from 'npm:web-push@3.6.7';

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
const BANNED = [
  'idiot', 'stupid', 'shut up', 'loser', 'ugly', 'pathetic', 'hate you', 'shut it',
  'kill yourself', 'kys', 'slut', 'whore', 'bitch', 'retard',
];
function localScreen(text: string): { crisis?: boolean; remove?: boolean; ok?: boolean } {
  if (isCrisis(text)) return { crisis: true };
  const t = (text || '').toLowerCase();
  if (BANNED.some((w) => t.includes(w))) return { remove: true };
  return { ok: true };
}

const ROOMS = ['lounge', 'circles', 'love', 'money', 'style', 'lighter', 'health'];
const CIRCLE_KEYS = new Set([
  'ttc', 'pregnancy', 'postpartum', 'perimenopause', 'menopause',
  'pcos', 'endo', 'pmdd', 'books', 'career', 'creativity', 'movement',
]);
const CLUB_KEYS = new Set(['slow-mornings', 'creativity-corner']);
// F2 · member-created Clubs SHIP BEHIND THIS FLAG until the OSA/ICO floor is verified. Keep in
// sync with the client's clubsConfig.CLUBS_USER_CREATE_ENABLED. Admins bypass (to verify the floor).
const CLUBS_USER_CREATE_ENABLED = false;
const KINDS = ['held', 'me too', 'hear you', 'saved'];
const MAX_POST_LEN = 800;
const MAX_COMMENT_LEN = 400;
const DAILY_CAP = 12;
const AUTOHIDE_THRESHOLD = 2;
// Books & Book Clubs — anonymous reading-activity hardening folded in as dispatcher actions
// (the 50-fn cap blocks NEW function names, but UPDATING this dispatcher is fine). The
// ReadingActivity entity is RLS-locked to admin; all writes/reads go through these
// asServiceRole actions so clients can't touch rows directly + the row carries no user id.
const READING_KINDS = ['prediction', 'progress', 'club_reflection'];
const READING_K_FLOOR = 3;
function startOfTodayISO(): string {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())).toISOString();
}
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// A receipt confirms only the existing moderation field on the requested row.
// Never return a whole entity, counts or identities to the reporting client.
async function confirmReport(entity: any, id: string, patch: Record<string, unknown>): Promise<Response> {
  const failure = (status: number) => Response.json({
    ok: false, error: status === 500 ? 'Report write failed' : 'Report unconfirmed',
  }, { status });
  try {
    const updated = await withTimeout(entity.update(id, patch), 6000, 'report-update');
    if (!updated || updated.error || updated.ok === false || updated.success === false ||
        (updated.id != null && updated.id !== id)) return failure(500);
  } catch {
    return failure(500);
  }
  try {
    const row = await withTimeout(entity.get(id), 3000, 'report-confirm');
    if (!row || row.id !== id || Object.entries(patch).some(([field, value]) => row[field] !== value)) {
      return failure(503);
    }
    return Response.json({
      ok: true, reported: true, confirmed: true, target_id: id,
      ...(typeof patch.hidden === 'boolean' ? { hidden: patch.hidden } : {}),
    });
  } catch {
    return failure(503);
  }
}

// ── DM moderation (1:1 / Community, 2026-07-13) — the OpenAI moderation layer used BY dm.send,
// INLINE and BEFORE a message is ever delivered (unlike screenContent which runs post-publish for
// rooms). Same omni-moderation model + the health allowlist so legitimate reproductive-health talk
// between two women isn't held. Private messages require a completed moderation check.
const DM_REMOVE_CATEGORIES = [
  'harassment', 'harassment/threatening', 'hate', 'hate/threatening',
  'violence', 'violence/graphic', 'sexual/minors', 'self-harm', 'self-harm/intent', 'self-harm/instructions',
];
const DM_HEALTH_VOCAB = [
  'period', 'menstru', 'menopaus', 'perimenopaus', 'ovula', 'cycle', 'cramp', 'pms', 'pmdd',
  'pregnan', 'miscarriage', 'miscarry', 'stillbirth', 'postpartum', 'breastfeed', 'nipple',
  'cervix', 'cervical', 'vagina', 'vulva', 'discharge', 'uterus', 'endometri', 'fibroid',
  'pcos', 'fertility', 'ttc', 'ivf', 'hormone', 'oestrogen', 'estrogen', 'progesterone',
  'libido', 'sex drive', 'incontinence', 'pelvic', 'smear', 'mammogram', 'hrt', 'coil', 'iud',
  'abortion', 'termination', 'bleeding', 'spotting', 'hot flush', 'night sweat', 'gp', 'nhs',
];
function dmIsHealthContext(text: string): boolean {
  const t = (text || '').toLowerCase();
  return DM_HEALTH_VOCAB.some((w) => t.includes(w));
}
async function dmOpenaiModerate(text: string): Promise<{ available: boolean; flagged: boolean; categories: Record<string, boolean> }> {
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) return { available: false, flagged: false, categories: {} };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'omni-moderation-latest', input: String(text || '').slice(0, 4000) }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!r.ok) return { available: false, flagged: false, categories: {} };
    const j = await r.json();
    const res = j?.results?.[0];
    if (typeof res?.flagged !== 'boolean' || !res.categories || typeof res.categories !== 'object' ||
        Array.isArray(res.categories)) return { available: false, flagged: false, categories: {} };
    return { available: true, flagged: res.flagged, categories: res.categories };
  } catch { return { available: false, flagged: false, categories: {} }; }
}

// ── Together substance (#5, 2026-07-14) — curated WEEKLY activities. Deterministic per ISO-week so
// there's always something live without manual admin; seeded idempotently by together.current.
function weekKeyMonday(): string {
  const n = new Date();
  const d = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
  const dow = (d.getUTCDay() + 6) % 7;   // Mon=0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
function weekEpoch(mondayISO: string): number {
  return Math.floor(new Date(mondayISO + 'T00:00:00Z').getTime() / (7 * 86400000));
}
const TA_CHALLENGES = [
  { slug: 'read-together', title: 'Read 40 chapters, together', unit: 'chapters', goal: 40, cta_room: 'library',
    blurb: 'Every chapter anyone reads adds to the room’s total. No rush, no rank — just a shelf we fill as one.' },
  { slug: 'move-together', title: 'Move together, 60 times', unit: 'check-ins', goal: 60, cta_room: 'lighter',
    blurb: 'A walk, a stretch, a kitchen dance — tap when you move and watch the room’s total climb.' },
  { slug: 'kind-to-self', title: '30 small kindnesses to yourself', unit: 'kindnesses', goal: 30, cta_room: 'lounge',
    blurb: 'Rest, water, a pause, a no. Add one when you manage it — the bar rises with the whole room.' },
  { slug: 'wind-downs', title: 'A week of wind-downs', unit: 'evenings', goal: 40, cta_room: 'lounge',
    blurb: 'One gentle offline evening. Tap when you take yours — we’re winding down together.' },
];
const TA_WATCH = [
  { slug: 'friday-film', title: 'Friday comfort film', schedule: 'Fridays · 8pm', cta_room: 'lighter',
    blurb: 'We press play around the same time and chat as we go — no spoilers ahead of the room.' },
  { slug: 'sunday-read', title: 'Sunday cosy read-along', schedule: 'Sundays · 7pm', cta_room: 'library',
    blurb: 'An hour with this season’s book, together. Bring tea.' },
];

// ── Games multiplayer (#7, 2026-07-14) — server-authoritative board logic for the game.* actions.
// Boards are compact strings ('0' empty, '1' player A, '2' player B). C4 = 6×7 row-major; TTT = 9.
const GAME_EMOTES = ['Good move', 'Nice one', 'Well played', 'Close!', 'Good game', 'Ha!', 'Thinking…'];
function newBoard(game: string): string { return game === 'tictactoe' ? '0'.repeat(9) : '0'.repeat(42); }
function boardFull(board: string): boolean { return !board.includes('0'); }
// Connect-4: drop a disc into a column (0–6); returns the new board or null if illegal.
function c4Drop(board: string, col: number, mark: string): string | null {
  if (!Number.isInteger(col) || col < 0 || col > 6) return null;
  for (let row = 5; row >= 0; row--) {
    const idx = row * 7 + col;
    if (board[idx] === '0') return board.slice(0, idx) + mark + board.slice(idx + 1);
  }
  return null;   // column full
}
function c4Winner(board: string): string | null {
  const at = (r: number, c: number) => (r >= 0 && r < 6 && c >= 0 && c < 7) ? board[r * 7 + c] : '0';
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
    const v = at(r, c); if (v === '0') continue;
    for (const [dr, dc] of dirs) {
      if (at(r + dr, c + dc) === v && at(r + 2 * dr, c + 2 * dc) === v && at(r + 3 * dr, c + 3 * dc) === v) return v;
    }
  }
  return null;
}
// Tic-tac-toe: place at cell 0–8; returns new board or null if illegal.
function tttPlace(board: string, cell: number, mark: string): string | null {
  if (!Number.isInteger(cell) || cell < 0 || cell > 8 || board[cell] !== '0') return null;
  return board.slice(0, cell) + mark + board.slice(cell + 1);
}
function tttWinner(board: string): string | null {
  const L = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  for (const [a, b, c] of L) { if (board[a] !== '0' && board[a] === board[b] && board[b] === board[c]) return board[a]; }
  return null;
}

// ════════════════════════════════════════════════════════════════════════════════════════════
// IDENTITY PROOF (safety-critical P0 fix, 2026-07-14). The community author_hash is a device
// token = sha256("community::"+userId+"::"+deviceSecret). Previously the DM/game dispatcher
// TRUSTED the author_hash a client put in the request body as the caller's identity — and that
// hash is publicly harvestable (it ships on public post rows), so anyone could spoof a stranger's
// hash and read her private threads. THE FIX: identity is now PROVEN, never asserted. For every
// identity-bearing action (dm.*, game.*) the client sends the device secret; we recompute the
// hash from the AUTHENTICATED me.id + that secret and reject unless it matches the presented
// author_hash. A harvested hash you don't own can't be forged (you'd need a secret that hashes,
// with YOUR authenticated id, to someone else's hash — preimage-resistant). This preserves every
// existing thread (identity is still the same device hash; same device → same proof → same
// threads) with NO row migration, and naturally supports the per-device multi-hash reality.
async function sha256Hex(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function verifyIdentity(meId: string, authorHash: string, deviceSecret: string): Promise<boolean> {
  if (!meId || !authorHash || !deviceSecret) return false;
  const expected = await sha256Hex(`community::${meId}::${deviceSecret}`).catch(() => '');
  return !!expected && timingSafeEqual(expected, String(authorHash).toLowerCase());
}
// Canonical botanical alias — MUST stay byte-identical to communityAnon.botanicalAlias (client)
// so a server-derived alias matches every surface. Lets dm.request derive both aliases server-side
// (the client no longer sends a harvested hash to compute the other woman's alias).
const ALIAS_ADJ = ['Wild', 'Quiet', 'Golden', 'Soft', 'Bright', 'Gentle', 'Bold', 'Still', 'Sunny', 'Velvet', 'Little', 'Brave', 'Wandering', 'Calm', 'Amber', 'Silver'];
const ALIAS_NOUN = ['Poppy', 'Fern', 'Willow', 'Rose', 'Sage', 'Ivy', 'Bluebell', 'Daisy', 'Heather', 'Marigold', 'Clover', 'Fox', 'Wren', 'Robin', 'Lark', 'Thistle', 'Meadow', 'Hazel', 'Juniper', 'Primrose'];
function botanicalAlias(hash: string): string {
  const s = String(hash || '');
  if (!s) return 'A friend';
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h = h >>> 0;
  return `${ALIAS_ADJ[h % ALIAS_ADJ.length]} ${ALIAS_NOUN[(h >> 5) % ALIAS_NOUN.length]}`;
}

// ── WEB PUSH (F3, 2026-08-06) ────────────────────────────────────────────────────────────────
// Real-time notifications fire INLINE from the actions below (a delivered DM, a reply on your post),
// so there is NO new function for real-time push. VAPID keys live in env secrets. Targeting is by
// anonymous author_hash (see PushSubscription) so a push never needs a hash→user_id map. Every send
// is fire-and-forget: a push failure must NEVER break the underlying community action.
let _vapidReady = false;
function ensureVapid(): boolean {
  if (_vapidReady) return true;
  try {
    const pub = Deno.env.get('VAPID_PUBLIC_KEY') || '';
    const priv = Deno.env.get('VAPID_PRIVATE_KEY') || '';
    const sub = Deno.env.get('VAPID_SUBJECT') || 'mailto:hello@femwells.com';
    if (!pub || !priv) return false;
    webpush.setVapidDetails(sub, pub, priv);
    _vapidReady = true;
    return true;
  } catch { return false; }
}
async function sendPushToHash(base44: any, authorHash: string, payload: { title: string; body: string; route?: string; type?: string }): Promise<void> {
  try {
    if (!authorHash || !ensureVapid()) return;
    const sb = base44.asServiceRole;
    const subs = await sb.entities.PushSubscription.filter({ author_hash: authorHash, active: true }, '-created_date', 20).catch(() => []);
    if (!Array.isArray(subs) || !subs.length) return;
    const data = JSON.stringify({ title: payload.title, body: payload.body, route: payload.route || '/Community', type: payload.type || 'community_message' });
    const nowISO = new Date().toISOString();
    for (const s of subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data);
        await sb.entities.PushSubscription.update(s.id, { last_sent_at: nowISO }).catch(() => {});
      } catch (e: any) {
        const code = e?.statusCode || e?.status;
        if (code === 404 || code === 410) await sb.entities.PushSubscription.update(s.id, { active: false }).catch(() => {});
      }
    }
    const uid = subs[0]?.user_id || '';
    if (uid) await sb.entities.NotificationLog.create({ user_id: uid, notification_type: payload.type || 'community_message', title: payload.title, body: payload.body, action_route: payload.route || '/Community', sent_at: nowISO, is_read: false }).catch(() => {});
  } catch { /* a push failure never breaks the action that triggered it */ }
}

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  const me = await base44.auth.me().catch(() => null);
  if (!me?.id || me?.error || me?.failed || me?.partial || me?.ok === false || me?.success === false) return Response.json({ error: 'Sign in required' }, { status: 401 });

  let p: any;
  try { p = await req.json(); } catch { return Response.json({ error: 'Bad JSON' }, { status: 400 }); }
  p = p || {};
  const action = String(p.action || 'post');
  const { user_id, author_hash } = p;
  if (user_id && me.role !== 'admin' && me.id !== user_id) return Response.json({ error: 'Forbidden' }, { status: 403 });
  if ((action === 'report' || action.endsWith('.report')) && user_id !== me.id) {
    return Response.json({ ok: false, error: 'Account mismatch' }, { status: 403 });
  }

  // ── IDENTITY GATE (P0) — dm.* and game.* are identity-bearing (they read/act as "me"), so the
  // presented author_hash MUST be cryptographically proven to belong to the authenticated caller.
  // The body can no longer just ASSERT who you are: a forged/harvested hash is rejected here,
  // before any thread is read or any move is made. Non-identity public actions (post/comment/…)
  // are unaffected. Admins bypass (moderation tooling).
  if (action.startsWith('dm.') && user_id !== me.id) return Response.json({ error: 'Account mismatch' }, { status: 403 });
  if (action.startsWith('dm.') || ((action.startsWith('game.') || action.startsWith('mentor.') || action === 'push.subscribe') && me.role !== 'admin')) {
    const proven = await verifyIdentity(me.id, String(author_hash || ''), String(p.device_secret || ''));
    if (!proven) return Response.json({ error: 'identity', message: 'We couldn\'t verify your identity for this action. Please reload and try again.' }, { status: 403 });
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // 1:1 / DM (safety-critical, 2026-07-13). Every dm.* op is asServiceRole + verifies the caller is
  // a participant, so a client can never read/write someone else's thread. THE hard rails live here:
  //   • request-to-chat only (dm.request → pending; dm.send refuses unless status 'active') — no cold DMs
  //   • EVERY message screened BEFORE delivery (dm.send: crisis floor → banned floor → OpenAI) — a
  //     risky message is stored status 'held' and is NEVER returned to the recipient (dm.messages
  //     reads status:'delivered' only). Crisis → sender routed to support, never delivered to a peer.
  //   • block / report / leave everywhere (dm.block/report/leave)
  //   • rate-limits (per-day requests, per-minute sends) — anti-spam / anti-cold-DM
  //   • text-only (body only; no media field exists) · NO location field anywhere (hard rail)
  // 18+ is enforced client-side by the shared AgeGate before the DM surface mounts.
  // ════════════════════════════════════════════════════════════════════════════════════════════
  if (action.startsWith('dm.')) {
    const ah = String(author_hash || '');
    if (!ah) return Response.json({ error: 'author_hash required' }, { status: 400 });
    const sbd = base44.asServiceRole;
    const Conv = sbd.entities.Conversation;
    const Msg = sbd.entities.Message;
    const nowISO = new Date().toISOString();
    const valid = (row: any) => !!row && !row.error && !row.failed && !row.partial && !row.truncated &&
      row.ok !== false && row.success !== false;
    const isParticipant = (c: any) => valid(c) && (c.a_hash === ah || c.b_hash === ah);
    const verified = (c: any) => isParticipant(c) && !!c.id && !!c.a_hash && !!c.b_hash && c.a_hash !== c.b_hash &&
      ['active', 'pending', 'blocked', 'left', 'declined'].includes(c.status);
    const otherHash = (c: any) => c.a_hash === ah ? c.b_hash : c.a_hash;
    const unavailable = () => Response.json({ ok: false, error: 'Conversation unavailable' }, { status: 503 });
    const denied = () => Response.json({ ok: false, error: 'Messaging unavailable' }, { status: 403 });
    const actor = async () => {
      const fresh = await withTimeout(base44.auth.me(), 4000, 'dm-owner').catch(() => null);
      return valid(fresh) && fresh.id === me.id;
    };
    // Conversation participants stay anonymous. Only the signed-in member's
    // own settings can be resolved to a verified account without a new identity map.
    async function access() {
      const rows = await withTimeout(sbd.entities.ConnectionPref.filter(
        { user_id: me.id }, '-created_date', 2), 4000, 'dm-preferences').catch(() => null);
      if (!Array.isArray(rows) || !valid(rows) || rows.length > 1 || !await actor()) return null;
      const row = rows[0];
      if (row && (!valid(row) || !row.id || row.user_id !== me.id ||
          (row.mode != null && !['open', 'letters', 'paused'].includes(row.mode)) ||
          (row.blocked_hashes != null && (!Array.isArray(row.blocked_hashes) ||
            row.blocked_hashes.some((hash: any) => typeof hash !== 'string' || !hash.trim()))))) return null;
      return { open: !row?.mode || row.mode === 'open', blocked: new Set(row?.blocked_hashes || []) };
    }
    async function canMessage(hash: string) {
      const prefs = await access();
      return !!prefs?.open && !prefs.blocked.has(hash);
    }
    async function getConversation(id: string) {
      const row = await withTimeout(Conv.get(id), 3000, 'dm-get').catch(() => null);
      return verified(row) && row.id === id && await actor() ? row : null;
    }
    async function confirmChange(c: any, patch: any) {
      if (!await actor()) return false;
      const saved = await withTimeout(Conv.update(c.id, patch), 6000, 'dm-change').catch(() => null);
      if (!valid(saved) || saved.id !== c.id) return false;
      const after = await getConversation(c.id);
      return !!after && after.a_hash === c.a_hash && after.b_hash === c.b_hash &&
        Object.keys(patch).every(key => after[key] === patch[key]);
    }
    async function listConversations() {
      const rows = new Map();
      for (const key of ['a_hash', 'b_hash']) {
        const page = await withTimeout(Conv.filter({ [key]: ah }, '-created_date', 400), 4000, 'dm-list').catch(() => null);
        if (!Array.isArray(page) || !valid(page) || page.length >= 400 ||
            page.some((row: any) => !verified(row) || row[key] !== ah || rows.has(row.id))) return null;
        for (const row of page) rows.set(row.id, row);
      }
      return await actor() ? [...rows.values()] : null;
    }
    const pubConv = (c: any) => {
      const other = c.a_hash === ah ? { hash: c.b_hash, alias: c.b_alias } : { hash: c.a_hash, alias: c.a_alias };
      const myRead = c.a_hash === ah ? c.a_last_read : c.b_last_read;
      const unread = !!c.last_message_at && (!myRead || myRead < c.last_message_at)
        && c.last_message_snippet !== undefined; // only meaningful once a message exists
      return {
        id: c.id, status: c.status, context: c.context || '',
        other_alias: other.alias || '', other_hash: other.hash,
        last_message_snippet: c.last_message_snippet || '', last_message_at: c.last_message_at || '',
        is_initiator: c.initiator_hash === ah,
        i_am_recipient: c.b_hash === ah && c.initiator_hash !== ah,
        i_blocked: c.status === 'blocked' && c.blocked_by === ah,
        they_blocked: c.status === 'blocked' && c.blocked_by && c.blocked_by !== ah,
        i_left: c.status === 'left' && c.left_by === ah,
        unread: !!unread,
      };
    };
    const pubMsg = (m: any) => ({ id: m.id, sender_hash: m.sender_hash, body: m.body, created_date: m.created_date });

    // — dm.request: request-to-chat (no cold DMs). Creates a PENDING conversation; B must accept. —
    if (action === 'dm.request') {
      const context = String(p.context || '').slice(0, 200).trim();
      const target_post_id = String(p.target_post_id || '');
      const target_comment_id = String(p.target_comment_id || '');
      if (!!target_post_id === !!target_comment_id || p.target_hash) {
        return Response.json({ error: 'Select a visible post or comment' }, { status: 400 });
      }
      const source = target_post_id ? sbd.entities.CommunityPost : sbd.entities.Comment;
      const targetId = target_post_id || target_comment_id;
      const target = await withTimeout(source.get(targetId), 3000, 'dm-target').catch(() => null);
      if (!valid(target) || target.id !== targetId || target.hidden || target.removed ||
          (target.status && target.status !== 'visible') || (target_comment_id && !target.post_id)) {
        return Response.json({ error: 'Target unavailable' }, { status: 404 });
      }
      if (target_comment_id) {
        const parent = await withTimeout(sbd.entities.CommunityPost.get(target.post_id), 3000, 'dm-parent').catch(() => null);
        if (!valid(parent) || parent.id !== target.post_id || parent.hidden || parent.removed ||
            (parent.status && parent.status !== 'visible')) return denied();
      }
      const target_hash = typeof target.author_hash === 'string' ? target.author_hash.trim() : '';
      if (!target_hash || target_hash === ah || !await canMessage(target_hash)) return denied();
      // Aliases are derived server-side from the (verified) hashes, matching every other surface.
      const a_alias = botanicalAlias(ah);
      const b_alias = botanicalAlias(target_hash);
      if (!target_hash || target_hash === ah) return Response.json({ error: 'bad target' }, { status: 400 });
      // the context line is screened too (it's the first thing B sees)
      if (context) {
        const ls = localScreen(context);
        if (ls.crisis) return Response.json({ ok: false, intercept: true }, { status: 200 });
        if (ls.remove) return Response.json({ ok: false, held: true, reason: 'unkind' }, { status: 200 });
      }
      const existing = await listConversations();
      if (!existing) return unavailable();
      if (existing.some((c: any) => otherHash(c) === target_hash && c.status === 'blocked')) return denied();
      // already an open thread between these two? → return it (idempotent, no duplicate requests)
      const found = (existing || []).find((c: any) =>
        ((c.a_hash === ah && c.b_hash === target_hash) || (c.a_hash === target_hash && c.b_hash === ah))
        && (c.status === 'pending' || c.status === 'active'));
      if (found) return Response.json({ ok: true, conversation: pubConv(found), existed: true }, { status: 200 });
      // rate limit: max 10 requests initiated per day
      const mineToday = (existing || []).filter((c: any) => c.initiator_hash === ah && (c.created_date || '') >= startOfTodayISO());
      if (mineToday.length >= 10) return Response.json({ error: 'rate', message: 'You have sent a lot of chat requests today — take a breath and try again tomorrow.' }, { status: 200 });
      if (!await canMessage(target_hash)) return denied();
      const conv = await withTimeout(Conv.create({
        a_hash: ah, b_hash: target_hash, a_alias, b_alias,
        initiator_hash: ah, context, status: 'pending',
      }), 6000, 'dm-create').catch((e: any) => { console.error('dm.request failed:', e?.message || e); return null; });
      if (!verified(conv)) return unavailable();
      const saved = await getConversation(conv.id);
      if (!saved || saved.a_hash !== ah || saved.b_hash !== target_hash || saved.status !== 'pending' ||
          saved.context !== context || saved.initiator_hash !== ah) return unavailable();
      return Response.json({ ok: true, conversation: pubConv(saved) }, { status: 200 });
    }

    // — dm.respond: B accepts or declines the request. Only the recipient can respond. —
    if (action === 'dm.respond') {
      const conversation_id = String(p.conversation_id || '');
      const accept = p.accept === true;
      const c = await getConversation(conversation_id);
      if (!c || c.b_hash !== ah || c.status !== 'pending') return Response.json({ error: 'not found' }, { status: 404 });
      if (accept && (!await canMessage(c.a_hash) || !await mentorConversationAllowed(c))) return denied();
      if (!await confirmChange(c, { status: accept ? 'active' : 'declined' })) return unavailable();
      return Response.json({ ok: true, status: accept ? 'active' : 'declined' }, { status: 200 });
    }

    // — dm.send: THE moderation-before-delivery path. A message is created 'delivered' ONLY after it
    //   passes every screen; risky content is stored 'held' and never surfaced to the recipient. —
    if (action === 'dm.send') {
      const conversation_id = String(p.conversation_id || '');
      const body = String(p.body || '').trim();
      if (!body) return Response.json({ error: 'empty' }, { status: 400 });
      if (body.length > 2000) return Response.json({ error: 'too long', message: 'That message is a little long — try trimming it.' }, { status: 200 });
      const c = await getConversation(conversation_id);
      if (!c || !isParticipant(c)) return Response.json({ error: 'not found' }, { status: 404 });
      if (c.status !== 'active') {
        const why = c.status === 'pending' ? 'This chat is still waiting to be accepted.'
          : c.status === 'blocked' ? 'This conversation is closed.'
          : c.status === 'left' ? 'This conversation has ended.'
          : 'This chat isn\'t open.';
        return Response.json({ ok: false, held: true, reason: 'closed', message: why }, { status: 200 });
      }
      if (!await canMessage(otherHash(c)) || !await mentorConversationAllowed(c)) return denied();
      // rate limit: max 15 sends / 60s by me in this thread
      const recent = await withTimeout(Msg.filter({ conversation_id, sender_hash: ah }, '-created_date', 30), 3000, 'dm-rate').catch(() => null);
      if (!Array.isArray(recent) || !valid(recent) || recent.some((m: any) => !valid(m) ||
          m.sender_hash !== ah || m.conversation_id !== conversation_id)) return unavailable();
      const mineRecent = (recent || []).filter((m: any) => m.sender_hash === ah && (Date.now() - new Date(m.created_date || 0).getTime()) < 60000);
      if (mineRecent.length >= 15) return Response.json({ ok: false, held: true, reason: 'rate', message: 'Slow down a moment — you\'re sending very fast.' }, { status: 200 });

      // ── SCREEN BEFORE DELIVERY ──
      // 1) crisis → route the SENDER to support (never delivered to a peer); store held for care.
      if (isCrisis(body)) {
        await Msg.create({ conversation_id, sender_hash: ah, body, status: 'held', held_reason: 'crisis' }).catch(() => {});
        return Response.json({ ok: false, intercept: true, held: true, reason: 'crisis' }, { status: 200 });
      }
      // 2) local banned-word floor → held, gentle nudge, not delivered.
      const ls = localScreen(body);
      if (ls.remove) {
        await Msg.create({ conversation_id, sender_hash: ah, body, status: 'held', held_reason: 'unkind' }).catch(() => {});
        return Response.json({ ok: false, held: true, reason: 'unkind', message: 'This message wasn\'t sent — let\'s keep it kind here.' }, { status: 200 });
      }
      // 3) OpenAI moderation → held if flagged (sexual-only in clear health context is allowed).
      const ai = await dmOpenaiModerate(body);
      if (!ai.available) return Response.json({ ok: false, held: true, message: 'We couldn’t check this message. Try again shortly.' });
      if (ai.flagged) {
        const hit = DM_REMOVE_CATEGORIES.filter((cat) => ai.categories[cat]);
        const onlySexual = hit.length > 0 && hit.every((cat) => cat.startsWith('sexual')) && !hit.includes('sexual/minors');
        const shouldHold = hit.length > 0 && !(onlySexual && dmIsHealthContext(body));
        if (shouldHold) {
          await Msg.create({ conversation_id, sender_hash: ah, body, status: 'held', held_reason: 'flagged' }).catch(() => {});
          return Response.json({ ok: false, held: true, reason: 'flagged', message: 'This message wasn\'t sent — it may breach our community care rules.' }, { status: 200 });
        }
      }
      // ── CLEAN → DELIVER ──
      const latest = await getConversation(conversation_id);
      if (!latest || latest.status !== 'active' || otherHash(latest) !== otherHash(c) ||
          !await canMessage(otherHash(latest)) || !await mentorConversationAllowed(latest)) return denied();
      const msg = await withTimeout(Msg.create({ conversation_id, sender_hash: ah, body, status: 'delivered' }), 6000, 'dm-msg').catch((e: any) => { console.error('dm.send create failed:', e?.message || e); return null; });
      if (!valid(msg) || !msg.id) return unavailable();
      const saved = await withTimeout(Msg.get(msg.id), 3000, 'dm-confirm').catch(() => null);
      if (!valid(saved) || saved.id !== msg.id || saved.conversation_id !== conversation_id ||
          saved.sender_hash !== ah || saved.body !== body || saved.status !== 'delivered' || !await actor()) return unavailable();
      const patch: any = { last_message_at: nowISO, last_message_snippet: body.slice(0, 80) };
      if (c.a_hash === ah) patch.a_last_read = nowISO; else patch.b_last_read = nowISO;
      await Conv.update(conversation_id, patch).catch(() => {});
      // notify the RECIPIENT (their anon hash) — never the content, just that a message arrived.
      const recipientHash = c.a_hash === ah ? c.b_hash : c.a_hash;
      await sendPushToHash(base44, recipientHash, { title: 'A quiet new message', body: 'Someone replied in your conversation.', route: '/Community?view=dm', type: 'community_message' });
      return Response.json({ ok: true, delivered: true, message: pubMsg(saved) }, { status: 200 });
    }

    // — dm.messages: delivered messages of MY conversation (participant-checked); marks me read. —
    if (action === 'dm.messages') {
      const conversation_id = String(p.conversation_id || '');
      const c = await getConversation(conversation_id);
      if (!c || !isParticipant(c)) return Response.json({ error: 'not found' }, { status: 404 });
      const prefs = await access();
      if (!prefs || prefs.blocked.has(otherHash(c)) || c.status === 'blocked' || c.status === 'left' ||
          !await mentorConversationAllowed(c)) return denied();
      const rows = await withTimeout(Msg.filter({ conversation_id, status: 'delivered' }, 'created_date', 300), 4000, 'dm-msgs').catch(() => null);
      if (!Array.isArray(rows) || !valid(rows) || rows.length >= 300 ||
          rows.some((row: any) => !valid(row) || !row.id || row.conversation_id !== conversation_id ||
            row.status !== 'delivered' || ![c.a_hash, c.b_hash].includes(row.sender_hash) ||
            typeof row.body !== 'string') || new Set(rows.map(row => row.id)).size !== rows.length) return unavailable();
      const latest = await getConversation(conversation_id);
      if (!latest || latest.status !== c.status || otherHash(latest) !== otherHash(c)) return denied();
      const currentPrefs = await access();
      if (!currentPrefs || currentPrefs.blocked.has(otherHash(latest)) || !await mentorConversationAllowed(latest)) return denied();
      const patch: any = c.a_hash === ah ? { a_last_read: nowISO } : { b_last_read: nowISO };
      await Conv.update(conversation_id, patch).catch(() => {});
      return Response.json({ ok: true, conversation: pubConv(c), messages: (rows || []).map(pubMsg) }, { status: 200 });
    }

    // — dm.conversations: my list (active + pending). Excludes threads I left / that were declined. —
    if (action === 'dm.conversations') {
      const all = await listConversations();
      const prefs = await access();
      if (!all || !prefs) return unavailable();
      const mine = all.filter((c: any) => !prefs.blocked.has(otherHash(c)) &&
        ['pending', 'active'].includes(c.status)).sort((a, b) =>
          String(b.last_message_at || b.created_date || '').localeCompare(String(a.last_message_at || a.created_date || '')));
      return Response.json({ ok: true, conversations: mine.map(pubConv) }, { status: 200 });
    }

    // — dm.block / dm.leave: end the thread from my side. Either participant, any active/pending state. —
    if (action === 'dm.block' || action === 'dm.leave') {
      const conversation_id = String(p.conversation_id || '');
      const c = await getConversation(conversation_id);
      if (!c || !isParticipant(c)) return Response.json({ error: 'not found' }, { status: 404 });
      const patch = action === 'dm.block'
        ? { status: 'blocked', blocked_by: ah }
        : { status: 'left', left_by: ah };
      if (!['active', 'pending'].includes(c.status)) return denied();
      if (!await confirmChange(c, patch)) return unavailable();
      return Response.json({ ok: true, status: patch.status, conversation: pubConv({ ...c, ...patch }) }, { status: 200 });
    }

    // — dm.report: flag the thread (and optionally a message) for human review; not auto-deleted. —
    if (action === 'dm.report') {
      const conversation_id = String(p.conversation_id || '');
      const c = await withTimeout(Conv.get(conversation_id), 3000, 'dm-get').catch(() => null);
      if (!c || c.id !== conversation_id || !isParticipant(c)) return Response.json({ error: 'not found' }, { status: 404 });
      return confirmReport(Conv, conversation_id, { reported: true });
    }

    return Response.json({ error: 'unknown dm action' }, { status: 400 });
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // MENTORSHIP PAIRING (F1, 2026-08-06). A consented, ANONYMOUS, season/stage-matched (NEVER location)
  // pairing — a woman a bit further along quietly accompanies one earlier; peer companionship, NOT
  // expert/clinical advice. Identity-gated (mentor.* is in the P0 gate above). Messaging REUSES the DM
  // `Conversation` + dm.send/dm.messages, so every mentor message inherits crisis→banned→OpenAI
  // screening + the identity gate for free. ONE MentorPair row models both the opt-in POOL (status
  // 'seeking') and the active pair. The *_user_id fields are SERVER-ONLY accountability — pubPair
  // NEVER returns them. No free-text opt-in field (nothing unscreened); all text flows via dm.send.
  // ════════════════════════════════════════════════════════════════════════════════════════════
  function mentorAccess() {
    const ah = String(author_hash || '');
    const validId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
    const validHash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
    const good = (value: any) => value && !value.error && !value.failed && !value.partial && !value.truncated &&
      value.ok !== false && value.success !== false;
    const currentOwner = async () => {
      const actor = await withTimeout(base44.auth.me(), 4000, 'mentor-account').catch(() => null);
      return good(actor) && actor.id === me.id;
    };
    const { MentorPair: MP, Conversation: Conv, ConnectionPref, UserProfile } = base44.asServiceRole.entities;
    const myRole = (m: any) => m.mentor_hash === ah ? 'mentor' : m.mentee_hash === ah ? 'mentee' : '';
    const participant = (m: any) => {
      if (!good(m) || !validId(m.id) || (m.mentor_hash === ah && m.mentee_hash === ah)) return false;
      const role = myRole(m);
      const account = m[role + '_user_id'];
      return !!role && (account == null || account === me.id);
    };
    const readRows = async (entity: any, query: Record<string, unknown>, limit: number) => {
      const rows = await withTimeout(entity.filter(query, '-created_date', limit), 5000, 'mentor-lookup');
      if (!Array.isArray(rows) || !good(rows) || rows.length >= limit ||
          rows.some(row => !good(row) || !validId(row.id) || Object.entries(query).some(([k, v]) => row[k] !== v)) ||
          new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Unverified records');
      return rows;
    };
    const get = async (entity: any, id: string) => {
      const row = await withTimeout(entity.get(id), 4000, 'mentor-record');
      if (!good(row) || row.id !== id) throw new Error('Unverified record');
      return row;
    };
    const prefsFor = async (owner: string, other: string) => {
      const [prefRows, profiles] = await Promise.all([
        readRows(ConnectionPref, { user_id: owner }, 2),
        readRows(UserProfile, { user_id: owner }, 100),
      ]);
      const pref = prefRows[0] || {};
      const blocked = pref.blocked_hashes ?? [];
      if ((pref.mode ?? 'open') !== 'open' || !['any', 'season', 'stage'].includes(pref.reach ?? 'season') ||
          !Array.isArray(blocked) || blocked.some(value => typeof value !== 'string' || !value.trim()) ||
          blocked.includes(other)) return null;
      const stages = new Set(profiles.map(row => row.life_stage).filter(Boolean));
      if (stages.size !== 1) return null;
      const stage = [...stages][0];
      if (!['pregnancy', 'menopause', 'ttc', 'postpartum', 'perimenopause', 'reproductive',
        'pre-ttc', 'pregnant', 'pregnant-t1', 'pregnant-t2', 'pregnant-t3', 'post-menopause'].includes(stage)) return null;
      const seasons = new Set(profiles.map(row => row.life_season).filter(Boolean));
      const season = seasons.size === 1 ? [...seasons][0] : null;
      if ((pref.reach ?? 'season') === 'season' && !['steady', 'newbaby', 'perimenopause', 'caregiving'].includes(season)) return null;
      return { stage, season, reach: pref.reach ?? 'season' };
    };
    const eligible = async (otherOwner: string, otherHash: string, stage: string) => {
      if (!validId(otherOwner) || otherOwner === me.id || !validHash(otherHash) || otherHash === ah) return false;
      const [self, other] = await Promise.all([prefsFor(me.id, otherHash), prefsFor(otherOwner, ah)]);
      if (!self || !other || self.stage !== stage || other.stage !== stage) return false;
      if (self.reach === 'season' || other.reach === 'season') {
        return !!self.season && self.season === other.season;
      }
      return true;
    };
    const exactConversation = (c: any, m: any) => good(c) && validId(c.id) && c.a_hash === m.mentor_hash &&
      c.b_hash === m.mentee_hash && [c.a_hash, c.b_hash].includes(c.initiator_hash);
    const canMessage = async (m: any) => {
      if (m?.status !== 'active' || !validId(m.conversation_id) || m[myRole(m) + '_user_id'] !== me.id) return false;
      const other = myRole(m) === 'mentor' ? 'mentee' : 'mentor';
      const c = await get(Conv, m.conversation_id);
      return exactConversation(c, m) && c.status === 'active' && !c.blocked_by && !c.left_by &&
        await eligible(m[other + '_user_id'], m[other + '_hash'], m.season);
    };
    return { ah, MP, Conv, good, validId, validHash, currentOwner, myRole, participant, readRows, get,
      prefsFor, eligible, exactConversation, canMessage };
  }

  // A mentorship conversation requires both participants' current permission.
  // Anonymous direct chats retain their own existing consent path.
  async function mentorConversationAllowed(c: any): Promise<boolean> {
    const { MP, validId, good, readRows, participant, canMessage } = mentorAccess();
    if (!good(c) || !validId(c.id)) return false;
    try {
      const rows = await readRows(MP, { conversation_id: c.id }, 2);
      if (!rows.length) return c.context !== 'Mentorship — quietly accompanying each other';
      const pair = rows[0];
      return participant(pair) && pair.status === 'active' &&
        pair.mentor_hash === c.a_hash && pair.mentee_hash === c.b_hash && await canMessage(pair);
    } catch {
      return false;
    }
  }

  if (action.startsWith('mentor.')) {
    const { ah, MP, Conv, good, validId, validHash, currentOwner, myRole, participant, readRows, get,
      prefsFor, eligible, exactConversation, canMessage } = mentorAccess();
    const denied = () => Response.json({ ok: false, error: 'Pairing unavailable' }, { status: 403 });
    const failed = () => Response.json({ ok: false, error: 'Pairing unconfirmed' }, { status: 503 });
    if (!good(me) || user_id !== me.id || !validId(me.id) || !validHash(ah) ||
        (me.role === 'admin' && !await verifyIdentity(me.id, ah, String(p.device_secret || '')))) return denied();
    const nowISO = new Date().toISOString();
    const pubPair = (m: any, canMessage = false) => m && ({
      id: m.id, status: m.status,
      mentor_alias: canMessage || m.mentor_hash === ah ? botanicalAlias(m.mentor_hash) : '',
      mentee_alias: canMessage || m.mentee_hash === ah ? botanicalAlias(m.mentee_hash) : '',
      season: m.season || '', circle_key: m.circle_key || '',
      conversation_id: canMessage ? m.conversation_id : '',
      my_role: myRole(m), created_date: m.created_date,
    });
    const mine = async () => {
      const [mentor, mentee] = await Promise.all([
        readRows(MP, { mentor_hash: ah }, 50),
        readRows(MP, { mentee_hash: ah }, 50),
      ]);
      const rows = [...mentor, ...mentee].filter(row => ['seeking', 'active'].includes(row.status));
      if (rows.length > 1 || rows.some(row => !participant(row))) throw new Error('Ambiguous pairing');
      return rows[0] || null;
    };
    const exactFields = (row: any, values: Record<string, unknown>) =>
      good(row) && validId(row.id) && Object.entries(values).every(([key, value]) => row[key] === value);

    try {
      if (action === 'mentor.report' || action === 'mentor.end') {
        if (!validId(p.pair_id)) return denied();
        const pair = await get(MP, p.pair_id);
        if (!participant(pair)) return Response.json({ error: 'not found' }, { status: 404 });
        if (!await currentOwner()) return denied();
        if (action === 'mentor.report') return confirmReport(MP, pair.id, { reported: true });
        if (pair.status === 'ended') return Response.json({ ok: true, ended: true });
        if (!['active', 'seeking'].includes(pair.status)) return denied();
        if (pair.conversation_id) {
          if (!validId(pair.conversation_id)) return failed();
          const thread = await get(Conv, pair.conversation_id);
          if (!exactConversation(thread, pair) || !['active', 'left', 'blocked'].includes(thread.status)) return failed();
          if (thread.status === 'active') {
            if (!await currentOwner()) return denied();
            const closed = await withTimeout(Conv.update(thread.id, { status: 'left', left_by: ah }), 6000, 'mentor-close');
            if (!good(closed) || closed.id !== thread.id) return failed();
            const verified = await get(Conv, thread.id);
            if (!exactConversation(verified, pair) || verified.status !== 'left' || verified.left_by !== ah) return failed();
          }
        }
        if (!await currentOwner()) return denied();
        const updated = await withTimeout(MP.update(pair.id, {
          status: 'ended', ended_by: ah, ended_reason: 'left', last_activity_at: nowISO,
        }), 6000, 'mentor-end');
        if (!good(updated) || updated.id !== pair.id) return failed();
        const ended = await get(MP, pair.id);
        if (!participant(ended) || ended.status !== 'ended' || ended.ended_by !== ah) return failed();
        return Response.json({ ok: true, ended: true });
      }

      if (action !== 'mentor.mine' && action !== 'mentor.optin') return denied();
      const existing = await mine();
      if (action === 'mentor.mine' || existing) {
        const available = await canMessage(existing).catch(() => false);
        if (!await currentOwner()) return denied();
        return Response.json({ ok: true, pair: pubPair(existing, available),
          ...(action === 'mentor.optin' ? { existed: true } : {}) });
      }

      const role = p.role;
      if (!['mentor', 'mentee'].includes(role) || !validId(p.season) ||
          (p.circle_key && !validId(p.circle_key))) return denied();
      const self = await prefsFor(me.id, '');
      if (!self || self.stage !== p.season || !await currentOwner()) return denied();
      const other = role === 'mentor' ? 'mentee' : 'mentor';
      const pool = await readRows(MP, { status: 'seeking', seeking_role: other, season: self.stage }, 30);
      const myFields = {
        [role + '_hash']: ah, [role + '_alias']: botanicalAlias(ah), [role + '_user_id']: me.id,
      };
      // An unverified candidate is never activated. Avoid an unbounded series of profile reads.
      for (const candidate of pool.slice(0, 5)) {
        const otherOwner = candidate[other + '_user_id'];
        const otherHash = candidate[other + '_hash'];
        if (candidate[role + '_hash'] || candidate[role + '_user_id'] || candidate.conversation_id ||
            (p.circle_key || '') !== (candidate.circle_key || '') ||
            !await eligible(otherOwner, otherHash, self.stage)) continue;
        const match = await get(MP, candidate.id);
        if (!exactFields(match, { status: 'seeking', seeking_role: other, season: self.stage,
          [other + '_hash']: otherHash, [other + '_user_id']: otherOwner }) ||
            match[role + '_hash'] || match[role + '_user_id'] || match.conversation_id ||
            (p.circle_key || '') !== (match.circle_key || '')) continue;
        const mentor_hash = role === 'mentor' ? ah : otherHash;
        const mentee_hash = role === 'mentee' ? ah : otherHash;
        const threads = await Promise.all([
          readRows(Conv, { a_hash: mentor_hash, b_hash: mentee_hash }, 10),
          readRows(Conv, { a_hash: mentee_hash, b_hash: mentor_hash }, 10),
        ]);
        // A prior decline, block, departure or pending invitation cannot be bypassed by pairing.
        if (threads.some(rows => rows.length)) continue;
        if (!await eligible(otherOwner, otherHash, self.stage) || !await currentOwner()) return denied();
        const conversation = {
          a_hash: mentor_hash, b_hash: mentee_hash,
          a_alias: botanicalAlias(mentor_hash), b_alias: botanicalAlias(mentee_hash),
          initiator_hash: ah, context: 'Mentorship — quietly accompanying each other', status: 'active',
        };
        const created = await withTimeout(Conv.create(conversation), 6000, 'mentor-conversation');
        if (!exactFields(created, conversation)) return failed();
        const confirmed = await get(Conv, created.id);
        if (!exactFields(confirmed, conversation)) return failed();
        const before = await get(MP, match.id);
        if (!exactFields(before, { status: 'seeking', seeking_role: other, season: self.stage,
          [other + '_hash']: otherHash, [other + '_user_id']: otherOwner }) ||
            before[role + '_hash'] || before[role + '_user_id'] || before.conversation_id ||
            !await eligible(otherOwner, otherHash, self.stage) || !await currentOwner()) return failed();
        const patch = {
          ...myFields, status: 'active', conversation_id: created.id, last_activity_at: nowISO, seeking_role: '',
        };
        const updated = await withTimeout(MP.update(match.id, patch), 6000, 'mentor-pair');
        if (!good(updated) || updated.id !== match.id) return failed();
        const pair = await get(MP, match.id);
        if (!exactFields(pair, patch) || !participant(pair) || !await canMessage(pair) || !await currentOwner()) return failed();
        return Response.json({ ok: true, pair: pubPair(pair, true), matched: true });
      }

      const latest = await prefsFor(me.id, '');
      if (!latest || latest.stage !== self.stage || await mine() || !await currentOwner()) return failed();
      const half = { ...myFields, status: 'seeking', seeking_role: role, season: self.stage,
        circle_key: p.circle_key || '', last_activity_at: nowISO };
      const created = await withTimeout(MP.create(half), 6000, 'mentor-seek');
      if (!exactFields(created, half)) return failed();
      const confirmed = await get(MP, created.id);
      if (!exactFields(confirmed, half) || !participant(confirmed) || !await currentOwner()) return failed();
      return Response.json({ ok: true, pair: pubPair(confirmed), seeking: true });
    } catch {
      return failed();
    }
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // MEMBER-CREATED CLUBS (F2, 2026-08-06). SHIPPED BEHIND CLUBS_USER_CREATE_ENABLED=false until the
  // OSA/ICO legal floor is verified. The floor, baked in here:
  //   • NAMED OWNER — host_user_id (the accountable person behind the anonymous host_hash); SERVER-ONLY,
  //     never returned by pubClub. Set on create from the authenticated me.id.
  //   • PROACTIVE SCREENING — name + line + intro run through crisis→banned→OpenAI BEFORE the club exists.
  //   • REACTIVE REMOVAL — club.report → report_count auto-hide at AUTOHIDE_THRESHOLD; club.remove
  //     (OWNER via verified identity, OR admin) → archived + hidden + removed_reason.
  //   • 18+ AgeGate (client, all Community) · anonymous + NO location (data minimisation).
  // Club POSTS/COMMENTS reuse the existing post/comment actions (already screened + reportable).
  // ════════════════════════════════════════════════════════════════════════════════════════════
  if (action.startsWith('club.')) {
    const ah = String(author_hash || '');
    const sbc = base44.asServiceRole;
    const Club = sbc.entities.Club;
    const isAdmin = me.role === 'admin';
    // screen a club's OWN words before it can exist (same floor as posts/DMs)
    const screenClub = async (text: string): Promise<{ ok: boolean; reason?: string }> => {
      const t = String(text || '');
      if (!t.trim()) return { ok: true };
      if (isCrisis(t)) return { ok: false, reason: 'crisis' };
      if (localScreen(t).remove) return { ok: false, reason: 'unkind' };
      const ai = await dmOpenaiModerate(t);
      if (ai.available && ai.flagged) {
        const hit = DM_REMOVE_CATEGORIES.filter((cat) => ai.categories[cat]);
        const onlySexual = hit.length > 0 && hit.every((cat) => cat.startsWith('sexual')) && !hit.includes('sexual/minors');
        if (hit.length > 0 && !(onlySexual && dmIsHealthContext(t))) return { ok: false, reason: 'flagged' };
      }
      return { ok: true };
    };
    // what a client may see — NEVER host_user_id (server-only accountability).
    const pubClub = (c: any) => c && ({
      id: c.id, club_key: c.club_key, name: c.name, line: c.line, category: c.category,
      host: c.host, host_alias: botanicalAlias(c.host_hash), privacy: c.privacy, status: c.status,
      intro: c.intro || '', hidden: !!c.hidden, mine: c.host_hash === ah, created_date: c.created_date,
    });

    // — club.create: a member starts a Club. Gated + identity-proven owner + full screening. —
    if (action === 'club.create') {
      if (!CLUBS_USER_CREATE_ENABLED && !isAdmin) return Response.json({ ok: false, disabled: true, message: 'Starting your own space is coming soon — for now, join one of the hosted circles.' }, { status: 200 });
      const proven = isAdmin || await verifyIdentity(me.id, ah, String(p.device_secret || ''));
      if (!proven) return Response.json({ error: 'identity' }, { status: 403 });
      const name = String(p.name || '').slice(0, 80).trim();
      const line = String(p.line || '').slice(0, 160).trim();
      const intro = String(p.intro || '').slice(0, 600).trim();
      const category = ['Reading', 'Together', 'Games'].includes(String(p.category)) ? String(p.category) : 'Together';
      if (!name || name.length < 2) return Response.json({ error: 'name required' }, { status: 400 });
      const sc = await screenClub(`${name}\n${line}\n${intro}`);
      if (!sc.ok) return Response.json({ ok: false, held: true, reason: sc.reason, message: sc.reason === 'crisis' ? "It sounds like you're carrying something heavy — you don't have to hold it alone." : "That didn't pass our community care rules — try describing your space more gently." }, { status: 200 });
      const mineRows = await withTimeout(Club.filter({ host: 'member' }, '-created_date', 300), 5000, 'club-mine').catch(() => []);
      const myToday = (mineRows || []).filter((c: any) => c.host_hash === ah && (c.created_date || '') >= startOfTodayISO());
      if (myToday.length >= 3) return Response.json({ ok: false, message: "You've started a few spaces today — give them room to grow first." }, { status: 200 });
      const club_key = `member-${Date.now().toString(36)}-${Math.abs(ah.charCodeAt(0) || 65).toString(36)}`.slice(0, 48);
      const created = await withTimeout(Club.create({
        club_key, name, line, intro, category, host: 'member', host_hash: ah, host_user_id: me.id,
        privacy: 'open', status: 'forming', hidden: false, report_count: 0,
      }), 6000, 'club-create').catch((e: any) => { console.error('club.create failed:', e?.message || e); return null; });
      if (!created) return Response.json({ error: 'create failed' }, { status: 500 });
      return Response.json({ ok: true, club: pubClub(created) }, { status: 200 });
    }

    // — club.report: flag a whole Club; auto-hide at AUTOHIDE_THRESHOLD (reactive removal). —
    if (action === 'club.report') {
      const id = String(p.club_id || '');
      const c = await withTimeout(Club.get(id), 3000, 'club-get').catch(() => null);
      if (!c || c.id !== id) return Response.json({ error: 'not found' }, { status: 404 });
      const report_count = (c.report_count || 0) + 1;
      const hidden = !!c.hidden || report_count >= AUTOHIDE_THRESHOLD;
      return confirmReport(Club, id, { report_count, hidden, ...(hidden && !c.hidden ? { removed_reason: "reported" } : {}) });
    }

    // — club.remove: the OWNER (identity-verified) or an ADMIN removes the Club. —
    if (action === 'club.remove') {
      const id = String(p.club_id || '');
      const c = await withTimeout(Club.get(id), 3000, 'club-getr').catch(() => null);
      if (!c) return Response.json({ error: 'not found' }, { status: 404 });
      const ownerProven = c.host_hash === ah && (isAdmin || await verifyIdentity(me.id, ah, String(p.device_secret || '')));
      if (!ownerProven && !isAdmin) return Response.json({ error: 'forbidden' }, { status: 403 });
      await withTimeout(Club.update(id, { status: 'archived', hidden: true, removed_reason: (isAdmin && c.host_hash !== ah) ? 'admin' : 'owner-left' }), 6000, 'club-remove').catch(() => {});
      return Response.json({ ok: true, removed: true }, { status: 200 });
    }

    return Response.json({ error: 'unknown club action' }, { status: 400 });
  }

  // ── WEB PUSH subscribe/unsubscribe (F3). Stores THIS device's push subscription against the
  //    subscriber's identity-proven anonymous author_hash; Community pushes target that hash. ──
  if (action.startsWith('push.')) {
    const ah = String(author_hash || '');
    const PS = base44.asServiceRole.entities.PushSubscription;
    if (action === 'push.subscribe') {
      if (!ah) return Response.json({ error: 'author_hash required' }, { status: 400 });
      const sub = p.subscription || {};
      const endpoint = String(sub.endpoint || '').slice(0, 800);
      const p256dh = String(sub.keys?.p256dh || '').slice(0, 200);
      const auth = String(sub.keys?.auth || '').slice(0, 200);
      const platform = String(p.platform || 'web').slice(0, 20);
      if (!endpoint || !p256dh || !auth) return Response.json({ error: 'bad subscription' }, { status: 400 });
      const existing = await withTimeout(PS.filter({ endpoint }, '-created_date', 1), 5000, 'ps-dedup').catch(() => []);
      if (Array.isArray(existing) && existing[0]) {
        await PS.update(existing[0].id, { user_id: me.id, author_hash: ah, p256dh, auth, platform, active: true }).catch(() => {});
        return Response.json({ ok: true, updated: true }, { status: 200 });
      }
      const created = await withTimeout(PS.create({ user_id: me.id, author_hash: ah, endpoint, p256dh, auth, platform, active: true }), 6000, 'ps-create').catch((e: any) => { console.error('push.subscribe failed:', e?.message || e); return null; });
      if (!created) return Response.json({ error: 'subscribe failed' }, { status: 500 });
      return Response.json({ ok: true, subscribed: true }, { status: 200 });
    }
    if (action === 'push.unsubscribe') {
      const endpoint = String(p.endpoint || '').slice(0, 800);
      if (!endpoint) return Response.json({ error: 'endpoint required' }, { status: 400 });
      const rows = await withTimeout(PS.filter({ endpoint }, '-created_date', 3), 5000, 'ps-un').catch(() => []);
      for (const r of (rows || [])) await PS.update(r.id, { active: false }).catch(() => {});
      return Response.json({ ok: true, unsubscribed: true }, { status: 200 });
    }
    return Response.json({ error: 'unknown push action' }, { status: 400 });
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // TOGETHER — weekly shared activities (challenge / watch-along). AGGREGATE-ONLY + k-anon: progress
  // and who's-in are COUNTS of GoalContribution rows (tap:<id> = a step, taj:<id> = a join), never a
  // per-person score or rank. The week's curated activities are seeded idempotently on first read.
  // ════════════════════════════════════════════════════════════════════════════════════════════
  if (action.startsWith('together.')) {
    const sbt = base44.asServiceRole;
    const TA = sbt.entities.TogetherActivity;
    const GC = sbt.entities.GoalContribution;
    const wk = weekKeyMonday();
    const ep = weekEpoch(wk);
    const ah = String(author_hash || '');

    const ensure = async () => {
      let rows: any[] = await withTimeout(TA.filter({ week_key: wk }, '-created_date', 50), 4000, 'ta-list').catch(() => []);
      rows = Array.isArray(rows) ? rows : [];
      const chal = TA_CHALLENGES[((ep % TA_CHALLENGES.length) + TA_CHALLENGES.length) % TA_CHALLENGES.length];
      const watch = TA_WATCH[((ep % TA_WATCH.length) + TA_WATCH.length) % TA_WATCH.length];
      const want = [{ kind: 'challenge', ...chal }, { kind: 'watchalong', ...watch }];
      for (const w of want) {
        if (!rows.some((r) => r.slug === w.slug && r.week_key === wk)) {
          const created = await withTimeout(TA.create({ week_key: wk, status: 'open', ...w }), 6000, 'ta-seed').catch(() => null);
          if (created) rows.push(created);
        }
      }
      const seen = new Set<string>();
      return rows.filter((r) => { if (seen.has(r.slug)) return false; seen.add(r.slug); return true; });
    };

    if (action === 'together.current') {
      const acts = await ensure();
      const out: any[] = [];
      for (const a of acts) {
        const steps: any[] = await withTimeout(GC.filter({ goal_key: `tap:${a.id}` }, '-created_date', 4000), 3500, 'ta-steps').catch(() => []);
        const joins: any[] = await withTimeout(GC.filter({ goal_key: `taj:${a.id}` }, '-created_date', 2000), 3000, 'ta-joins').catch(() => []);
        const stepRows = Array.isArray(steps) ? steps : [];
        const joinRows = Array.isArray(joins) ? joins : [];
        const participants = new Set([...stepRows, ...joinRows].map((r) => r.author_hash)).size;
        let joined = false, steppedToday = false;
        if (ah) {
          joined = joinRows.some((r) => r.author_hash === ah) || stepRows.some((r) => r.author_hash === ah);
          const since = startOfTodayISO();
          steppedToday = stepRows.some((r) => r.author_hash === ah && (r.created_date || '') >= since);
        }
        out.push({
          id: a.id, kind: a.kind, slug: a.slug, title: a.title, blurb: a.blurb,
          unit: a.unit || '', goal: a.goal || 0, schedule: a.schedule || '', cta_room: a.cta_room || 'lounge',
          progress: stepRows.length, participants, joined, steppedToday,
        });
      }
      return Response.json({ ok: true, week_key: wk, activities: out }, { status: 200 });
    }

    if (!ah) return Response.json({ error: 'author_hash required' }, { status: 400 });
    const activity_id = String(p.activity_id || '');
    if (!activity_id) return Response.json({ error: 'activity_id required' }, { status: 400 });

    if (action === 'together.join') {
      const existing = await withTimeout(GC.filter({ goal_key: `taj:${activity_id}`, author_hash: ah }, '-created_date', 5), 3000, 'ta-j').catch(() => []);
      if (!(Array.isArray(existing) && existing.length)) {
        await withTimeout(GC.create({ goal_key: `taj:${activity_id}`, moment: 'join', author_hash: ah }), 6000, 'ta-jc').catch(() => {});
      }
      return Response.json({ ok: true, joined: true }, { status: 200 });
    }

    if (action === 'together.step') {
      // per-device daily cap keeps the collective count honest without a leaderboard
      const since = startOfTodayISO();
      const mine: any[] = await withTimeout(GC.filter({ goal_key: `tap:${activity_id}`, author_hash: ah }, '-created_date', 30), 3000, 'ta-s').catch(() => []);
      const today = (Array.isArray(mine) ? mine : []).filter((r) => (r.created_date || '') >= since).length;
      if (today >= 5) return Response.json({ ok: true, capped: true }, { status: 200 });
      await withTimeout(GC.create({ goal_key: `tap:${activity_id}`, moment: 'step', author_hash: ah }), 6000, 'ta-sc').catch(() => {});
      const j = await withTimeout(GC.filter({ goal_key: `taj:${activity_id}`, author_hash: ah }, '-created_date', 5), 3000, 'ta-j2').catch(() => []);
      if (!(Array.isArray(j) && j.length)) await withTimeout(GC.create({ goal_key: `taj:${activity_id}`, moment: 'join', author_hash: ah }), 6000, 'ta-jc2').catch(() => {});
      return Response.json({ ok: true, added: true }, { status: 200 });
    }

    return Response.json({ error: 'unknown together action' }, { status: 400 });
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // GAMES MULTIPLAYER — async turn-based matches vs a real (anonymous) woman. Server-authoritative:
  // every move is validated + the board mutated here, so a client can't cheat or read another match.
  // No free-text — only preset emotes. Block/report/forfeit on every match. 18+ inherited (AgeGate).
  // ════════════════════════════════════════════════════════════════════════════════════════════
  if (action.startsWith('game.')) {
    const sbg = base44.asServiceRole;
    const GM = sbg.entities.GameMatch;
    const ah = String(author_hash || '');
    if (!ah) return Response.json({ error: 'author_hash required' }, { status: 400 });
    const myAlias = String(p.alias || '').slice(0, 48);
    const nowISO = new Date().toISOString();

    const pub = (m: any) => {
      const iAm = m.a_hash === ah ? 'a' : (m.b_hash === ah ? 'b' : null);
      return {
        id: m.id, game: m.game, status: m.status, board: m.board || newBoard(m.game),
        turn: m.turn, winner: m.winner || '', move_count: m.move_count || 0,
        a_alias: m.a_alias || '', b_alias: m.b_alias || '', a_emote: m.a_emote || '', b_emote: m.b_emote || '',
        invite: !!m.invite, room: m.room || '', reported: !!m.reported,
        iAm, myTurn: !!iAm && m.status === 'active' && m.turn === iAm,
        opponent_alias: iAm === 'a' ? (m.b_alias || '') : (m.a_alias || ''),
        last_move_at: m.last_move_at || '',
      };
    };

    // matchmaking: join a waiting public match (not mine), else create one
    if (action === 'game.find') {
      const game = p.game === 'tictactoe' ? 'tictactoe' : 'connect4';
      const waiting: any[] = await withTimeout(GM.filter({ game, status: 'waiting', invite: false }, '-created_date', 40), 4000, 'gm-find').catch(() => []);
      const open = (Array.isArray(waiting) ? waiting : []).find((m) => m.a_hash !== ah && !m.b_hash);
      if (open) {
        await withTimeout(GM.update(open.id, { b_hash: ah, b_alias: myAlias, status: 'active', turn: 'a', last_move_at: nowISO }), 6000, 'gm-join').catch(() => {});
        const fresh = await GM.get(open.id).catch(() => ({ ...open, b_hash: ah, b_alias: myAlias, status: 'active' }));
        return Response.json({ ok: true, match: pub(fresh) }, { status: 200 });
      }
      const created = await withTimeout(GM.create({ game, status: 'waiting', a_hash: ah, a_alias: myAlias, board: newBoard(game), turn: 'a', winner: '', move_count: 0, invite: false, last_move_at: nowISO }), 6000, 'gm-create').catch(() => null);
      if (!created) return Response.json({ error: 'create failed' }, { status: 500 });
      return Response.json({ ok: true, match: pub(created), waiting: true }, { status: 200 });
    }

    // invite a room-mate — a private waiting match joined by its id
    if (action === 'game.invite') {
      const game = p.game === 'tictactoe' ? 'tictactoe' : 'connect4';
      const created = await withTimeout(GM.create({ game, status: 'waiting', a_hash: ah, a_alias: myAlias, board: newBoard(game), turn: 'a', winner: '', move_count: 0, invite: true, room: String(p.room || '').slice(0, 40), last_move_at: nowISO }), 6000, 'gm-inv').catch(() => null);
      if (!created) return Response.json({ error: 'create failed' }, { status: 500 });
      return Response.json({ ok: true, match: pub(created) }, { status: 200 });
    }

    if (action === 'game.join') {
      const m = await withTimeout(GM.get(String(p.match_id || '')), 3000, 'gm-get').catch(() => null);
      if (!m) return Response.json({ error: 'not found' }, { status: 404 });
      if (m.a_hash === ah) return Response.json({ ok: true, match: pub(m) }, { status: 200 });   // it's yours
      if (m.status !== 'waiting' || m.b_hash) return Response.json({ error: 'unavailable', message: 'That game’s already been joined.' }, { status: 200 });
      await withTimeout(GM.update(m.id, { b_hash: ah, b_alias: myAlias, status: 'active', turn: 'a', last_move_at: nowISO }), 6000, 'gm-j').catch(() => {});
      const fresh = await GM.get(m.id).catch(() => ({ ...m, b_hash: ah, b_alias: myAlias, status: 'active' }));
      return Response.json({ ok: true, match: pub(fresh) }, { status: 200 });
    }

    if (action === 'game.state') {
      const m = await withTimeout(GM.get(String(p.match_id || '')), 3000, 'gm-get').catch(() => null);
      if (!m || (m.a_hash !== ah && m.b_hash !== ah)) return Response.json({ error: 'not found' }, { status: 404 });
      return Response.json({ ok: true, match: pub(m) }, { status: 200 });
    }

    // my active/waiting matches (for the list + "your turn" nudge)
    if (action === 'game.mine') {
      const all: any[] = await withTimeout(GM.filter({}, '-last_move_at', 200), 4000, 'gm-mine').catch(() => []);
      const mine = (Array.isArray(all) ? all : []).filter((m) => (m.a_hash === ah || m.b_hash === ah) && m.status !== 'abandoned').slice(0, 30);
      return Response.json({ ok: true, matches: mine.map(pub) }, { status: 200 });
    }

    // THE move — server validates turn + legality, mutates the board, detects a win/draw
    if (action === 'game.move') {
      const m = await withTimeout(GM.get(String(p.match_id || '')), 3000, 'gm-get').catch(() => null);
      if (!m || (m.a_hash !== ah && m.b_hash !== ah)) return Response.json({ error: 'not found' }, { status: 404 });
      if (m.status !== 'active') return Response.json({ error: 'not active', match: pub(m) }, { status: 200 });
      const iAm = m.a_hash === ah ? 'a' : 'b';
      if (m.turn !== iAm) return Response.json({ error: 'not your turn', match: pub(m) }, { status: 200 });
      const mark = iAm === 'a' ? '1' : '2';
      const board0 = m.board || newBoard(m.game);
      const spot = Number(p.spot);
      const next = m.game === 'tictactoe' ? tttPlace(board0, spot, mark) : c4Drop(board0, spot, mark);
      if (!next) return Response.json({ error: 'illegal move', match: pub(m) }, { status: 200 });
      const win = m.game === 'tictactoe' ? tttWinner(next) : c4Winner(next);
      let status = 'active', winner = '', turn = iAm === 'a' ? 'b' : 'a';
      if (win) { status = 'finished'; winner = win === '1' ? 'a' : 'b'; }
      else if (boardFull(next)) { status = 'finished'; winner = 'draw'; }
      await withTimeout(GM.update(m.id, { board: next, turn, status, winner, move_count: (m.move_count || 0) + 1, last_move_at: nowISO }), 6000, 'gm-mv').catch(() => {});
      return Response.json({ ok: true, match: pub({ ...m, board: next, turn, status, winner, move_count: (m.move_count || 0) + 1 }) }, { status: 200 });
    }

    // preset emote only (no free text ever)
    if (action === 'game.emote') {
      const m = await withTimeout(GM.get(String(p.match_id || '')), 3000, 'gm-get').catch(() => null);
      if (!m || (m.a_hash !== ah && m.b_hash !== ah)) return Response.json({ error: 'not found' }, { status: 404 });
      const emote = String(p.emote || '');
      if (!GAME_EMOTES.includes(emote)) return Response.json({ error: 'bad emote' }, { status: 400 });
      const patch = m.a_hash === ah ? { a_emote: emote } : { b_emote: emote };
      await withTimeout(GM.update(m.id, patch), 6000, 'gm-em').catch(() => {});
      return Response.json({ ok: true }, { status: 200 });
    }

    if (action === 'game.forfeit') {
      const m = await withTimeout(GM.get(String(p.match_id || '')), 3000, 'gm-get').catch(() => null);
      if (!m || (m.a_hash !== ah && m.b_hash !== ah)) return Response.json({ error: 'not found' }, { status: 404 });
      const iAm = m.a_hash === ah ? 'a' : 'b';
      const patch = m.status === 'waiting' ? { status: 'abandoned' } : { status: 'finished', winner: iAm === 'a' ? 'b' : 'a' };
      await withTimeout(GM.update(m.id, patch), 6000, 'gm-ff').catch(() => {});
      return Response.json({ ok: true }, { status: 200 });
    }

    if (action === 'game.report') {
      const id = String(p.match_id || '');
      const m = await withTimeout(GM.get(id), 3000, 'gm-get').catch(() => null);
      if (!m || m.id !== id || (m.a_hash !== ah && m.b_hash !== ah)) return Response.json({ error: 'not found' }, { status: 404 });
      return confirmReport(GM, id, { reported: true });
    }

    // A game contains anonymous hashes only. It can open an existing accepted thread;
    // playing together never grants consent to create, activate or reopen a conversation.
    if (action === 'game.chat') {
      const unavailable = () => Response.json({ ok: false, blocked: true, message: 'Chat isn’t available for this match.' });
      const validId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
      const validHash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
      const good = (value: any) => value && !value.error && !value.failed && !value.partial &&
        value.ok !== false && value.success !== false;
      if (!good(me) || me.id !== user_id || !validId(me.id) || !validHash(ah) || !validId(p.match_id) ||
          (me.role === 'admin' && !await verifyIdentity(me.id, ah, String(p.device_secret || '')))) return unavailable();
      try {
        const match = await withTimeout(GM.get(p.match_id), 4000, 'gc-match');
        if (!good(match) || match.id !== p.match_id || !['active', 'finished'].includes(match.status) ||
            !validHash(match.a_hash) || !validHash(match.b_hash) || match.a_hash === match.b_hash ||
            ![match.a_hash, match.b_hash].includes(ah)) return unavailable();
        const other = match.a_hash === ah ? match.b_hash : match.a_hash;
        const { Conversation, ConnectionPref } = sbg.entities;
        const [prefs, forward, reverse] = await Promise.all([
          withTimeout(ConnectionPref.filter({ user_id: me.id }, '-created_date', 2), 5000, 'gc-prefs'),
          withTimeout(Conversation.filter({ a_hash: ah, b_hash: other }, '-created_date', 2), 5000, 'gc-forward'),
          withTimeout(Conversation.filter({ a_hash: other, b_hash: ah }, '-created_date', 2), 5000, 'gc-reverse'),
        ]);
        if (![prefs, forward, reverse].every(rows => Array.isArray(rows) && good(rows) && rows.length <= 1) ||
            forward.length + reverse.length !== 1) return unavailable();
        const pref = prefs[0];
        const blocked = pref?.blocked_hashes ?? [];
        if ((prefs.length && (!good(pref) || pref.user_id !== me.id || !validId(pref.id))) ||
            (pref?.mode ?? 'open') !== 'open' || !['any', 'season', 'stage'].includes(pref?.reach ?? 'season') ||
            !Array.isArray(blocked) || blocked.some(hash => typeof hash !== 'string' || !hash.trim()) ||
            blocked.includes(other)) return unavailable();
        const thread = forward[0] || reverse[0];
        const actor = await withTimeout(base44.auth.me(), 4000, 'gc-account');
        if (!good(actor) || actor.id !== me.id || !good(thread) || !validId(thread.id) ||
            thread.status !== 'active' || thread.left_by || thread.blocked_by ||
            thread.a_hash !== (forward.length ? ah : other) || thread.b_hash !== (forward.length ? other : ah) ||
            ![ah, other].includes(thread.initiator_hash) || !await mentorConversationAllowed(thread)) return unavailable();
        return Response.json({ ok: true, conversation_id: thread.id, other_hash: other, other_alias: botanicalAlias(other) });
      } catch {
        return unavailable();
      }
    }

    return Response.json({ error: 'unknown game action' }, { status: 400 });
  }

  // ── reading activity (Books & Book Clubs) — handled before the author_hash guard since the
  // aggregate reads don't need it. asServiceRole; only author_hash + book/chapter ever stored. ──
  if (action === 'readingActivity.record' || action === 'readingActivity.cohort' || action === 'readingActivity.prediction') {
    const sbr = base44.asServiceRole;
    const book_id = String(p.book_id || '').trim().slice(0, 128);
    const chapter_index = Number(p.chapter_index);
    if (!book_id || !Number.isFinite(chapter_index)) return Response.json({ error: 'book_id + chapter_index required' }, { status: 400 });

    const prediction = action === 'readingActivity.prediction' || (action === 'readingActivity.record' && p.kind === 'prediction');
    if (prediction && (user_id !== me.id || p.book_id !== book_id || p.chapter_index !== chapter_index ||
        !Number.isSafeInteger(chapter_index) || chapter_index < 0)) {
      return Response.json({ error: 'Invalid reading request' }, { status: 400 });
    }

    if (action === 'readingActivity.record') {
      const kind = String(p.kind || '').trim();
      if (!author_hash || !READING_KINDS.includes(kind)) return Response.json({ error: 'author_hash + valid kind required' }, { status: 400 });
      if (kind === 'prediction') {
        if (!prediction || !await verifyIdentity(me.id, author_hash, p.device_secret) || !/^[a-f0-9]{64}$/.test(author_hash)) {
          return Response.json({ error: 'Reading identity unavailable' }, { status: 403 });
        }
        if (typeof p.body !== 'string' || !p.body.trim() || p.body.length > 600) {
          return Response.json({ error: 'Invalid hunch' }, { status: 400 });
        }
        const screen = localScreen(p.body);
        if (screen.crisis) return Response.json({ ok: false, intercept: true });
        if (!screen.ok) return Response.json({ ok: false, error: 'Hunch held' }, { status: 400 });
      }
      const rbody = kind === 'progress' ? '' : String(p.body || '').slice(0, 600);
      const created = await withTimeout(sbr.entities.ReadingActivity.create({ author_hash: String(author_hash), book_id, chapter_index, kind, body: rbody, hidden: false }), 6000, 'ra-create')
        .catch((e: any) => { console.error('readingActivity.record failed:', e?.message || e); return null; });
      if (!created) return Response.json({ error: 'Write failed' }, { status: 500 });
      if (kind === 'prediction') {
        if (!created.id || created.error || created.ok === false || created.success === false || created.author_hash !== author_hash ||
            created.kind !== kind || created.book_id !== book_id || created.chapter_index !== chapter_index ||
            created.body !== rbody || created.hidden !== false) {
          return Response.json({ error: 'Hunch unconfirmed' }, { status: 503 });
        }
        return Response.json({ ok: true, recorded: true, screened: true, book_id, chapter_index });
      }
      return Response.json({ ok: true });
    }
    if (action === 'readingActivity.cohort') {
      const rows = await withTimeout(sbr.entities.ReadingActivity.filter({ book_id, kind: 'progress', hidden: false }, '-created_date', 1000), 4000, 'ra-cohort').catch(() => []);
      const hashes = new Set<string>();
      for (const r of (Array.isArray(rows) ? rows : [])) {
        if (r && typeof r.chapter_index === 'number' && r.chapter_index >= chapter_index && r.author_hash) hashes.add(String(r.author_hash));
      }
      const n = hashes.size;
      return Response.json({ ok: true, count: n >= READING_K_FLOOR ? n : null });
    }
    // Derive the block list from the signed-in reader, never from the request.
    // Hold the reveal on failed reads, including an unverifiable preference row.
    const [rows, prefs] = await Promise.all([
      withTimeout(sbr.entities.ReadingActivity.filter({ book_id, chapter_index, kind: 'prediction', hidden: false }, '-created_date', 400), 4000, 'ra-pred'),
      withTimeout(sbr.entities.ConnectionPref.filter({ user_id: me.id }, '-created_date', 1), 4000, 'ra-prefs'),
    ]).catch(() => [null, null]);
    const blocked = prefs?.[0]?.blocked_hashes ?? [];
    if (!Array.isArray(rows) || !Array.isArray(prefs) || prefs.length > 1 ||
        prefs.some((row: any) => !row?.id || row.user_id !== me.id || row.error || row.ok === false || row.success === false) ||
        !Array.isArray(blocked) || blocked.some((hash: any) => typeof hash !== 'string' || !hash.trim())) {
      return Response.json({ error: 'Reading room unavailable' }, { status: 503 });
    }
    const hiddenAuthors = new Set(blocked);
    const seen = new Set<string>(); const lines: string[] = [];
    for (const r of rows) {
      // Older guesses predate server screening. Apply the same rules on every read.
      if (!r?.id || r.error || r.ok === false || r.success === false ||
          r.kind !== 'prediction' || r.hidden !== false || r.book_id !== book_id ||
          r.chapter_index !== chapter_index || typeof r.author_hash !== 'string' || !r.author_hash.trim() ||
          hiddenAuthors.has(r.author_hash) || seen.has(r.author_hash) ||
          typeof r.body !== 'string' || !r.body.trim() || r.body.length > 600 || !localScreen(r.body).ok) continue;
      seen.add(r.author_hash);
      lines.push(r.body);
    }
    return Response.json({ ok: true, screened: true, book_id, chapter_index, lines: lines.length >= READING_K_FLOOR ? lines : [] });
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // BROADCAST NOTES (P1 fix, 2026-07-14) — EventPod "go-together" notes + BuddyRead buddy notes are
  // short free-text shown to OTHER women, so they must be SCREENED before they're stored and be
  // REPORTABLE (previously they were written straight to the entity with only a client crisis check
  // and had no report path). note.create screens the note through the SAME pipeline as dm.send
  // (crisis floor → banned floor → OpenAI) then creates the row asServiceRole; the entities' create
  // is locked to admin so the screen can't be bypassed. A crisis note routes the writer to support
  // and is NOT stored; an unkind/flagged note still lets her JOIN (the row is created) but WITHOUT
  // the note (held, never broadcast). note.report +1s report_count and auto-hides past the threshold.
  if (action === 'note.create' || action === 'note.report') {
    const sbn = base44.asServiceRole;
    const noteKind = p.note_kind === 'buddy' ? 'buddy' : 'pod';
    const Ent = noteKind === 'buddy' ? sbn.entities.BuddyRead : sbn.entities.EventPod;

    if (action === 'note.report') {
      const row_id = String(p.row_id || '');
      if (!row_id || !['pod', 'buddy'].includes(p.note_kind)) return Response.json({ error: 'row_id required' }, { status: 400 });
      const row = await withTimeout(Ent.get(row_id), 3000, 'note-get').catch(() => null);
      if (!row || row.id !== row_id) return Response.json({ error: 'not found' }, { status: 404 });
      const report_count = (row.report_count || 0) + 1;
      const hidden = !!row.hidden || report_count >= AUTOHIDE_THRESHOLD;
      return confirmReport(Ent, row_id, { report_count, hidden });
    }

    // note.create
    const ah = String(author_hash || '');
    if (!ah) return Response.json({ error: 'author_hash required' }, { status: 400 });
    const alias = String(p.alias || '').slice(0, 48) || (noteKind === 'buddy' ? 'A reader' : 'A woman going');
    const rawNote = String(p.note || '').trim().slice(0, noteKind === 'buddy' ? 240 : 160);

    // ── SCREEN BEFORE STORE (same order as dm.send) ──
    let noteHeld = false, heldReason = '', noteOut = rawNote;
    if (rawNote) {
      if (isCrisis(rawNote)) return Response.json({ ok: false, intercept: true }, { status: 200 });
      const ls = localScreen(rawNote);
      if (ls.remove) { noteHeld = true; heldReason = 'unkind'; noteOut = ''; }
      else {
        const ai = await dmOpenaiModerate(rawNote);
        if (ai.available && ai.flagged) {
          const hit = DM_REMOVE_CATEGORIES.filter((cat) => ai.categories[cat]);
          const onlySexual = hit.length > 0 && hit.every((cat) => cat.startsWith('sexual')) && !hit.includes('sexual/minors');
          if (hit.length > 0 && !(onlySexual && dmIsHealthContext(rawNote))) { noteHeld = true; heldReason = 'flagged'; noteOut = ''; }
        }
      }
    }

    // NB: report_count is intentionally NOT set on create — the entity default (0) + note.report's
    // (row.report_count || 0) handle it, so create never writes a field that may not be in the
    // schema yet during a deploy gap.
    const base: Record<string, unknown> = { author_hash: ah, alias, note: noteOut, hidden: false, created_at: new Date().toISOString() };
    if (noteKind === 'buddy') {
      const book_key = String(p.book_key || '').trim();
      if (!book_key) return Response.json({ error: 'book_key required' }, { status: 400 });
      const pct = Math.max(0, Math.min(100, Math.round(Number(p.pct) || 0)));
      base.book_key = book_key;
      base.title = String(p.title || '').slice(0, 200);
      if (noteOut) base.note = `[${pct}%] ${noteOut}`;   // preserve the spoiler-gate prefix
    } else {
      const event_id = String(p.event_id || '').trim();
      if (!event_id) return Response.json({ error: 'event_id required' }, { status: 400 });
      base.event_id = event_id;
    }
    const created = await withTimeout(Ent.create(base), 6000, 'note-create').catch((e: any) => { console.error('note.create failed:', e?.message || e); return null; });
    if (!created) return Response.json({ error: 'create failed' }, { status: 500 });
    return Response.json({ ok: true, row: created, note_held: noteHeld, reason: heldReason }, { status: 200 });
  }

  if (!author_hash) return Response.json({ error: 'author_hash required' }, { status: 400 });
  const sb = base44.asServiceRole;

  // ── react: kind one-way reaction (dedup; never a count) ───────────────────────────────
  if (action === 'react') {
    const { target_type, target_id, kind } = p;
    if (!target_id) return Response.json({ error: 'author_hash + target_id required' }, { status: 400 });
    const tt = target_type === 'comment' ? 'comment' : 'post';
    const k = KINDS.includes(kind) ? kind : 'held';
    const existing = await withTimeout(sb.entities.Reaction.filter({ target_id: String(target_id), author_hash: String(author_hash) }, undefined, 20), 2500, 'dedupe-read').catch(() => []);
    if ((Array.isArray(existing) ? existing : []).some((r: any) => r.kind === k)) return Response.json({ ok: true, deduped: true });
    const ok = await withTimeout(sb.entities.Reaction.create({ target_type: tt, target_id: String(target_id), author_hash: String(author_hash), kind: k }), 6000, 'create')
      .catch((e: any) => { console.error('reactCommunity create failed:', e?.message || e); return null; });
    if (!ok) return Response.json({ error: 'Write failed' }, { status: 500 });
    return Response.json({ ok: true });
  }

  // ── report: +1 report_count, auto-hide past threshold ─────────────────────────────────
  if (action === 'report') {
    const { target_type, target_id } = p;
    if (typeof target_id !== 'string' || !target_id.trim() || !['post', 'comment'].includes(target_type)) return Response.json({ error: 'Invalid target' }, { status: 400 });
    const entity = target_type === 'comment' ? sb.entities.Comment : sb.entities.CommunityPost;
    const row = await withTimeout(entity.get(target_id), 2500, 'get').catch(() => null);
    if (!row || row.id !== target_id) return Response.json({ error: 'Not found' }, { status: 404 });
    const report_count = (row.report_count || 0) + 1;
    const hidden = !!row.hidden || report_count >= AUTOHIDE_THRESHOLD;
    const patch: any = { report_count, hidden };
    if (target_type === 'comment' && hidden) patch.status = 'removed';
    return confirmReport(entity, target_id, patch);
  }

  // ── comment: flat anonymous comment on an open post ───────────────────────────────────
  if (action === 'comment') {
    const { post_id, body } = p;
    if (!post_id) return Response.json({ error: 'author_hash + post_id required' }, { status: 400 });
    const text = String(body || '').trim();
    if (!text) return Response.json({ error: 'Empty comment' }, { status: 400 });
    if (text.length > MAX_COMMENT_LEN) return Response.json({ error: 'Comment too long' }, { status: 400 });
    const post = await withTimeout(sb.entities.CommunityPost.get(post_id), 2500, 'post-read').catch(() => null);
    if (!post) return Response.json({ error: 'Not found' }, { status: 404 });
    if (post.hidden) return Response.json({ error: 'unavailable' }, { status: 409 });
    if (post.comments_mode === 'reaction') return Response.json({ error: 'reaction-only' }, { status: 409 });
    // Talk substance #2 — threaded replies. parent_id nests this under another comment of the SAME
    // post. Normalise to ONE level: a reply to a reply re-attaches to the top-level parent, so the
    // thread never runs away to the right. A parent that's missing / from another post is ignored.
    let parent_id = '';
    const rawParent = String(p.parent_id || '').trim();
    if (rawParent) {
      const parent = await withTimeout(sb.entities.Comment.get(rawParent), 2500, 'parent-read').catch(() => null);
      if (parent && parent.post_id === String(post_id)) parent_id = parent.parent_id ? String(parent.parent_id) : String(rawParent);
    }
    const mod = localScreen(text);
    if (mod.crisis) return Response.json({ ok: false, intercept: true }, { status: 200 });
    const status = mod.remove ? 'removed' : 'visible';
    const core: Record<string, unknown> = {
      post_id: String(post_id), author_hash: String(author_hash),
      body: status === 'removed' ? '' : text, by: 'member', status, hidden: false,
      ...(parent_id ? { parent_id } : {}),
    };
    let createErr = '';
    let comment = await withTimeout(sb.entities.Comment.create({ ...core, flagged: false, report_count: 0 }), 6000, 'create-full')
      .catch((e: any) => { createErr = e?.message || String(e); console.error('addComment full create failed:', createErr); return null; });
    if (!comment) {
      comment = await withTimeout(sb.entities.Comment.create(core), 6000, 'create-core')
        .catch((e: any) => { createErr = e?.message || String(e); console.error('addComment core create failed:', createErr); return null; });
    }
    if (!comment) return Response.json({ error: 'Write failed', detail: createErr }, { status: 500 });
    // notify the POST AUTHOR a reply landed (never on your own post; only when the reply is visible).
    if (status === 'visible' && post.author_hash && String(post.author_hash) !== String(author_hash)) {
      await sendPushToHash(base44, String(post.author_hash), { title: 'Someone replied', body: 'A woman answered your post in the community.', route: '/Community', type: 'community_reply' });
    }
    return Response.json({ ok: true, comment: { id: comment.id, post_id: comment.post_id, parent_id: comment.parent_id || '', body: comment.body, by: comment.by, status: comment.status, created_date: comment.created_date } });
  }

  // ── post (default): create a room/circle/club post ────────────────────────────────────
  const { room, body, comments_mode, domain } = p;
  // Author-set content warning (Circles, sensitive topics) — a short neutral label; the UI
  // shows a "tap to read" veil when present. Stored on the post, never a hard block.
  const cw = (typeof p?.content_warning === 'string' && p.content_warning.trim()) ? String(p.content_warning).trim().slice(0, 60) : '';
  const circle = p?.circle && CIRCLE_KEYS.has(String(p.circle)) ? String(p.circle) : '';
  let club = '';
  if (p?.club) {
    const k = String(p.club);
    if (CLUB_KEYS.has(k) || /^dailyread-[a-z0-9_-]{1,48}$/i.test(k)) club = k;
    else {
      const cr = await withTimeout(sb.entities.Club.filter({ club_key: k, hidden: false }, '-created_date', 1), 2500, 'club-read').catch(() => []);
      if (Array.isArray(cr) && cr.length) club = k;
    }
  }
  const text = String(body || '').trim();
  if (!text) return Response.json({ error: 'Empty post' }, { status: 400 });
  if (text.length > MAX_POST_LEN) return Response.json({ error: 'Post too long' }, { status: 400 });
  const mod = localScreen(text);
  if (mod.crisis) return Response.json({ ok: false, intercept: true }, { status: 200 });
  if (mod.remove) return Response.json({ ok: false, removed: true }, { status: 200 });

  const since = startOfTodayISO();
  const mine = await withTimeout(sb.entities.CommunityPost.filter({ author_hash: String(author_hash) }, '-created_date', 50), 2500, 'rate-read').catch(() => []);
  const today = (Array.isArray(mine) ? mine : []).filter((e: any) => (e.created_date || '') >= since).length;
  if (today >= DAILY_CAP) return Response.json({ error: 'rate', today }, { status: 200 });

  const roomVal = club ? 'clubs' : circle ? 'circles' : (ROOMS.includes(room) ? room : 'lounge');
  const core: Record<string, unknown> = {
    room: roomVal, author_hash: String(author_hash), body: text,
    comments_mode: comments_mode === 'reaction' ? 'reaction' : 'open', by: 'member', hidden: false,
  };
  if (circle) core.circle = circle;
  if (club) core.club = club;
  let createErr = '';
  let post = await withTimeout(sb.entities.CommunityPost.create({ ...core, flagged: false, report_count: 0, ...(domain ? { domain: String(domain).slice(0, 40) } : {}), ...(cw ? { content_warning: cw } : {}) }), 6000, 'create-full')
    .catch((e: any) => { createErr = e?.message || String(e); console.error('createCommunityPost full create failed:', createErr); return null; });
  if (!post) {
    post = await withTimeout(sb.entities.CommunityPost.create(core), 6000, 'create-core')
      .catch((e: any) => { createErr = e?.message || String(e); console.error('createCommunityPost core create failed:', createErr); return null; });
  }
  if (!post) return Response.json({ error: 'Write failed', detail: createErr }, { status: 500 });
  return Response.json({ ok: true, post: { id: post.id, room: post.room, circle: post.circle || null, club: post.club || null, body: post.body, comments_mode: post.comments_mode, by: post.by, domain: post.domain || null, content_warning: post.content_warning || null, created_date: post.created_date } });
});
