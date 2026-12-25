/* global Deno */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

function getCyclePhase(lastPeriodDate, cycleLen, periodLen) {
  if (!lastPeriodDate) return null;
  const today = new Date();
  const last = new Date(lastPeriodDate);
  const daysSince = Math.floor((today - last) / (1000 * 60 * 60 * 24));
  const cycleDay = (daysSince % cycleLen) + 1;
  if (cycleDay <= periodLen) return 'menstrual';
  if (cycleDay <= 13) return 'follicular';
  if (cycleDay <= 17) return 'ovulatory';
  return 'luteal';
}

// Timeout guard — an awaited platform read/write that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const PHASE_PARTNER_MSG = {
  menstrual: { label: "Menstrual phase", description: "She's in her menstrual phase — energy tends to be lower and rest is important right now. A quiet evening in or gentle support goes a long way.", emoji: "🌙" },
  follicular: { label: "Follicular phase", description: "She's in her follicular phase — energy is rising and she may feel more social and enthusiastic. A great time for new plans or activities together.", emoji: "🌱" },
  ovulatory: { label: "Ovulatory phase", description: "She's in her ovulatory phase — this is typically when energy and confidence are at their peak. She may be feeling her best right now.", emoji: "✨" },
  luteal: { label: "Luteal phase", description: "She's in her luteal phase — energy begins to wind down and she may need more comfort and understanding. Small acts of care really count here.", emoji: "🍂" },
};

const unavailable = () => Response.json({ error: 'Invalid or expired link' }, { status: 404 });

async function readAccess(entity: any, token: string) {
  const rows = await withTimeout(entity.filter({ access_token: token, is_active: true }, '-created_date', 2), 3000, 'access');
  if (!Array.isArray(rows)) throw new Error('Access unavailable');
  const grant = rows[0];
  if (rows.length !== 1 || !grant?.id || grant.access_token !== token || grant.is_active !== true ||
      typeof grant.owner_user_id !== 'string' || !grant.owner_user_id.trim() ||
      !Array.isArray(grant.permissions) || !grant.permissions.every((key: unknown) => typeof key === 'string')) {
    return unavailable();
  }
  if (grant.expires_at != null && grant.expires_at !== '' && !(Date.parse(grant.expires_at) > Date.now())) {
    return Response.json({ error: 'This link has expired' }, { status: 403 });
  }
  return grant;
}

async function readRows(entity: any, query: Record<string, string>) {
  const rows = await withTimeout(entity.filter(query), 3000, 'partner data');
  if (!Array.isArray(rows) || rows.some(row => typeof row?.id !== 'string' || !row.id.trim() ||
      Object.entries(query).some(([key, value]) => row[key] !== value))) {
    throw new Error('Unverified partner data');
  }
  return rows;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => null);
    const access_token = body?.access_token;

    if (typeof access_token !== 'string' || !access_token.trim() || access_token !== access_token.trim()) {
      return Response.json({ error: 'access_token required' }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const access = await readAccess(entities.PartnerAccess, access_token);
    if (access instanceof Response) return access;
    const permissions = [...access.permissions];
    const uid = access.owner_user_id;
    const grantId = access.id;
    const expiry = access.expires_at;
    const verifyAccess = async () => {
      const current = await readAccess(entities.PartnerAccess, access_token);
      if (current instanceof Response) return current;
      if (current.id !== grantId || current.owner_user_id !== uid || current.expires_at !== expiry ||
          JSON.stringify(current.permissions) !== JSON.stringify(permissions)) return unavailable();
      return null;
    };

    const today = new Date().toISOString().split('T')[0];
    const [profiles, todayCheckins, userPrograms] = await Promise.all([
      permissions.includes('cycle_phase') ? readRows(entities.UserProfile, { user_id: uid }) : [],
      permissions.includes('mood') || permissions.includes('energy')
        ? readRows(entities.DailyCheckins, { user_id: uid, date: today }) : [],
      permissions.includes('programs') ? readRows(entities.UserPrograms, { user_id: uid }) : [],
    ]);

    const profile = profiles.find(row => row.last_period_start_date);
    const todayCheckin = todayCheckins[0];
    const phase = profile?.last_period_start_date
      ? getCyclePhase(profile.last_period_start_date, profile.cycle_avg_length || 28, profile.period_length || 5)
      : null;

    const phaseInfo = phase ? PHASE_PARTNER_MSG[phase] : null;

    // Build safe response — NO symptoms, no journals, no sexual health
    const responseData = {
      phase: permissions.includes('cycle_phase') ? phase : null,
      phase_info: permissions.includes('cycle_phase') ? phaseInfo : null,
      mood_emoji: permissions.includes('mood') && todayCheckin?.mood ? ['😔','😟','😐','🙂','😊'][todayCheckin.mood - 1] || null : null,
      energy_emoji: permissions.includes('energy') && todayCheckin?.energy ? ['🪫','😴','⚡','✨','🚀'][todayCheckin.energy - 1] || null : null,
      active_program: null,
      weekly_message: null,
    };

    if (permissions.includes('programs')) {
      const activeEntry = userPrograms.find(p => p.status === 'active');
      if (activeEntry?.program_id) {
        const programmes = await readRows(entities.Programs, { id: activeEntry.program_id });
        if (programmes.length > 1) throw new Error('Ambiguous programme');
        const prog = programmes[0];
        if (prog) {
          if (typeof prog.title !== 'string' || !prog.title.trim() ||
              (prog.duration_days != null && (!Number.isInteger(prog.duration_days) || prog.duration_days < 1)) ||
              (activeEntry.current_day != null && (!Number.isInteger(activeEntry.current_day) || activeEntry.current_day < 1)) ||
              (activeEntry.streak_count != null && (!Number.isInteger(activeEntry.streak_count) || activeEntry.streak_count < 0))) {
            throw new Error('Invalid programme progress');
          }
          responseData.active_program = {
            title: prog.title,
            current_day: activeEntry.current_day || 1,
            duration_days: prog.duration_days,
            streak: activeEntry.streak_count || 0,
          };
        }
      }
    }

    // Generate weekly phase message
    if (phase && permissions.includes('cycle_phase')) {
      const weeklyMessages = {
        menstrual: "This week she may feel lower energy and more inward-focused. Warmth, rest, and gentle company are especially appreciated.",
        follicular: "This week she may feel curious, energised, and open to new experiences. A great time to plan things together.",
        ovulatory: "This week she may be feeling her most confident and communicative — a good time for meaningful conversations.",
        luteal: "This week she may feel more reflective and in need of comfort. Small thoughtful gestures go further than you'd think.",
      };
      responseData.weekly_message = weeklyMessages[phase];
    }

    // A link can be revoked or narrowed while private reads are in flight.
    const changed = await verifyAccess();
    if (changed) return changed;
    await withTimeout(entities.PartnerAccess.update(grantId, { last_accessed_at: new Date().toISOString() }), 3000, 'access time').catch(() => null);
    const revoked = await verifyAccess();
    if (revoked) return revoked;
    return Response.json({ success: true, data: responseData }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Partner view is temporarily unavailable' }, { status: 503 });
  }
});
