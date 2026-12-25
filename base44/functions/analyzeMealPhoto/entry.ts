/* global Deno */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import OpenAI from 'npm:openai';

// Photo logging — uses the SAME OpenAI key + SAME gpt-4o-mini vision model for BOTH:
//   • mode "meal" (default, unchanged): a meal photo → editable macro draft.
//   • mode "schedule" (NEW): a screenshot of a work rota / roster / list of events →
//     structured, REVIEWABLE schedule entries (dates, times, shifts, event names).
// No new function, no new key — one multimodal path, branched by `mode`. The client
// ALWAYS shows a review/confirm step for schedule mode before anything is saved.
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
    let user;
    try {
      user = await withTimeout(base44.auth.me(), 5000, 'auth');
    } catch {
      return Response.json({ error: 'Auth unavailable', analysis_unavailable: true }, { status: 503 });
    }
    if (!validRecord(user)) return Response.json({ error: 'Unauthorized', analysis_unavailable: true }, { status: 401 });

    const body = await withTimeout(req.json(), 4000, 'parse').catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ error: 'Bad request', analysis_unavailable: true }, { status: 400 });

    const { image_base64, cycle_phase, wellness_goal, meal_log_id, mode, reference_date, intent_text, time_of_day } = body;
    if (mode != null && !["meal", "intent", "schedule"].includes(mode)) {
      return Response.json({ error: "Check the requested mode", analysis_unavailable: true }, { status: 400 });
    }
    if (typeof image_base64 !== "string" || image_base64.length > 8_000_000 ||
        !/^(?:data:image\/(?:jpeg|png|webp|gif);base64,)?[a-zA-Z0-9+/]+={0,2}$/.test(image_base64)) {
      return Response.json({ error: "Check the image", analysis_unavailable: true }, { status: 400 });
    }
    const imageUrl = image_base64.startsWith("data:") ? image_base64 : `data:image/jpeg;base64,${image_base64}`;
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
            !validRow(rows[0]) || rows[0].id !== meal_log_id) return null;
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

    // ── INTENT MODE (NEW) — classify what the user means from image + their words ──
    // The photo logger is NOT schedule-only: it routes to food / symptom / moment /
    // schedule based on the user's stated intent AND what's in the image. Returns a
    // classification + a meal-type guess + whether it's retrospective (already happened)
    // vs a plan. The CLIENT owns the follow-up chips + review/confirm before any save.
    if (mode === 'intent') {
      const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(reference_date || ''))
        ? String(reference_date) : new Date().toISOString().slice(0, 10);
      const said = typeof intent_text === "string" ? intent_text.slice(0, 300) : "";
      const tod = ["morning", "afternoon", "evening"].includes(time_of_day) ? time_of_day : "";
      const INTENT_UNAVAILABLE = { kind: 'intent', detected: 'other', is_retrospective: true, title: '', meal_type_guess: null, analysis_unavailable: true, notes: '' };

      let data;
      try {
        const response = await withTimeout(openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: `You classify what a user is trying to log from a PHOTO plus their own words, for a women's wellness app. Pick the single best category and a few hints. If the user's words state the intent, trust them over the image. Return valid JSON only.` },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `The user added this image and said: "${said || '(nothing)'}". Today is ${refDate}${tod ? `, it is currently ${tod}` : ''}.
Return EXACT JSON:
{
  "kind": "intent",
  "detected": "food" | "schedule" | "symptom" | "moment" | "other",
  "is_retrospective": true | false,
  "title": "short human label of what's in the image (<=6 words)",
  "meal_type_guess": "breakfast" | "lunch" | "dinner" | "snack" | null,
  "notes": "one short honest sentence"
}
Guidance: a receipt, a plate of food, a menu, a fridge, groceries → "food". A work rota / roster / shift timetable or a list of future events → "schedule" (is_retrospective=false). A rash / swelling / medication box / note about feeling unwell → "symptom". A scenic / selfie / pet / keepsake with no data → "moment". "is_retrospective" is true when it describes something that ALREADY happened (a meal eaten, a symptom felt, a moment), false when it's a plan for the future. meal_type_guess only for food (use the time of day + any words as a hint).`,
                },
                { type: "image_url", image_url: { url: imageUrl } },
              ],
            },
          ],
          response_format: { type: "json_object" },
        }), 25000, 'vision-intent');
        data = JSON.parse(response.choices[0].message.content);
      } catch {
        return Response.json(INTENT_UNAVAILABLE);
      }

      if (!await stillAllowed()) return denied();
      const det = ['food', 'schedule', 'symptom', 'moment', 'other'].includes(data?.detected) ? data.detected : 'other';
      const mt = ['breakfast', 'lunch', 'dinner', 'snack'].includes(data?.meal_type_guess) ? data.meal_type_guess : null;
      return Response.json({
        kind: 'intent',
        detected: det,
        is_retrospective: typeof data?.is_retrospective === 'boolean' ? data.is_retrospective : (det !== 'schedule'),
        title: data?.title ? String(data.title).slice(0, 60) : '',
        meal_type_guess: mt,
        notes: data?.notes ? String(data.notes).slice(0, 200) : '',
      });
    }

    // ── SCHEDULE MODE (NEW) — read a rota / event list → reviewable entries ──────
    if (mode === 'schedule') {
      const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(reference_date || ''))
        ? String(reference_date)
        : new Date().toISOString().slice(0, 10);

      // Clean fast-degrade payload — returned 200 whenever vision is slow/unreadable so
      // the client can show a tidy "couldn't read it" state and never auto-commits.
      const SCHED_UNAVAILABLE = { kind: 'schedule', entries: [], detected_type: 'unknown', analysis_unavailable: true, notes: '' };

      let data;
      try {
        const response = await withTimeout(openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [
            {
              role: "system",
              content: `You read a photo or screenshot of a personal SCHEDULE — a work rota/roster of shifts, or a list of upcoming events/appointments — and extract structured calendar entries a person can review before saving. You never invent entries. If something is unreadable or ambiguous, say so in "notes" and lower confidence. Return valid JSON only.`,
            },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `Extract every shift/entry from this work rota or schedule image. Today's date is ${refDate}.
Return this EXACT JSON:
{
  "kind": "schedule",
  "detected_type": "rota" | "event_list" | "unknown",
  "location": "the shared location/place if the SAME one applies to every row (else null)",
  "entries": [
    {
      "title": "string — shift/event name (e.g. 'Work shift', 'Early', 'Dentist')",
      "date": "YYYY-MM-DD or null",
      "day_label": "string as printed (e.g. 'Wed', '01 Wed', 'Tue 9 Jul') or null",
      "start": "HH:MM 24h or null",
      "end": "HH:MM 24h or null",
      "end_next_day": true or false,
      "location": "this row's place/location or null",
      "done": true or false,
      "confidence": "low" | "medium" | "high"
    }
  ],
  "notes": "one short honest sentence about anything ambiguous, unread, or assumed"
}
Rules:
- Times in 24h. A day-of-month + a visible month/year header → combine into a full "date" (e.g. day "01" under a "July 2026" header → "2026-07-01"). If only a weekday is shown, resolve "date" to the next upcoming date for that weekday relative to today and keep the printed text in "day_label".
- OVERNIGHT: if the shift ends after midnight (e.g. "3:00 PM – 12:00 AM" or an end time that is 00:00 or earlier than the start), set "end_next_day": true and end "00:00". Otherwise false.
- LOCATION: capture each row's place; if every row shares the same place, also set the top-level "location".
- DONE: set "done": true when a row is visibly marked completed — a tick/check mark, a green highlight, greyed-out, or struck through (already worked). Else false.
- Up to 30 entries. If the image is not a schedule, return detected_type "unknown", empty entries, and a note.`,
                },
                { type: "image_url", image_url: { url: imageUrl } },
              ],
            },
          ],
          response_format: { type: "json_object" },
        }), 25000, 'vision-schedule');
        data = JSON.parse(response.choices[0].message.content);
      } catch {
        return Response.json(SCHED_UNAVAILABLE);
      }

      if (!await stillAllowed()) return denied();
      // Normalise defensively — never trust the shape blindly; cap at 20; NEVER write
      // anything here (the client reviews + saves). This endpoint only PARSES.
      const entries = Array.isArray(data?.entries) ? data.entries.slice(0, 30) : [];
      const sharedLoc = data?.location ? String(data.location).slice(0, 80) : null;
      return Response.json({
        kind: 'schedule',
        detected_type: ['rota', 'event_list', 'unknown'].includes(data?.detected_type) ? data.detected_type : 'unknown',
        location: sharedLoc,
        entries: entries.map((e: any) => {
          const start = /^\d{1,2}:\d{2}$/.test(String(e?.start || '')) ? e.start : null;
          const end = /^\d{1,2}:\d{2}$/.test(String(e?.end || '')) ? e.end : null;
          // Derive overnight defensively too (model flag OR end<=start with both present).
          const overnight = !!e?.end_next_day || (!!start && !!end && end <= start);
          return {
            title: String(e?.title || 'Work shift').slice(0, 80),
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(e?.date || '')) ? e.date : null,
            day_label: e?.day_label ? String(e.day_label).slice(0, 40) : null,
            start, end,
            end_next_day: overnight,
            location: e?.location ? String(e.location).slice(0, 80) : sharedLoc,
            done: !!e?.done,
            confidence: ['low', 'medium', 'high'].includes(e?.confidence) ? e.confidence : 'low',
          };
        }),
        notes: data?.notes ? String(data.notes).slice(0, 240) : '',
      });
    }

    // ── MEAL MODE (default, UNCHANGED) ──────────────────────────────────────────
    // Clean fast-degrade payload (same convention as analyzeMeal) — returned 200
    // whenever the vision call is slow or can't read the photo, so the client
    // always gets a parseable response and can show a tidy "couldn't read it" state.
    const UNAVAILABLE = {
      summary: { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
      items: [], smart_swaps: [], analysis_unavailable: true,
    };

    let data;
    try {
      const response = await withTimeout(openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: `You are a friendly, supportive nutrition assistant for a women's wellness app.
Look at the meal photo and estimate its foods and macros as a warm, NON-diagnostic draft.
Never make medical claims. These are gentle estimates the user will edit — be reasonable, not precise.
Return valid JSON only.`,
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Estimate the meal in this photo${phase ? ` (the user is in the ${phase} phase)` : ''}${goal ? `, wellness goal: ${goal}` : ''}.
Return this exact JSON:
{
  "summary": { "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0 },
  "items": [ { "name": "string", "quantity_text": "string", "calories": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "fiber_g": 0 } ],
  "smart_swaps": ["one brief gentle swap"],
  "photo_confidence": "low|medium|high"
}
Identify up to 5 visible items. summary MUST be the sum of items' macros. All macro fields are integers. If the image is not food or is unreadable, return all-zero summary, empty items, and photo_confidence "low".`,
              },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }), 25000, 'vision');
      data = JSON.parse(response.choices[0].message.content);
    } catch {
      return Response.json(UNAVAILABLE);
    }

    // Server-side sum recompute so the summary is never out of step with items.
    const items = Array.isArray(data?.items) ? data.items.slice(0, 5) : [];
    if (!usable(data, items)) return Response.json(UNAVAILABLE);
    data.items = items;
    data.summary = {
      calories: Math.round(items.reduce((s, i) => s + (i.calories || 0), 0)),
      protein_g: Math.round(items.reduce((s, i) => s + (i.protein_g || 0), 0)),
      carbs_g: Math.round(items.reduce((s, i) => s + (i.carbs_g || 0), 0)),
      fat_g: Math.round(items.reduce((s, i) => s + (i.fat_g || 0), 0)),
      fiber_g: Math.round(items.reduce((s, i) => s + (i.fiber_g || 0), 0)),
    };

    if (!await stillAllowed()) return denied();
    await saveItems(items);

    return Response.json({ ...data, user_id: userId, meal_log_id });
  } catch {
    return Response.json({ error: 'Analysis unavailable', analysis_unavailable: true }, { status: 503 });
  }
});
