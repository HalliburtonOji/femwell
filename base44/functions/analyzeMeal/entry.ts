/* global Deno */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import OpenAI from 'npm:openai';

const openai = new OpenAI({ apiKey: Deno.env.get("OPENAI_API_KEY") });

// Timeout guard — an awaited platform/AI call that HANGS would wedge the function.
function withTimeout(p: Promise<any>, ms: number, label: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}-timeout-${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const validRecord = (user: any) => typeof user?.id === "string" && !!user.id.trim() &&
  !user.error && user.ok !== false && user.success !== false;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Guard the platform auth + body-parse so a stalled platform call can never
    // wedge the function with no response (the unguarded-await hang class).
    let user;
    try {
      user = await withTimeout(base44.auth.me(), 5000, 'auth');
    } catch {
      return Response.json({ error: 'Auth unavailable', analysis_unavailable: true }, { status: 503 });
    }
    if (!validRecord(user)) return Response.json({ error: 'Unauthorized', analysis_unavailable: true }, { status: 401 });

    const body = await withTimeout(req.json(), 4000, 'parse').catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ error: 'Bad request', analysis_unavailable: true }, { status: 400 });
    const {
      raw_text,
      cycle_phase,
      energy_level,
      digestion_score,
      wellness_goal,
      meal_log_id,
      short_input,
      excluded_swaps,
    } = body;

    if (typeof raw_text !== "string" || !raw_text.trim() || raw_text.length > 4000) {
      return Response.json({ error: "Check the meal description", analysis_unavailable: true }, { status: 400 });
    }
    const userId = user.id;
    const denied = () => Response.json({ error: "Account or AI consent unavailable", analysis_unavailable: true }, { status: 403 });
    if (body.user_id !== undefined && body.user_id !== userId) return denied();
    if (meal_log_id != null && (typeof meal_log_id !== "string" || !meal_log_id.trim())) return denied();

    // Check the signed-in account, the exact parent record and every active
    // profile before sending data and again before using the returned answer.
    const validRow = (row: any) => validRecord(row) && row.user_id === userId;
    async function verifyAccess() {
      const profiles = await withTimeout(base44.entities.UserProfile.filter({ user_id: userId },
        "-updated_date", 100), 4000, "consent");
      if (!Array.isArray(profiles) || !profiles.length || profiles.length >= 100 ||
          profiles.error || profiles.partial || profiles.failed ||
          profiles.some(row => !validRow(row) || row.consent_ai_processing !== true) ||
          new Set(profiles.map(row => row.id)).size !== profiles.length) return null;
      if (meal_log_id) {
        const rows = await withTimeout(base44.entities.MealLog.filter({ id: meal_log_id, user_id: userId },
          "-created_date", 2), 4000, "meal");
        if (!Array.isArray(rows) || rows.length !== 1 || rows.error || rows.partial || rows.failed ||
            !validRow(rows[0]) || rows[0].id !== meal_log_id ||
            typeof rows[0].raw_text !== "string" || rows[0].raw_text.trim() !== raw_text.trim()) return null;
      }
      const current = await withTimeout(base44.auth.me(), 4000, "account");
      if (!validRecord(current) || current.id !== userId) return null;
      const allowed = (key: string) => profiles.every(row => row[key] === true);
      return {
        cycle: allowed("consent_cycle_data"),
        mood: allowed("consent_mood_data"),
        health: allowed("consent_health_data"),
      };
    }
    const consent = await verifyAccess();
    if (!consent) return denied();

    const phase = consent.cycle && ["menstrual", "follicular", "ovulatory", "luteal"].includes(cycle_phase)
      ? cycle_phase : null;
    const goal = ["general wellness", "general_wellness"].includes(wellness_goal) ||
      (consent.mood && ["energy", "mood_support"].includes(wellness_goal)) ||
      (consent.health && ["gut_health", "anti_inflammatory", "hormone_support", "weight_balance"].includes(wellness_goal))
      ? wellness_goal : null;

    const macros = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g"];
    function usable(data: any, items: any[]) {
      return data && !data.error && !data.failed && !data.partial && !data.analysis_unavailable &&
        data.ok !== false && data.success !== false && items.length > 0 &&
        items.every(item => typeof item?.name === "string" && item.name.trim() &&
          (item.quantity_text == null || typeof item.quantity_text === "string") &&
          macros.every(key => item[key] === undefined || (Number.isFinite(item[key]) && item[key] >= 0))) &&
        macros.some(key => Math.round(items.reduce((sum, item) => sum + (item[key] || 0), 0)) > 0);
    }

    async function saveItems(items: any[]) {
      if (!meal_log_id) return;
      const entity = base44.asServiceRole.entities.MealItems;
      const existing = await withTimeout(entity.filter({ meal_log_id, source: "ai" }, "-created_date", 21), 4000, "items");
      if (!Array.isArray(existing) || existing.length > items.length || existing.error || existing.failed ||
          existing.partial || existing.ok === false || existing.success === false ||
          new Set(existing.map(row => row?.id)).size !== existing.length) throw new Error("Items unconfirmed");
      const pending = items.map(item => ({
        meal_log_id, source: "ai", name: item.name, quantity_text: item.quantity_text || "",
        calories: item.calories || 0, protein_g: item.protein_g || 0, carbs_g: item.carbs_g || 0,
        fat_g: item.fat_g || 0, fiber_g: item.fiber_g || 0,
      }));
      const matches = (row: any, item: any) => validRecord(row) && !row.partial &&
        (!row.user_id || row.user_id === userId) && Object.keys(item).every(key => row[key] === item[key]);
      // Reconcile an earlier attempt without replacing manual items or guessing
      // which of two differently estimated portions should win.
      for (const row of existing) {
        const index = pending.findIndex(item => matches(row, item));
        if (index < 0) throw new Error("Previous estimate differs");
        pending.splice(index, 1);
      }
      for (let index = 0; index < pending.length; index += 5) {
        if (!await stillAllowed()) throw new Error("Access changed");
        const batch = pending.slice(index, index + 5);
        const receipts = await Promise.all(batch.map(item => withTimeout(entity.create(item), 6000, "write")));
        if (receipts.some((row, i) => !matches(row, batch[i]))) throw new Error("Item write unconfirmed");
      }
    }

    async function stillAllowed() {
      const current = await verifyAccess();
      return current && (!consent.cycle || current.cycle) &&
        (!consent.health || current.health) && (!consent.mood || current.mood);
    }

    const score = (value: unknown) => typeof value === "number" && value >= 0 && value <= 10 ? value : "unknown";
    const energy = consent.mood ? score(energy_level) : "unknown";
    const digestion = consent.health ? score(digestion_score) : "unknown";
    const phaseContext = {
      menstrual: 'Iron-rich foods are helpful. Energy is lower — warming, nourishing meals support the body.',
      follicular: 'Rising estrogen supports more carbs for energy. Lighter, vibrant foods work well.',
      ovulatory: 'Peak energy. Lighter meals. Zinc and antioxidants are beneficial.',
      luteal: 'Slightly higher calorie needs. Magnesium, B6, and complex carbs help with PMS.',
    };

    const phaseInstruction = phase && phaseContext[phase]
      ? `\n\nCycle context: ${phase} phase — ${phaseContext[phase]} Include one phase-specific suggestion. Never be prescriptive.`
      : '';

    // Only the current meal is sent to the provider. Filter previous swaps locally.
    const recent = Array.isArray(excluded_swaps)
      ? excluded_swaps.slice(0, 20).filter(s => typeof s === "string").map(s => s.trim().toLowerCase()) : [];

    // Clean fast-degrade payload: returned (HTTP 200) whenever the LLM is slow
    // or errors, so the client never waits past its own guard and can show a
    // tidy "couldn't estimate" state instead of a spinner that never resolves.
    const UNAVAILABLE = {
      summary: { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
      items: [], smart_swaps: [], analysis_unavailable: true,
    };

    // ── Short-input quality guard: compact output only ────────────────────
    if (short_input === true) {
      let compact;
      try {
        // LLM guard (13s) sits BELOW the client's 18s guard so a slow call
        // degrades to a clean response here rather than being abandoned client-side.
        const compactResponse = await withTimeout(openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [
            {
              role: "system",
              content: "You are a concise nutrition assistant. Return valid JSON only. Keep output minimal."
            },
            {
              role: "user",
              content: `Short meal input: "${raw_text}". Return this exact JSON (keep it minimal — up to 3 items, no prose):
{
  "summary": { "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0 },
  "items": [ { "name": "string", "quantity_text": "string", "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0 } ],
  "smart_swaps": ["one brief swap"]
}
Sum items into summary. Max 3 items.`
            }
          ],
          response_format: { type: "json_object" }
        }), 13000, 'llm');
        compact = JSON.parse(compactResponse.choices[0].message.content);
      } catch {
        return Response.json(UNAVAILABLE);
      }
      const items = Array.isArray(compact?.items) ? compact.items.slice(0, 3) : [];
      if (!usable(compact, items)) return Response.json(UNAVAILABLE);
      compact.items = items;
      compact.summary = {
        calories: Math.round(items.reduce((s, i) => s + (i.calories || 0), 0)),
        protein_g: Math.round(items.reduce((s, i) => s + (i.protein_g || 0), 0)),
        carbs_g: Math.round(items.reduce((s, i) => s + (i.carbs_g || 0), 0)),
        fat_g: Math.round(items.reduce((s, i) => s + (i.fat_g || 0), 0)),
        fiber_g: Math.round(items.reduce((s, i) => s + (i.fiber_g || 0), 0)),
      };
      // Dedupe swaps server-side too
      if (Array.isArray(compact.smart_swaps)) {
        compact.smart_swaps = compact.smart_swaps.filter(sw => typeof sw === "string" && sw.trim() && !recent.includes(sw.trim().toLowerCase()));
      }

      if (!await stillAllowed()) return denied();
      await saveItems(items);

      return Response.json({ ...compact, user_id: userId, meal_log_id });
    }

    // ── Full-length analysis ──────────────────────────────────────────────
    let data;
    try {
      const response = await withTimeout(openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: `You are a friendly, supportive nutrition assistant for a women's wellness app.
Analyse meal descriptions and return structured JSON with warm, non-diagnostic insights.
Never make medical claims. Use language like "may support", "you might notice", "consider".
Return valid JSON only.`
        },
        {
          role: "user",
          content: `Analyse this meal for a woman${phase ? ` currently in the ${phase} phase of her cycle` : ''}.

Meal: "${raw_text}"
User context: cycle phase: ${phase || 'unknown'}, energy: ${energy}/10, digestion: ${digestion}/10, wellness goal: ${goal || 'general wellness'}${phaseInstruction}

Return this exact JSON structure:
{
  "summary": { "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0 },
  "items": [ { "name": "string", "quantity_text": "string", "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0 } ],
  "quick_check": { "supports": ["energy"], "bullets": ["string","string","string"], "micro_action": "string", "action_type": "water|breathwork|walk|snack|journal" },
  "meal_score": 7,
  "smart_swaps": ["one brief swap"],
  "wellness_goal_match": "short phrase",
  "tone_safety_note": "brief disclaimer",
  "insight": {
    "headline": "catchy 5-8 word headline",
    "wellness_impact": "2-3 warm sentences",
    "action_items": "1-2 practical next steps",
    "smart_swap": "one ingredient swap suggestion",
    "confidence": "low|medium|high"
  }
}

IMPORTANT:
- summary MUST be the sum of items' macros.
- meal_score is a SINGLE NUMBER from 1 to 10 (10 = excellent balance/quality).
- All macro fields are integers.`
        }
      ],
      response_format: { type: "json_object" }
      }), 13000, 'llm');
      data = JSON.parse(response.choices[0].message.content);
    } catch {
      return Response.json(UNAVAILABLE);
    }

    // Server-side sum recompute to guarantee summary never stays zero.
    const items = Array.isArray(data?.items) ? data.items.slice(0, 20) : [];
    if (!usable(data, items)) return Response.json(UNAVAILABLE);
    data.items = items;
    data.summary = {
      calories: Math.round(items.reduce((s, i) => s + (i.calories || 0), 0)),
      protein_g: Math.round(items.reduce((s, i) => s + (i.protein_g || 0), 0)),
      carbs_g: Math.round(items.reduce((s, i) => s + (i.carbs_g || 0), 0)),
      fat_g: Math.round(items.reduce((s, i) => s + (i.fat_g || 0), 0)),
      fiber_g: Math.round(items.reduce((s, i) => s + (i.fiber_g || 0), 0)),
    };

    // Normalize meal_score to 1–10 single number if it came back as object.
    if (data.meal_score && typeof data.meal_score === 'object') {
      const vals = ['protein', 'veg_fiber', 'balance']
        .map(k => Number(data.meal_score[k]))
        .filter(n => Number.isFinite(n));
      if (vals.length) {
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        data.meal_score = Math.min(10, Math.max(1, Math.round(avg * 2)));
      }
    } else if (typeof data.meal_score === 'number' && data.meal_score <= 5) {
      data.meal_score = Math.min(10, Math.round(data.meal_score * 2));
    }

    // Dedupe swaps server-side too.
    if (Array.isArray(data.smart_swaps)) {
      data.smart_swaps = data.smart_swaps.filter(sw => typeof sw === "string" && sw.trim() && !recent.includes(sw.trim().toLowerCase()));
    }

    if (!await stillAllowed()) return denied();
    await saveItems(items);

    return Response.json({ ...data, user_id: userId, meal_log_id });
  } catch {
    return Response.json({ error: 'Analysis unavailable', analysis_unavailable: true }, { status: 503 });
  }
});
