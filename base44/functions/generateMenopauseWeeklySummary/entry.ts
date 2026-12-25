/* global Deno */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import OpenAI from 'npm:openai';

const openai = new OpenAI({ apiKey: Deno.env.get('OPENAI_API_KEY'), maxRetries: 0 });

function getMondayWeekStart() {
  const d = new Date();
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().split('T')[0];
}

// Timeout guard — an awaited platform/AI call that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const denied = () => Response.json({ error: "Account or consent unavailable" }, { status: 403 });
const unavailable = () => Response.json({ error: "We couldn’t confirm this report. Try again." }, { status: 503 });
const valid = (value: any) => value && !value.error && !value.failed && !value.partial &&
  value.ok !== false && value.success !== false;
const text = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= 500;
const validDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const fields = ["top_symptoms", "severity_trend", "suspected_triggers", "questions_for_clinician", "self_care_plan"];
const sameReport = (row: any, expected: any) => fields.every(key =>
  JSON.stringify(row?.[key]) === JSON.stringify(expected[key]));

function verifiedRows(rows: any, owner: string, limit: number) {
  return valid(rows) && Array.isArray(rows) && rows.length < limit &&
    rows.every(row => valid(row) && text(row.id) && row.user_id === owner) &&
    new Set(rows.map(row => row.id)).size === rows.length;
}

function validSummary(data: any) {
  const list = (value: unknown, min: number, max: number) =>
    Array.isArray(value) && value.length >= min && value.length <= max && value.every(text);
  return valid(data) && text(data.severity_trend) && list(data.top_symptoms, 0, 4) &&
    list(data.suspected_triggers, 0, 8) && list(data.questions_for_clinician, 1, 5) &&
    list(data.self_care_plan, 1, 3);
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await withTimeout(req.json(), 4000, "request").catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Check the report request." }, { status: 400 });
    }
    const { user_id, week_start = getMondayWeekStart(), force = false, report_id } = body;
    if (!text(user_id)) return denied();
    if (!validDate(week_start) || new Date(week_start).getUTCDay() !== 1 || typeof force !== "boolean" ||
        (report_id !== undefined && !text(report_id))) {
      return Response.json({ error: "Check the report week." }, { status: 400 });
    }
    const week_end = new Date(Date.parse(week_start) + 7 * 86400000).toISOString().slice(0, 10);
    const entities = base44.entities;
    const reports = entities.MenopauseWeeklyReport;
    const owns = async () => {
      const actor = await withTimeout(base44.auth.me(), 4000, "account");
      return valid(actor) && actor.id === user_id;
    };
    const consent = async () => {
      if (!await owns()) return null;
      const rows = await withTimeout(entities.UserProfile.filter({ user_id }, "-updated_date", 100), 5000, "settings");
      if (!verifiedRows(rows, user_id, 100) || !rows.length ||
          !rows.every(row => row.consent_ai_processing === true && row.consent_health_data === true) ||
          !await owns()) return null;
      return { mood: rows.every(row => row.consent_mood_data === true) };
    };
    const readReport = async () => {
      const rows = await withTimeout(reports.filter({ user_id, week_start }, "-created_date", 2), 5000, "report");
      if (!verifiedRows(rows, user_id, 2) || rows.some(row => row.week_start !== week_start)) {
        throw new Error("Report unavailable");
      }
      const row = rows[0];
      if (row?.report_data != null && (!valid(row.report_data) ||
          ["id", "user_id", "week_start"].some(key => row.report_data[key] != null && row.report_data[key] !== row[key]))) {
        throw new Error("Report unavailable");
      }
      return row || null;
    };
    if (!await owns()) return denied();
    const existing = await readReport();
    if (!await owns()) return denied();
    if (report_id && existing?.id !== report_id) return unavailable();
    if (!force && existing) return Response.json({ success: true, report: existing, cached: true });

    const permissions = await consent();
    if (!permissions) return denied();
    const readWeek = async (entity: any, field: string) => {
      const rows = await withTimeout(entity.filter({
        user_id, [field]: { $gte: week_start, $lt: week_end },
      }, field, 100), 5000, "weekly entries");
      if (!verifiedRows(rows, user_id, 100) || rows.some(row => !validDate(row[field]) ||
          row[field] < week_start || row[field] >= week_end)) throw new Error("Entries unavailable");
      return rows;
    };
    const [symptoms, logs] = await Promise.all([
      readWeek(entities.MenopauseSymptomEntry, "day_key"),
      readWeek(entities.MenopauseDailyLog, "date"),
    ]);
    if (!symptoms.length && !logs.length) {
      return Response.json({ error: "Add a daily log or symptom entry for this week first." }, { status: 422 });
    }
    const rating = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 5;
    if (symptoms.some(row => !text(row.symptom_type) ||
        (row.severity_1_5 != null && !rating(row.severity_1_5)) ||
        (row.trigger_tags != null && (!Array.isArray(row.trigger_tags) || !row.trigger_tags.every(text)))) ||
        new Set(logs.map(row => row.date)).size !== logs.length) return unavailable();
    const keys = ["hot_flashes", "night_sweats", "sleep_quality", "brain_fog", "joint_pain"];
    if (permissions.mood) keys.push("mood", "energy");
    if (logs.some(row => keys.some(key => row[key] != null && !rating(row[key])))) return unavailable();
    const entries = symptoms.map(row => ({
      symptom: row.symptom_type, severity: row.severity_1_5, triggers: row.trigger_tags,
    }));
    const ratings = logs.map(row => Object.fromEntries(keys.filter(key => rating(row[key])).map(key => [key, row[key]])));
    if (!entries.length && !ratings.some(row => Object.keys(row).length)) return unavailable();
    const stillAllowed = async () => {
      const current = await consent();
      return current && (!permissions.mood || current.mood);
    };
    if (!await stillAllowed()) return denied();

    const response = await withTimeout(openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'Summarise only the recorded diary entries. Do not diagnose, recommend treatment, infer causes or make medical claims. Return JSON only.' },
        { role: 'user', content: `Symptom records: ${JSON.stringify(entries)}
Daily ratings: ${JSON.stringify(ratings)}
Return exactly these keys: top_symptoms (up to four exact names from Symptom records, empty if none), severity_trend (one sentence, state if insufficient data), suspected_triggers (only exact recorded tags, empty if none), questions_for_clinician (one to five questions), self_care_plan (one to three gentle non-medical ideas).` },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 750,
    }), 20000, 'llm');
    const choice = response?.choices?.[0];
    if (response?.error || response?.choices?.length !== 1 || choice?.finish_reason !== "stop" ||
        choice.message?.refusal) return unavailable();
    const parsed = JSON.parse(choice.message.content);
    if (!validSummary(parsed) || parsed.top_symptoms.some(name => !entries.some(entry => entry.symptom === name)) ||
        parsed.suspected_triggers.some(name => !entries.some(entry => entry.triggers?.includes(name)))) {
      return unavailable();
    }
    if (!await stillAllowed()) return denied();

    // Preserve the existing row until a complete replacement is ready, and
    // refuse to overwrite a report changed by another request meanwhile.
    const before = await readReport();
    if (before?.id !== existing?.id || (existing && (before.updated_at !== existing.updated_at ||
        !sameReport(before, existing) || JSON.stringify(before.report_data) !== JSON.stringify(existing.report_data)))) {
      return unavailable();
    }
    if (!await stillAllowed()) return denied();
    const timestamp = new Date().toISOString();
    const data = Object.fromEntries(fields.map(key => [key, parsed[key]]));
    const payload = { ...data, report_data: data, updated_at: timestamp };
    const receipt = await withTimeout(existing
      ? reports.update(existing.id, payload)
      : reports.create({ ...payload, user_id, week_start, created_at: timestamp }), 6000, "save");
    if (!valid(receipt) || !text(receipt.id) || receipt.user_id !== user_id ||
        receipt.week_start !== week_start || (existing && receipt.id !== existing.id)) return unavailable();
    const saved = await readReport();
    if (!saved || saved.id !== receipt.id || !sameReport(saved, data) ||
        !sameReport(saved.report_data, data)) return unavailable();
    if (!await stillAllowed()) return denied();
    return Response.json({ success: true, confirmed: true, report: saved });
  } catch {
    return unavailable();
  }
});
