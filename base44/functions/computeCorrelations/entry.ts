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

// Metric pairs: [metricA, metricB, dayOffset (0 = same day, 1 = next day)]
const METRIC_PAIRS = [
  ['sleep_hours', 'mood', 1],
  ['sleep_hours', 'energy', 1],
  ['stress', 'sleep_quality', 0],
  ['exercise_done', 'mood', 1],
  ['exercise_done', 'energy', 1],
  ['hydration_glasses', 'focus', 0],
  ['pain', 'mood', 0],
  ['bloating', 'cramps', 0],
];

const EXPLANATION_TEMPLATES = {
  'sleep_hours|mood|positive': 'On days after sleeping well, your mood tends to be higher',
  'sleep_hours|mood|negative': 'Lower sleep hours are linked to lower mood the next day for you',
  'sleep_hours|energy|positive': 'Better sleep is associated with higher energy the next day for you',
  'sleep_hours|energy|negative': 'You tend to have lower energy after nights with less sleep',
  'stress|sleep_quality|positive': 'Higher stress days surprisingly coincide with better sleep quality for you',
  'stress|sleep_quality|negative': 'Higher stress days are associated with poorer sleep quality for you',
  'exercise_done|mood|positive': 'You tend to have a better mood the day after exercising',
  'exercise_done|energy|positive': 'You tend to have more energy the day after exercising',
  'hydration_glasses|focus|positive': 'Drinking more water is linked to better focus for you',
  'hydration_glasses|focus|negative': 'Interestingly, higher hydration days are linked to lower reported focus for you',
  'pain|mood|negative': 'Higher pain days are associated with lower mood for you',
  'pain|mood|positive': 'Your mood tends to stay resilient even on higher-pain days',
  'bloating|cramps|positive': 'Bloating and cramps tend to occur together in your cycle',
  'bloating|cramps|negative': 'When bloating is high, your cramps tend to be lower — an interesting pattern',
};

function pearsonCorrelation(pairs) {
  const n = pairs.length;
  if (n < 2) return 0;
  const sumX = pairs.reduce((s, p) => s + p[0], 0);
  const sumY = pairs.reduce((s, p) => s + p[1], 0);
  const sumXY = pairs.reduce((s, p) => s + p[0] * p[1], 0);
  const sumX2 = pairs.reduce((s, p) => s + p[0] * p[0], 0);
  const sumY2 = pairs.reduce((s, p) => s + p[1] * p[1], 0);
  const num = n * sumXY - sumX * sumY;
  const den = Math.sqrt((n * sumX2 - sumX ** 2) * (n * sumY2 - sumY ** 2));
  return den === 0 ? 0 : num / den;
}

function buildPairs(byDate, metricA, metricB, dayOffset) {
  const pairs = [];
  for (const [date, checkin] of byDate) {
    const raw = checkin[metricA];
    const valA = metricA === 'exercise_done' && typeof raw === 'boolean' ? Number(raw) : raw;
    if (!Number.isFinite(valA) || (metricA === 'exercise_done' && typeof raw !== 'boolean')) continue;
    const nextKey = day(new Date(Date.parse(date) + dayOffset * 86400000));
    const valB = byDate.get(nextKey)?.[metricB];
    if (Number.isFinite(valB)) pairs.push([valA, valB]);
  }
  return pairs;
}

function buildExplanation(metricA, metricB, direction, dayOffset) {
  const key = `${metricA}|${metricB}|${direction}`;
  if (EXPLANATION_TEMPLATES[key]) return EXPLANATION_TEMPLATES[key];
  const offsetNote = dayOffset > 0 ? ' the next day' : '';
  return `${direction === 'positive' ? 'Higher' : 'Lower'} ${metricA} is linked to ${direction === 'positive' ? 'higher' : 'lower'} ${metricB}${offsetNote} for you`;
}

const MOOD_METRICS = new Set(['mood', 'energy', 'stress']);

async function computeUserCorrelations(entities, userId, authorize, sweep) {
  const scope = { user_id: userId };
  const permissions = async () => {
    if (!await authorize()) throw new Error('Account changed');
    const profiles = await readRows(entities.UserProfile, scope, 100);
    if (!profiles.length || !profiles.every(row => row.consent_health_data === true)) return null;
    return { mood: profiles.every(row => row.consent_mood_data === true) };
  };
  const consent = await permissions();
  if (!consent) return sweep ? 0 : null;

  const today = day(new Date());
  const start = day(new Date(Date.parse(today) - 60 * 86400000));
  const rows = await readRows(entities.DailyCheckins, scope);
  const byDate = new Map();
  for (const row of rows) {
    if (!validDay(row.date)) throw new Error('Unconfirmed date');
    if (row.date < start || row.date > today) continue;
    // A disputed day cannot supply either side of a pair.
    byDate.set(row.date, byDate.has(row.date) ? null : row);
  }
  for (const [date, row] of byDate) if (!row) byDate.delete(date);
  if (byDate.size < 7) return 0;

  let written = 0;
  for (const [metricA, metricB, dayOffset] of METRIC_PAIRS) {
    const needsMood = MOOD_METRICS.has(metricA) || MOOD_METRICS.has(metricB);
    if (needsMood && !consent.mood) continue;
    const pairs = buildPairs(byDate, metricA, metricB, dayOffset);
    if (pairs.length < 5) continue;

    const r = pearsonCorrelation(pairs);
    if (!Number.isFinite(r) || Math.abs(r) < 0.25) continue;

    const direction = r > 0 ? 'positive' : 'negative';
    const query = { ...scope, metric_a: metricA, metric_b: metricB };
    const existing = await readRows(entities.Correlations, query, 2);
    const current = await permissions();
    if (!current || (needsMood && !current.mood)) throw new Error('Consent changed');

    const data = {
      ...query,
      direction,
      strength: Number(Math.abs(r).toFixed(3)),
      confidence: pairs.length >= 14 ? 'high' : pairs.length >= 7 ? 'medium' : 'low',
      sample_size: pairs.length,
      explanation_text: buildExplanation(metricA, metricB, direction, dayOffset),
      computed_at: new Date().toISOString(),
      date_range: `${start} to ${today}`,
    };
    const receipt = existing.length
      ? await entities.Correlations.update(existing[0].id, data)
      : await entities.Correlations.create(data);
    if (!matches(receipt, data) || (existing.length && receipt.id !== existing[0].id)) {
      throw new Error('Unconfirmed correlation');
    }
    const saved = await readRows(entities.Correlations, query, 2);
    if (saved.length !== 1 || saved[0].id !== receipt.id || !matches(saved[0], data)) {
      throw new Error('Unconfirmed correlation');
    }
    written++;
  }
  return written;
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
    const sweep = !('user_id' in body);
    if (sweep && user.role !== 'admin') return denied();
    if (await base44.auth.isAuthenticated() !== true) return denied();
    const entities = base44.asServiceRole.entities;
    const authorize = async () => {
      const actor = await base44.auth.me();
      return hasId(actor) && actor.id === user.id && (!sweep || actor.role === 'admin');
    };
    if (!sweep) {
      const written = await computeUserCorrelations(entities, user.id, authorize, false);
      if (written === null || !await authorize()) return denied();
      return Response.json({ success: true, correlations_written: written });
    }

    const profiles = await entities.UserProfile.list('-created_date', 1000);
    if (!valid(profiles) || !Array.isArray(profiles) || profiles.length >= 1000 ||
        profiles.has_more || profiles.hasMore || profiles.total > profiles.length ||
        !profiles.every(row => hasId(row) && hasId({ id: row.user_id })) ||
        new Set(profiles.map(row => row.id)).size !== profiles.length) {
      throw new Error('Unconfirmed profiles');
    }
    const owners = new Set(profiles.map(row => row.user_id));
    let total = 0;
    for (const owner of owners) {
      total += await computeUserCorrelations(entities, owner, authorize, true);
    }
    if (!await authorize()) return denied();
    return Response.json({ success: true, users_processed: owners.size, correlations_written: total });
  } catch {
    return Response.json({ error: 'Could not confirm correlations' }, { status: 503 });
  }
});
