/* global Deno */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// Timeout guard — an awaited platform/AI call that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function usable(value) {
  return !!value && typeof value === "object" && !value.error && !value.failed && !value.partial &&
    !value.partialFailure && !value.truncated && value.ok !== false && value.success !== false && value.confirmed !== false &&
    value.saved !== false && !["failed", "error", "partial"].includes(value.status) && !(Number(value.status) >= 400);
}

function validId(value) {
  return typeof value === "string" && value.trim() === value && !!value;
}

function checkedRows(rows, limit, owner = null) {
  if (!Array.isArray(rows) || !usable(rows) || rows.length > limit ||
      rows.some(row => !usable(row) || !validId(row.id) || (owner && row.user_id !== owner)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error("Unverified records");
  }
  return rows;
}

function completePage(rows, limit, owner = null) {
  checkedRows(rows, limit, owner);
  if (rows.length === limit || rows.has_more || rows.hasMore || rows.total > rows.length) {
    throw new Error("Incomplete records");
  }
  return rows;
}

function matches(row, pick) {
  return row.program_id === pick.program_id && row.reason === pick.reason && row.priority === pick.score;
}

const refreshing = new Set();
Deno.serve(async req => {
  let activeOwner;
  try {
    const base44 = createClientFromRequest(req);
    const account = () => withTimeout(base44.auth.me(), 3000, "account");
    const user = await account();
    if (!usable(user) || !validId(user.id)) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    const userId = user.id;
    if (Object.hasOwn(body, "user_id") && body.user_id !== userId) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    if (refreshing.has(userId)) return Response.json({ error: "Refresh in progress" }, { status: 409 });
    refreshing.add(userId);
    activeOwner = userId;
    const verifyOwner = async () => {
      const current = await account();
      if (!usable(current) || current.id !== userId) throw new Error("Account changed");
    };
    const entities = base44.entities;
    const scope = { user_id: userId };
    const read = (promise) => withTimeout(promise, 3000, "read");
    const readRecommendations = async () => {
      const rows = await read(entities.ProgramRecommendations.filter(scope, "-created_date", 100));
      completePage(rows, 100, userId);
      if (rows.some(row => !validId(row.program_id))) throw new Error("Invalid recommendation");
      return rows;
    };
    const readPermissions = async () => {
      const rows = await read(entities.UserProfile.filter(scope, "-updated_date", 2));
      const profile = completePage(rows, 2, userId)[0] || {};
      if (profile.consent_cycle_data !== true || profile.cycle_tracking_enabled === false) {
        return { profile, cycle: false };
      }
      const prefs = await read(entities.UserPreferences.filter(scope, "-updated_at", 2));
      const enabled = completePage(prefs, 2, userId)[0]?.cycle_tracking_enabled;
      if (enabled != null && typeof enabled !== "boolean") throw new Error("Invalid cycle preference");
      return { profile, cycle: enabled !== false };
    };
    const { profile, cycle } = await readPermissions();
    await verifyOwner();
    const mood = profile.consent_mood_data === true;
    const health = profile.consent_health_data === true;
    const verifyPermissions = async () => {
      const { profile: current, cycle: currentCycle } = await readPermissions();
      await verifyOwner();
      if (current.id !== profile.id || (mood && current.consent_mood_data !== true) ||
          (cycle && !currentCycle) ||
          (health && current.consent_health_data !== true)) throw new Error("Permissions changed");
    };
    const [checkins, phases, userPrograms, allPrograms, previous] = await Promise.all([
      mood ? read(entities.DailyCheckins.filter(scope, "-date", 2)).then(rows => checkedRows(rows, 2, userId)) : [],
      cycle ? read(entities.PhaseHistory.filter(scope, "-date", 2)).then(rows => checkedRows(rows, 2, userId)) : [],
      read(entities.UserPrograms.filter(scope, "-created_date", 100)).then(rows => completePage(rows, 100, userId)),
      read(entities.Programs.list("-is_featured", 100)).then(rows => completePage(rows, 100)),
      readRecommendations(),
    ]);
    await verifyPermissions();
    if (userPrograms.some(row => !validId(row.program_id)) ||
        [...checkins, ...phases].some(row => typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date))) {
      throw new Error("Invalid programme inputs");
    }

    const goals = (profile.goals || []).filter(goal =>
      ["relationships", "confidence"].includes(goal) ||
      (mood && ["calm", "energy", "mood", "stress"].includes(goal)) ||
      (health && ["sleep", "fitness", "nutrition", "hormone_support"].includes(goal)));
    const conditions = health ? profile.condition_flags || [] : [];
    const latestCheckin = checkins.sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    const latestPhase = phases.sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];

    const activeIds = new Set(userPrograms.map(p => p.program_id));
    const completedIds = new Set(userPrograms.filter(p => p.status === 'completed').map(p => p.program_id));
    const currentPhase = latestPhase?.phase || 'any';
    const currentMood = latestCheckin?.mood || 3;
    const currentStress = latestCheckin?.stress || 3;

    const scored = allPrograms
      .filter(p => !activeIds.has(p.id) && p.is_active !== false && !p.archived && !p.deleted && !p.hidden)
      .map(prog => {
        let score = 0;
        let reason = '';

        if (prog.trigger_phase === currentPhase || prog.trigger_phase === 'any' || !prog.trigger_phase) {
          score += 30;
          if (currentPhase !== "any") reason = `Matched to your ${currentPhase} phase`;
        }

        const goalMatch = goals.some(g => (prog.goal_tags || []).includes(g));
        if (goalMatch) { score += 25; reason = reason || 'Aligned with your goals'; }

        if (currentStress >= 4 && (prog.category === 'stress' || (prog.goal_tags || []).includes('stress'))) {
          score += 20; reason = reason || 'Good for high stress days';
        }
        if (currentMood <= 2 && (prog.category === 'mood' || (prog.goal_tags || []).includes('mood'))) {
          score += 20; reason = reason || 'May help lift your mood';
        }

        const condMatch = conditions.some(c => (prog.trigger_condition || '').includes(c));
        if (condMatch) { score += 20; reason = reason || 'Suited to your health profile'; }

        if (!completedIds.has(prog.id)) score += 10;
        if (prog.is_featured) score += 5;

        return { program_id: prog.id, score, reason: reason || 'Recommended for you' };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    if (!scored.length && previous.length) {
      return Response.json({ error: "No new recommendations available" }, { status: 409 });
    }
    const kept = new Map();
    const replacements = scored.filter(pick => {
      const existing = previous.find(row => matches(row, pick));
      if (!existing) return true;
      kept.set(existing.id, pick);
      return false;
    });
    const stamp = new Date().toISOString();
    const writes = await Promise.allSettled(replacements.map(async pick => {
      const row = await withTimeout(entities.ProgramRecommendations.create({
        ...scope, program_id: pick.program_id, priority: pick.score, reason: pick.reason, created_at: stamp,
      }), 5000, "save");
      if (!usable(row) || !validId(row.id) || row.user_id !== userId || !matches(row, pick) ||
          kept.has(row.id) || previous.some(old => old.id === row.id)) throw new Error("Unconfirmed recommendation");
      kept.set(row.id, pick);
    }));
    if (writes.some(result => result.status === "rejected")) throw new Error("Unconfirmed recommendations");

    // Verify every replacement in storage before retiring any earlier row.
    const stored = await readRecommendations();
    await verifyPermissions();
    const confirmed = rows => [...kept].every(([id, pick]) => rows.some(row => row.id === id && matches(row, pick)));
    const stale = previous.filter(row => !kept.has(row.id));
    if (kept.size !== scored.length || !confirmed(stored) ||
        stored.length !== kept.size + stale.length ||
        stale.some(old => !stored.some(row => row.id === old.id && row.program_id === old.program_id &&
          row.priority === old.priority && row.reason === old.reason && row.updated_date === old.updated_date))) {
      throw new Error("Recommendations changed");
    }
    if (stale.length) {
      const removed = await Promise.allSettled(stale.map(async old => {
        const receipt = await withTimeout(entities.ProgramRecommendations.delete(old.id), 5000, "remove");
        if (receipt === false || (receipt && !usable(receipt)) ||
            (receipt?.id != null && receipt.id !== old.id) ||
            (receipt?.user_id != null && receipt.user_id !== userId)) throw new Error("Unconfirmed removal");
      }));
      if (removed.some(result => result.status === "rejected")) throw new Error("Unconfirmed removal");
      const final = await readRecommendations();
      await verifyPermissions();
      if (final.length !== scored.length || !confirmed(final)) throw new Error("Unconfirmed recommendations");
    }
    return Response.json({ success: true, count: scored.length, recommendations: scored });
  } catch (error) {
    if (error?.status === 401 || error?.response?.status === 401) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    return Response.json({ error: "Recommendations unavailable. Try again." }, { status: 503 });
  } finally {
    if (activeOwner) refreshing.delete(activeOwner);
  }
});
