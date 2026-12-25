import { base44 } from "@/api/base44Client";
import { requireAiConsent } from "@/utils/aiConsent";
import { getMealSummary, readAiAnalysis } from "@/utils/nutritionAiAnalysis";
import { withTimeout } from "@/utils/safeEntity";

const invalid = value => !value || typeof value !== "object" || Array.isArray(value) ||
  value.error || value.failed || value.partial || value.ok === false || value.success === false || value.analysis_unavailable;
const macros = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "iron_mg", "folate_ug", "calcium_mg"];
const strings = value => Array.isArray(value) && value.every(item => typeof item === "string");
const optionalText = (row, fields) => fields.every(key => row[key] == null || typeof row[key] === "string");
const validMacros = row => !invalid(row) && macros.every(key =>
  row[key] === undefined || (Number.isFinite(row[key]) && row[key] >= 0));

export function confirmedAnalysis(response, owner, id) {
  const data = response?.data ?? response;
  if ([response, data].some(row => invalid(row) ||
    (row.user_id !== undefined && row.user_id !== owner) ||
    (row.meal_log_id !== undefined && row.meal_log_id !== id))) throw new Error("Analysis unavailable");
  const result = { ...data, summary: data.summary ?? data.nutritional_summary };
  delete result.nutritional_summary;
  if (!validMacros(result.summary) || !Array.isArray(result.items) || !result.items.length ||
    result.items.some(item => !validMacros(item) || typeof item.name !== "string" || !item.name.trim()) ||
    (result.smart_swaps != null && !strings(result.smart_swaps)) ||
    (result.meal_score != null && (!Number.isFinite(result.meal_score) || result.meal_score < 1 || result.meal_score > 10)) ||
    !optionalText(result, ["tone_safety_note", "wellness_goal_match"])) throw new Error("Invalid analysis");
  const { insight, quick_check: check } = result;
  if (insight != null && (invalid(insight) || typeof insight.headline !== "string" || !insight.headline.trim() ||
    !optionalText(insight, ["wellness_impact", "smart_swap", "tone_safety_note", "confidence"]) ||
    (insight.action_items != null && !strings(insight.action_items)))) throw new Error("Invalid insight");
  if (check != null && (invalid(check) || !optionalText(check, ["micro_action", "action_type"]) ||
    (check.supports != null && !strings(check.supports)) || (check.bullets != null && !strings(check.bullets)))) {
    throw new Error("Invalid quick check");
  }
  result.summary = getMealSummary({ ai_analysis: result }).summary;
  if (!macros.slice(0, 5).some(key => result.summary[key] > 0)) throw new Error("Empty analysis");
  return result;
}

const matches = (row, log) => !invalid(row) && ["id", "user_id", "raw_text", "day_key", "meal_type", "portion_size", "wellness_goal"]
  .every(key => row[key] === log[key]);

async function readMeal(log) {
  const rows = await withTimeout(base44.entities.MealLog.filter({ user_id: log.user_id, id: log.id }, undefined, 2), 6000, "Meal");
  if (!Array.isArray(rows) || rows.length !== 1 || rows.partial || rows.failed || rows.error || !matches(rows[0], log)) {
    throw new Error("Meal changed");
  }
  return rows[0];
}

// A retry after a lost write receipt recovers the saved estimate without a second AI call.
export async function estimateMeal(log, active) {
  const owner = log.user_id;
  await requireAiConsent(owner, active);
  const meal = await readMeal(log);
  if (meal.ai_analysis) {
    await requireAiConsent(owner, active);
    return { update: { ai_analysis: confirmedAnalysis(meal.ai_analysis, owner, log.id), meal_score: meal.meal_score } };
  }
  const recent = await withTimeout(base44.entities.MealLog.filter({ user_id: owner }, "-created_date", 7),
    6000, "Recent meals").catch(() => []);
  const excluded = recent.filter(row => row?.user_id === owner).flatMap(row => {
    const analysis = readAiAnalysis(row);
    return [...(Array.isArray(analysis?.smart_swaps) ? analysis.smart_swaps : []), analysis?.insight?.smart_swap];
  }).filter(s => typeof s === "string").map(s => s.trim().toLowerCase());
  await requireAiConsent(owner, active);
  const response = await withTimeout(base44.functions.invoke("analyzeMeal", {
    user_id: owner, raw_text: log.raw_text, meal_log_id: log.id,
    wellness_goal: log.wellness_goal || "general wellness", short_input: log.raw_text.length <= 8,
    excluded_swaps: excluded,
  }), 18000, "analysis");
  const analysis = confirmedAnalysis(response, owner, log.id);
  const profile = await requireAiConsent(owner, active);
  if (analysis.smart_swaps) analysis.smart_swaps = analysis.smart_swaps.filter(s => !excluded.includes(s.trim().toLowerCase()));
  const insight = analysis.insight;
  if (insight?.smart_swap && excluded.includes(insight.smart_swap.trim().toLowerCase())) insight.smart_swap = null;
  const note = analysis.tone_safety_note || insight?.tone_safety_note;
  const recentNote = Date.now() - Date.parse(profile.last_disclaimer_shown_at) < 7 * 86400000;
  if (recentNote) {
    analysis.tone_safety_note = null;
    if (insight) insight.tone_safety_note = null;
  }
  const update = { ai_analysis: analysis };
  if (analysis.meal_score != null) update.meal_score = analysis.meal_score;
  if ((await readMeal(log)).ai_analysis) throw new Error("Meal changed");
  await requireAiConsent(owner, active);
  const saved = await withTimeout(base44.entities.MealLog.update(log.id, update), 6000, "Save");
  if (!matches(saved, log) || !saved.ai_analysis || macros.some(key => saved.ai_analysis.summary?.[key] !== analysis.summary[key]) ||
      saved.ai_analysis.insight?.headline !== insight?.headline || saved.meal_score !== update.meal_score) {
    throw new Error("Estimate unconfirmed");
  }
  confirmedAnalysis(saved.ai_analysis, owner, log.id);
  await requireAiConsent(owner, active);
  if (note && !recentNote) {
    await withTimeout(base44.entities.UserProfile.update(profile.id, { last_disclaimer_shown_at: new Date().toISOString() }),
      6000, "Save").catch(() => {});
  }
  if (!insight) return { update };
  await requireAiConsent(owner, active);
  const { headline, wellness_impact, action_items, smart_swap, confidence, tone_safety_note } = insight;
  const side = await withTimeout(base44.entities.NutritionInsight.create({
    user_id: owner, meal_log_id: log.id, day_key: log.day_key, meal_description: log.raw_text,
    wellness_goal: log.wellness_goal || "general wellness", headline, wellness_impact, action_items,
    smart_swap, confidence: confidence || "medium", tone_safety_note, user_feedback: "none",
  }), 6000, "Save").catch(() => null);
  await requireAiConsent(owner, active);
  if (invalid(side) || !side.id || side.user_id !== owner || side.meal_log_id !== log.id ||
    side.day_key !== log.day_key || side.headline !== headline) return { update };
  return { update, insight: side };
}
