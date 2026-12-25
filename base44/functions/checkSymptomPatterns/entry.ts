/* global Deno */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

const valid = value => value && !value.error && !value.failed && !value.partial &&
  !value.truncated && !value.partialFailure && value.ok !== false && value.success !== false &&
  value.confirmed !== false && value.saved !== false && !['partial', 'failed', 'error'].includes(value.status);
const hasId = row => valid(row) && typeof row.id === 'string' && row.id.trim() && row.id === row.id.trim();
const day = date => date.toISOString().slice(0, 10);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && day(new Date(value)) === value;

async function readRows(entity, query, limit = 1000) {
  const rows = await entity.filter(query, '-created_date', limit);
  if (!valid(rows) || !Array.isArray(rows) || rows.length >= limit ||
      rows.has_more || rows.hasMore || rows.total > rows.length ||
      !rows.every(row => hasId(row) && Object.entries(query).every(([key, value]) => row[key] === value)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error('Unconfirmed records');
  }
  return rows;
}

function matches(row, expected) {
  return hasId(row) && Object.entries(expected).every(([key, value]) => row[key] === value);
}

const denied = () => Response.json({ error: 'Account or consent unavailable' }, { status: 403 });

const SYMPTOM_FIELDS = ['pain', 'headache', 'cramps', 'bloating', 'breast_tenderness'];
const HIGH_THRESHOLD = 4;

function addDays(date, days) {
  return day(new Date(Date.parse(date) + days * 86400000));
}

function sustained(rows, field) {
  const highDays = new Set();
  const excluded = new Set();
  for (const row of rows) {
    const value = row[field];
    if (value == null) continue;
    if (Number.isFinite(value) && value >= HIGH_THRESHOLD) highDays.add(row.date);
    else excluded.add(row.date);
  }
  for (const date of excluded) highDays.delete(date);
  return [...highDays].some(date => highDays.has(addDays(date, -1)) && highDays.has(addDays(date, -2)));
}

function allowsNotifications(profile) {
  let prefs = profile.notification_preferences;
  if (typeof prefs === 'string') {
    try { prefs = JSON.parse(prefs); } catch { return false; }
  }
  return prefs == null || (valid(prefs) && typeof prefs === 'object' && !Array.isArray(prefs) &&
    (prefs.symptom_alert === undefined || prefs.symptom_alert === true));
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(error => {
      if (error.status === 401) return null;
      throw error;
    });
    if (!hasId(user)) return Response.json({ error: 'Sign in required' }, { status: 401 });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return Response.json({ error: 'Invalid request' }, { status: 400 });
    }
    if ('user_id' in body && body.user_id !== user.id) return denied();
    if (await base44.auth.isAuthenticated() !== true) return denied();

    const userId = user.id;
    const entities = base44.asServiceRole.entities;
    const scope = { user_id: userId };
    const permissions = async () => {
      const actor = await base44.auth.me();
      if (!hasId(actor) || actor.id !== userId) return null;
      const profiles = await readRows(entities.UserProfile, scope, 100);
      if (!profiles.length || !profiles.every(row => row.consent_health_data === true)) return null;
      const current = await base44.auth.me();
      if (!hasId(current) || current.id !== userId) return null;
      return { notify: profiles.every(allowsNotifications) };
    };
    const initial = await permissions();
    if (!initial) return denied();

    const today = day(new Date());
    const recent = rows => {
      if (rows.some(row => !validDay(row.date))) throw new Error('Unconfirmed date');
      return rows.filter(row => row.date >= addDays(today, -3) && row.date <= today);
    };
    const checkins = recent(await readRows(entities.DailyCheckins, scope));
    const symptoms = recent(await readRows(entities.SymptomLogs, scope));
    const byType = new Map();
    for (const log of symptoms) {
      const type = log.symptom_type || log.symptom_name;
      if (typeof type !== 'string' || !type.trim()) continue;
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type).push(log);
    }

    const alerts = [];
    const card = {
      ...scope,
      type: 'HABIT_TIP',
      source: 'symptom_alert_engine',
      recommended_action_route: '/AdviceChat',
      insight_date: today,
      expires_at: addDays(today, 3),
    };
    const confirmCard = async fields => {
      const query = { ...scope, source: card.source, insight_date: today, title: fields.title };
      const existing = await readRows(entities.InsightCards, query, 2);
      if (!await permissions()) return false;
      const expected = { ...card, ...fields };
      // A previously opened card remains valid, but stale or conflicting content cannot confirm an alert.
      if (existing.length) return matches(existing[0], expected);
      const data = { ...expected, is_read: false, created_at: new Date().toISOString() };
      const receipt = await entities.InsightCards.create(data);
      if (!matches(receipt, data)) throw new Error('Unconfirmed insight');
      const saved = await readRows(entities.InsightCards, query, 2);
      return saved.length === 1 && saved[0].id === receipt.id && matches(saved[0], data);
    };

    for (const field of SYMPTOM_FIELDS) {
      if (!sustained(checkins, field)) continue;
      const label = field.replace(/_/g, ' ');
      if (!await confirmCard({
        title: `Persistent ${label} noticed`,
        insight_text: `You've logged high ${label} for 3 or more days. If this is unusual for you, it may be worth noting for your next GP appointment. Your body knows best — listen to it.`,
        cycle_phase: null,
      })) throw new Error('Unconfirmed insight');

      const query = {
        ...scope,
        notification_type: 'symptom_alert',
        body: `You've logged ${label} for 3 days running. Consider mentioning this to your doctor.`,
      };
      const permission = await permissions();
      if (!permission) return denied();
      const notify = initial.notify && permission.notify;
      const previous = notify ? await readRows(entities.NotificationLog, query) : [];
      if (notify && previous.some(row => !validDay(row.sent_at?.slice(0, 10)))) {
        throw new Error('Unconfirmed notification');
      }
      const missing = notify && !previous.some(row => row.sent_at.slice(0, 10) === today);
      alerts.push({ field, type: 'checkin_sustained' });
      if (missing) {
        const current = await permissions();
        if (!current) return denied();
        if (!current.notify) continue;
        const now = new Date().toISOString();
        const data = {
          ...query,
          title: 'Something worth noting',
          sent_at: now,
          is_read: false,
          action_route: '/Insights',
          created_at: now,
        };
        const receipt = await entities.NotificationLog.create(data);
        if (!matches(receipt, data)) throw new Error('Unconfirmed notification');
        const saved = await readRows(entities.NotificationLog, { ...query, id: receipt.id }, 2);
        if (!matches(saved[0], data)) throw new Error('Unconfirmed notification');
      }
    }

    for (const [symptomType, logs] of byType) {
      if (!sustained(logs, 'severity')) continue;
      if (!await confirmCard({
        title: `${symptomType} logged for multiple days`,
        insight_text: `You've logged ${symptomType} at high severity for 3+ days. This pattern might be worth tracking and discussing with a healthcare provider if it continues.`,
      })) throw new Error('Unconfirmed insight');
      alerts.push({ field: symptomType, type: 'symptom_log_sustained' });
    }

    if (!await permissions()) return denied();
    return Response.json({ success: true, alerts });
  } catch {
    return Response.json({ error: 'Could not confirm symptom patterns' }, { status: 503 });
  }
});
