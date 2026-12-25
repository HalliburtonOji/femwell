// NutritionEliteShell — the ELEVATED, FULLY-WIRED Nutrition page. The exact Nutrition analogue of
// PlannerEliteShell: self-loading against real base44 entities; every control persists (optimistic
// write + try/catch rollback + a flash() toast). Rendered by /NutritionElite (parallel test route)
// while the live "Nutrition" mapping stays untouched.
//
// Craft elevated ~3 levels over the demo: lush flora hero (phase bloom + bouquet + resting creature),
// dimensional Clipboard cards, oxblood script headings, the full card language (two stacked horizontal
// sub-sliders per board + gold hairline divider + board ‹ › arrows + colour pills + accent-rim
// sub-cards), tasteful reduced-motion-safe motion. ALL 8 surfaces, STRIP NOTHING.
//
// REAL DATA (no new base44 function — entities + existing dispatchers only, copied from NutritionHub):
//   • MealLog (create/delete; today + history; ai_analysis.summary macros via the nutrition spine).
//   • HydrationLog (create today; +250/+500 quick water).
//   • MealPlans (this week's plan; today's dinner cell).  • ShoppingList (read + toggle is_checked).
//   • MealTemplates (recipes/recents).  • NutritionProfile (hydration_target_ml, goal_mode).
//   • BodyMetrics + UserProfile → deriveTargets (energy/protein/fibre/iron) + cycle phase.
//   • WeeklyInsights/NutritionInsight → graceful insights text (falls back to a stage line).
//   • Logger → the existing UnifiedLogger mounted in a SheetShell with onLogged → refresh.
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import {
  Plus, X, Check, Droplet, UtensilsCrossed, Target, BookOpen,
  CalendarDays, ShoppingBasket, TrendingUp, Sparkles, Leaf, Mic, Loader, Repeat, Beef, Wheat,
  Apple, Flame, ListChecks, Salad, Search, Star, Camera, ScanLine, Fish, Carrot,
  Clock, RefreshCw, ShieldCheck, HeartHandshake, Sprout, ChefHat, ArrowRight,
  Eye, EyeOff, Dumbbell, Baby, HeartPulse, ChevronRight, PlayCircle, ChevronUp, ChevronDown, Copy, Share2, Trash2,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { format, startOfWeek } from "date-fns";
import { T as editorial, SERIF, UI } from "@/components/journal/Editorial";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import * as Dialog from "@radix-ui/react-dialog";
import { FwFloraHero } from "@/components/brand/PageTop";
import { FwCard, FW_OXBLOOD } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";
import { cwOf, floraKeyframes, Pollinator, FlowerGlyph, SprigDivider } from "@/components/brand/flora";
import { QuickRow } from "@/components/brand/QuickRow";
import MonthlyCalendarCard from "@/components/planner/MonthlyCalendarCard";
import DayDetailSheet from "@/components/planner/DayDetailSheet";
import UnifiedLogger from "@/components/nutrition/UnifiedLogger";
import CookVideo from "@/components/nutrition-elite/CookVideo";
import { getCurrentCyclePhase, phaseLabel } from "@/utils/cyclePhase";
import { deriveTargets } from "@/utils/nutritionTargets";
import { dayNutrition } from "@/utils/foodModel";
import { mealEstimate } from "@/utils/cofid";
import { getMealSummary, inferMealTypeFromTime } from "@/utils/nutritionAiAnalysis";
import { withTimeout } from "@/utils/safeEntity";
import { generateMeal, generationError, mealScope, mealSlots } from "@/components/nutrition/mealGeneration";
import { requireAiConsent } from "@/utils/aiConsent";
import { loggerReceipt, readWater, readManualDay, syncWater } from "../manualLogger";
import { WaterNotice } from "../WaterNotice";
import {
  changeKitchenRow, conflictsWithChoices, createKitchenRow, readKitchenRows,
  removeKitchenRow, saveShopping, validateMenu, verifyNutritionOwner,
} from "./nutritionWrites";
import {
  RECIPE_LIBRARY, RECIPE_FILTERS, filterRecipes, pantryCategoryFor,
  recipeMatchesPantry, generateRecipe, generatePlanDays, recipeByTitle,
} from "@/data/recipeLibrary";
import { NUTRITION_MYTHS } from "@/data/nutritionMyths";
import {
  OXBLOOD, lbl, subCard, focusPill, Pill, Panel, StackedCard, BoardBody, TopChrome,
  SliderArrows, makeCalendarOverlay, Deck,
} from "@/components/brand/SliderKit";

const CalendarOverlay = makeCalendarOverlay(MonthlyCalendarCard, DayDetailSheet);

const T = { ...editorial, paper: C.sunk, paperHi: C.surface, paperDeep: C.hair, ink: C.ink, muted: C.slate };
const NUTRITION_CSS = `
#main-content > div.fw-nutrition { background-image: none !important; }
.fw-nutrition .fw-clipboard-track section, .fw-nutrition[role="dialog"] { overflow-wrap: anywhere; }
.fw-nutrition button[aria-label*="board"], .fw-nutrition button[aria-label*="lens"] { min-width: 44px; min-height: 44px; }
.fw-nutrition button[aria-label^="Board "], .fw-nutrition button[aria-label^="Lens "] { min-width: 44px; min-height: 44px; background-clip: content-box !important; padding: 18px !important; }
.fw-nutrition .fw-clipboard-track + div { gap: 4px !important; }
.fw-nutrition .fw-clipboard-track + div > div, .fw-nutrition .fw-deck-track + div > div { gap: 0 !important; }
.fw-nutrition button[aria-label="Previous board"], .fw-nutrition button[aria-label="Next board"] { background: ${C.surface} !important; border-color: ${C.hair} !important; }
.fw-nutrition button[aria-label="Remove"], .fw-nutrition button[aria-label^="Remove "] { min-width: 44px; }
.fw-nutrition .fw-clipboard-track section button:focus-visible { outline-offset: -2px; }
.fw-nutrition .fw-clipboard-track section [style*="background: rgb(236, 231, 218)"] { background: ${C.sunk} !important; }
.fw-nutrition .fw-clipboard-track section { background: ${C.surface} !important; border-color: ${C.hair} !important; box-shadow: ${CLEAN_SHADOW} !important; }
.fw-nutrition .fw-clipboard-track button, .fw-nutrition .fw-topchrome, .fw-nutrition[role="dialog"] button, .fw-nutrition .fw-elite-press { min-height: 44px; }
.fw-nutrition .fw-hero-ctl button { flex: 1 1 0 !important; min-width: 0; }
.fw-nutrition input:not([type="checkbox"]):not([type="file"]), .fw-nutrition textarea { font-size: 16px !important; }
.fw-nutrition :is(button,input,textarea,select,a):focus-visible { outline: 2px solid ${C.ink}; outline-offset: 2px; }
.fw-nutrition .fw-v2-swipe + div button { min-width: 44px; min-height: 44px; background-clip: content-box !important; padding: 18px 14px; }
@media (prefers-reduced-motion: reduce) {
  .fw-nutrition *, .fw-nutrition *::before, .fw-nutrition *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;

// ── tasteful, reduced-motion-safe motion ─────────────────────────────────────
const ELITE_MOTION = `
@keyframes fwEliteIn { from { opacity:0; transform: translateY(10px); } to { opacity:1; transform:none; } }
.fw-elite-in { animation: fwEliteIn .5s cubic-bezier(.4,0,.2,1) both; }
.fw-elite-press { transition: transform .12s ease; }
.fw-elite-press:active { transform: scale(.97); }
@media (prefers-reduced-motion: reduce){ .fw-elite-in{ animation:none } .fw-elite-press{ transition:none } }
`;

// phase → bloom/colourway for the hero (same semantic phase set as Planner)
const PHASE_BLOOM = {
  menstrual: { bloom: "poppy", cw: "crimson", hue: "#BC2E27", note: "Iron-rich, warming foods settle well now." },
  follicular: { bloom: "snowdrop", cw: "sage", hue: "#8FAF8F", note: "Fresh, bright food matches your rising energy." },
  ovulatory: { bloom: "sunflower", cw: "gold", hue: "#D4AF37", note: "Your peak — colour and protein carry it well." },
  luteal: { bloom: "dahlia", cw: "plum", hue: "#8E6E8E", note: "Steady carbs and magnesium soften the dip." },
};
const phaseMeta = (key) => PHASE_BLOOM[key] || PHASE_BLOOM.follicular;

const WATER_GLASS_ML = 250;
const todayKey = () => format(new Date(), "yyyy-MM-dd");
const nowISO = () => new Date().toISOString();

// Find a cook-library recipe for any meal name — exact first, then keyword overlap (so an LLM-named
// "Lemon lentil soup" still surfaces the real "Red Lentil Soup" cook video + ingredients where it can).
const STOP_WORDS = new Set(["with", "and", "the", "your", "some", "made", "over", "into", "from", "warm", "fresh", "easy", "quick", "gentle", "little"]);
function findRecipeFor(name) {
  if (!name) return null;
  const exact = recipeByTitle(name);
  if (exact) return exact;
  const words = String(name).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !STOP_WORDS.has(w));
  if (!words.length) return null;
  let best = null, bestScore = 0;
  for (const r of RECIPE_LIBRARY) {
    const hay = `${r.title} ${(r.ingredients || []).map((i) => i.name).join(" ")}`.toLowerCase();
    let score = 0; words.forEach((w) => { if (hay.includes(w)) score += 1; });
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return bestScore >= 1 ? best : null;
}

// stage label (for the My-plan framing line)
const STAGE_LABEL = {
  teen: "Teen", reproductive: "Reproductive years", "pre-ttc": "Preparing to conceive",
  ttc: "Trying to conceive", pregnant: "Pregnancy", "pregnant-t1": "Pregnancy · first trimester",
  "pregnant-t2": "Pregnancy · second trimester", "pregnant-t3": "Pregnancy · third trimester",
  postpartum: "Postpartum", perimenopause: "Perimenopause", menopause: "Menopause",
  "post-menopause": "Post-menopause",
};
const stageLabel = (profile) => { const s = profile?.life_stage || profile?.stage; return (s && STAGE_LABEL[s]) || "Your stage"; };

// gentle Jess line by stage (NutritionHub parity)
function jessLine(profile) {
  const stage = profile?.life_stage || profile?.stage;
  const byStage = {
    perimenopause: "Steady protein and iron this week can soften the dips — no rules, just a gentle anchor.",
    menopause: "Calcium and a little extra protein go a long way right now. Small, warm meals over big ones.",
    pregnant: "Little and often tends to sit best. Whatever stays down today is enough.",
    postpartum: "Hydration and easy-to-reach food first — feeding yourself counts as much as anything.",
    ttc: "Colour on the plate and good fats are quietly doing a lot for you this season.",
  };
  if (stage && byStage[stage]) return byStage[stage];
  return "However today went, the next plate is a fresh start. One nourishing thing is plenty.";
}

// stage-aware nutrient nudges for the Insights lens (NutritionHub parity, trimmed)
function stageNudges(profile) {
  const stage = profile?.life_stage || profile?.stage;
  const byStage = {
    perimenopause: [
      { label: "Iron", Icon: Beef, cw: "crimson", foods: "lentils · greens · red meat", why: "heavier cycles dip your stores" },
      { label: "Protein", Icon: Fish, cw: "gold", foods: "eggs · fish · beans", why: "steadies energy through the swings" },
      { label: "Calcium", Icon: Leaf, cw: "sage", foods: "yoghurt · sardines · tofu", why: "bones need a little more from here" },
    ],
    menopause: [
      { label: "Calcium", Icon: Leaf, cw: "sage", foods: "dairy · fortified milk · greens", why: "protective as oestrogen settles" },
      { label: "Protein", Icon: Fish, cw: "gold", foods: "fish · eggs · pulses", why: "helps hold onto muscle" },
      { label: "Fibre", Icon: Wheat, cw: "sage", foods: "oats · beans · wholegrains", why: "kind to digestion and heart" },
    ],
    pregnant: [
      { label: "Iron", Icon: Beef, cw: "crimson", foods: "red meat · lentils · spinach", why: "your blood volume is rising" },
      { label: "Calcium", Icon: Leaf, cw: "sage", foods: "milk · yoghurt · cheese", why: "building baby's bones" },
      { label: "Folate", Icon: Sparkles, cw: "gold", foods: "leafy greens · beans", why: "supports early development" },
    ],
    ttc: [
      { label: "Iron", Icon: Beef, cw: "crimson", foods: "lentils · greens · red meat", why: "supports a regular cycle" },
      { label: "Healthy fats", Icon: Apple, cw: "sage", foods: "avocado · olive oil · oily fish", why: "quietly doing a lot this season" },
      { label: "Folate", Icon: Sparkles, cw: "gold", foods: "leafy greens · beans", why: "key before conception" },
    ],
  };
  return byStage[stage] || [
    { label: "Protein", Icon: Fish, cw: "gold", foods: "eggs · fish · beans", why: "keeps energy steady" },
    { label: "Fibre", Icon: Wheat, cw: "sage", foods: "oats · veg · wholegrains", why: "kind to digestion" },
    { label: "Iron", Icon: Beef, cw: "crimson", foods: "leafy greens · lentils", why: "supports energy" },
  ];
}

// tonight's suggested dinner — from this week's plan, else a saved recipe, else a gentle stage idea
const DINNER_BY_STAGE = {
  perimenopause: { name: "Salmon with greens and lentils", why: "iron and omega-3 for where you are" },
  menopause: { name: "Tofu and broccoli stir-fry", why: "calcium and protein, gentle on the evening" },
  pregnant: { name: "Lentil and spinach dahl", why: "iron and folate, easy to keep down" },
  postpartum: { name: "Chicken and vegetable soup", why: "warm, iron-rich and one-handed" },
  ttc: { name: "Salmon traybake with roast veg", why: "good fats and colour for the season" },
};
function suggestedDinner(mealPlan, savedRecipes, profile) {
  const planDays = (mealPlan?.plan_days || []).filter(Boolean);
  if (planDays.length > 0) {
    const todayIdx = (new Date().getDay() + 6) % 7;
    const cell = planDays.find((d) => d?.day === todayIdx)?.dinner;
    const name = Array.isArray(cell) ? cell[0] : (typeof cell === "string" ? cell : cell?.name);
    if (name) return { name, why: "from your plan for tonight" };
  }
  const saved = (savedRecipes || []).filter(Boolean);
  if (saved.length > 0 && (saved[0].title || saved[0].name)) return { name: saved[0].title || saved[0].name, why: "one of your saved recipes" };
  const stage = profile?.life_stage || profile?.stage;
  return DINNER_BY_STAGE[stage] || { name: "Something warm with greens and protein", why: "a gentle, balanced plate for tonight" };
}

// gentle carbs/fat references derived from the energy target (deriveTargets gives protein/fibre/iron only)
const carbsFromEnergy = (kcal) => Math.round((kcal * 0.45) / 4 / 5) * 5;   // ~45% energy, /4 kcal·g, to 5g
const fatFromEnergy = (kcal) => Math.round((kcal * 0.30) / 9 / 5) * 5;     // ~30% energy, /9 kcal·g, to 5g

// "30 plants a week" gentle tally — count distinct plant foods named in today's MealLog raw_text.
// A soft delight, never a scoreboard. Word-list is intentionally small + forgiving.
const PLANT_WORDS = [
  "spinach", "kale", "broccoli", "carrot", "tomato", "onion", "garlic", "pepper", "celery", "potato",
  "sweet potato", "lentil", "chickpea", "bean", "pea", "mushroom", "courgette", "aubergine", "cauliflower",
  "cabbage", "leek", "beetroot", "squash", "pumpkin", "avocado", "cucumber", "rocket", "lettuce", "corn",
  "apple", "banana", "berry", "strawberr", "blueberr", "raspberr", "orange", "lemon", "lime", "mango",
  "rice", "oat", "quinoa", "barley", "wholemeal", "wholewheat", "almond", "walnut", "cashew", "seed",
  "lentils", "hummus", "ginger", "coriander", "parsley", "mint", "basil", "herb", "kimchi", "olive",
];
function countPlants(rows) {
  const text = (rows || []).map((r) => (r?.raw_text || "")).join(" ").toLowerCase();
  if (!text.trim()) return 0;
  const found = new Set();
  for (const w of PLANT_WORDS) { if (text.includes(w)) found.add(w.replace(/s$/, "")); }
  return found.size;
}

// rotating "what's for dinner tonight?" prompts — joyful, whole-life, never clinical
const TABLE_PROMPTS = [
  "What's the most comforting thing you could make tonight?",
  "Is there a dish from home you've been craving lately?",
  "What's wilting in the fridge that wants using up?",
  "Could tonight be a no-cook, assemble-on-the-sofa kind of evening?",
  "What did your nan make that you've never quite recreated?",
  "Fancy cooking something just because it's pretty?",
  "What's a 15-minute dinner that always rescues you?",
];
const TABLE_IDEAS = [
  { title: "A Sunday-roast kind of plate", note: "even on a Tuesday — roast a tray of veg and call it a feast." },
  { title: "Comfort food, fully enjoyed", note: "mac and cheese, no guilt attached. Pleasure is part of nourishment." },
  { title: "Cook something cultural", note: "a dish that tastes like belonging — Eid, Diwali, Lunar New Year, or just home." },
  { title: "Eat with someone", note: "share tonight's plate, even over a video call. Eating together is good for you." },
];

// ── +2 LEVEL-UP DATA — condition watch-lists (evidence-graded, anti-myth) + GLP-1 + feeding ──────
const CONDITIONS = [
  { id: "pcos", label: "PCOS", Icon: Sparkles, cw: "gold",
    body: "There’s no single “PCOS diet”. Gentle, regular meals with some protein and slow carbs help most — and so does inositol, found in citrus and beans. Being kind to yourself works better than any strict plan.",
    watch: ["Some protein at each meal", "Slow carbs, not no carbs", "Citrus and beans (inositol)"] },
  { id: "endo", label: "Endometriosis", Icon: Leaf, cw: "crimson",
    body: "No diet is proven to fix it. Mediterranean-style food may ease pain for some. Be wary of strict cut-out-everything diets from social media — they can do more harm than good.",
    watch: ["Oily fish and walnuts", "Fibre for gut comfort", "Easy on the gut, not strict"] },
  { id: "thyroid", label: "Thyroid", Icon: Fish, cw: "sage",
    body: "For most, Mediterranean-style food beats going fully gluten-free. Get enough selenium and iodine from food, and don’t cut things out on a whim — check with your doctor first.",
    watch: ["Brazil nuts and fish (selenium)", "Dairy and white fish (iodine)", "Eat enough — don’t under-eat"] },
  { id: "peri", label: "Perimenopause", Icon: Beef, cw: "plum",
    body: "Many women fall short on fibre, vitamin D, calcium and iron — and this is the time it matters most. Lean a little more on protein and bone-friendly food. The Nourishment letter goes deeper.",
    watch: ["Protein to keep muscle", "Calcium + vitamin D for bones", "Iron — heavier periods drain it"] },
];
const GLP1_POINTS = [
  { Icon: Beef, label: "Protein first", note: "at every meal — it keeps the muscle you’d otherwise lose" },
  { Icon: Dumbbell, label: "Add some strength training", note: "2–3× a week keeps muscle while you eat less" },
  { Icon: Droplet, label: "Keep drinking water", note: "thirst is easy to miss when you’re less hungry" },
  { Icon: Leaf, label: "Make small meals count", note: "fewer bites, so add colour and variety" },
];
// A legacy device-wide preference has no owner. Only read and write the verified account's keys.
function preferenceKey(owner, setting) {
  return `fw_nutri_v2_${encodeURIComponent(owner)}__${setting}`;
}
function getPreference(owner, setting) {
  try { return localStorage.getItem(preferenceKey(owner, setting)); } catch { return null; }
}
function setPreference(owner, setting, value) {
  try {
    localStorage.setItem(preferenceKey(owner, setting), value);
    return true;
  } catch { return false; }
}
function getListPreference(owner, setting, fromProfile) {
  const raw = getPreference(owner, setting);
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list) && list.every(entry => typeof entry === "string" && entry.trim())) return list;
  } catch { /* use the owned profile for damaged device data */ }
  return String(fromProfile || "").split(",").map(entry => entry.trim()).filter(Boolean);
}

// ── RECOVERED capability — the real meal-plan generator inputs (rides the EXISTING generateMealPlan fn) ──
// Body goals (NutritionProfile.goal_mode enum), cuisine, dietary/allergy hard-constraints, quick ingredients.
const GOAL_MODES = [
  { id: "energy", label: "Energy" }, { id: "tone", label: "Tone & strength" }, { id: "fat_loss", label: "Gentle fat loss" },
  { id: "hormone_support", label: "Hormone support" }, { id: "postpartum", label: "Postpartum" }, { id: "menopause", label: "Menopause" },
];
const GOAL_TO_WELLNESS = { energy: "steady energy", tone: "tone & strength", fat_loss: "gentle, sustainable fat loss", hormone_support: "hormone balance", postpartum: "postpartum recovery", menopause: "menopause support" };
const PLAN_CUISINES = ["Any", "Italian", "Indian", "Mediterranean", "Mexican", "Asian", "Middle Eastern", "British", "Caribbean", "West African"];
const PLAN_DIETARY = ["Vegetarian", "Vegan", "Gluten-Free", "Dairy-Free", "Nut-Free", "Egg-Free", "Shellfish-Free", "High-Protein"];
const QUICK_PLAN_INGREDIENTS = ["chicken", "eggs", "oats", "spinach", "sweet potato", "salmon", "lentils", "chickpeas", "tofu", "avocado", "Greek yoghurt", "brown rice", "broccoli", "banana"];
// Local breakfast/snack idea pools — so the deterministic FALLBACK plan is still a full, varied
// 4-meal week (breakfast/lunch/dinner/snack) when the live generateMealPlan fn isn't reachable.
const FALLBACK_BREAKFASTS = ["Overnight oats with berries & seeds", "Greek yoghurt, banana & walnuts", "Scrambled eggs on wholegrain toast", "Spinach & mushroom omelette", "Porridge with apple & cinnamon", "Smoothie — spinach, banana, oats", "Avocado & poached egg on rye"];
const FALLBACK_SNACKS = ["Apple & a handful of almonds", "Hummus with carrot & pepper sticks", "Greek yoghurt & berries", "Oatcakes with nut butter", "A square of dark chocolate & a satsuma", "Edamame with sea salt", "Cheese & a pear"];

// ── V2 · a WRITTEN Jess summary for the Nutrition page — signal-driven + rotates every load ─────
const V2_GREETINGS = ["Hi", "Hello there", "Right then", "Okay", "Hey", "Morning"];
const V2_FUNNIES = [
  "Reminder: you don't have to earn your dinner. It's just dinner — have the nice one.",
  "Today's forecast: 100% chance you're allowed a snack.",
  "The fridge is not a report card. You're doing better than you think.",
  "Protein, a bit of colour, and something you actually like — that's the whole trick.",
  "If you do just one thing here, snap a photo of a meal. That's it, that's the task.",
  "Hydration counts even when it's tea. I don't make the rules… actually, I do.",
  "Vegetables are just edible confetti. Throw a handful at whatever you're making.",
  "You're allowed to eat the same lunch five days running. It's called having a signature dish.",
];
const pickAt = (arr, s) => (arr.length ? arr[((s % arr.length) + arr.length) % arr.length] : "");
// Module-level so they SURVIVE a remount (the platform re-mounts this route periodically); they reset
// on a real page reload — which is exactly "varies each load" for the seed, and a reliable sheet toggle.
let _v2Seed = null;
let lastKitchen = null;
const v2Seed = () => { if (_v2Seed === null) _v2Seed = Math.floor(Math.random() * 100000); return _v2Seed; };
function nutritionJessSummary(seed, ctx) {
  const { firstName, kcalLeft, glasses, glassesTarget, phaseKey, hasPlan, numbersOff, plants, loggedCount } = ctx;
  const signal = [];
  if (!hasPlan) signal.push("You've no meal plan yet — want me to sort the week so 6pm stops being a crisis?");
  if (glasses < Math.ceil((glassesTarget || 8) / 2)) signal.push("Water's being a bit shy today; a glass now is a kindness to tomorrow-you.");
  if (!numbersOff && kcalLeft > 400) signal.push(`There's room for roughly ${kcalLeft} kcal more — not a target, just a friendly heads-up.`);
  if (plants >= 5) signal.push(`${plants} different plants already today — your gut is basically throwing a little party.`);
  if (phaseKey === "luteal") signal.push("Luteal week: cravings are real and allowed. The dark-chocolate square is a sound decision.");
  if (phaseKey === "menstrual") signal.push("Bleed week — lean into iron and warm things, and feed yourself gently.");
  if (loggedCount === 0) signal.push("Nothing logged yet — a photo of your next plate is the whole job.");
  const g = pickAt(V2_GREETINGS, seed);
  const s = signal.length ? pickAt(signal, seed) : pickAt(V2_FUNNIES, seed + 3);
  const f = pickAt(V2_FUNNIES, seed + (signal.length ? 1 : 4));
  const lead = firstName ? `${g} ${firstName} — ` : `${g} — `;
  return { eyebrow: "Jess · your plate today", body: `${lead}${s} ${f}` };
}

// ── V2 · the top sliding row — UNIFORM-HEIGHT panels (no dead space). Slide 1 = Today-at-a-glance +
// Add-to-today · Slide 2 = the detailed Jess card (with an upward-sliding inner sheet for the deep read).
const SWIPE_H = 380;
// Keep the rail’s geometry stable and mount each heavy board on first approach.
function KitchenBoard({ children }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!window.IntersectionObserver) {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setReady(true);
        observer.disconnect();
      }
    }, { root: ref.current.closest(".fw-clipboard-track"), rootMargin: "0px 110px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref}>{ready ? <BoardBody>{children}</BoardBody> : <BoardBody />}</div>;
}

function KitchenDialog({ title, eyebrowText, onClose, children, fullPage = false, calendarHandoff }) {
  const opener = useRef(document.activeElement);
  return <Dialog.Root open onOpenChange={open => !open && onClose()}>
    <Dialog.Portal>
      <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(25,21,16,.32)", zIndex: 9992 }} />
      <Dialog.Content className="fw-clean fw-nutrition" aria-describedby={undefined}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!calendarHandoff?.current && opener.current?.isConnected) opener.current.focus();
        }}
        style={{
          position: "fixed", inset: fullPage ? 0 : "auto 0 0", zIndex: 9993, margin: "auto",
          maxWidth: fullPage ? undefined : 480, maxHeight: fullPage ? undefined : "88dvh",
          overflowY: "auto", overscrollBehavior: "contain", background: fullPage ? C.ground : C.surface,
          borderRadius: fullPage ? 0 : "24px 24px 0 0", boxShadow: CLEAN_SHADOW,
          padding: "0 18px max(24px, env(safe-area-inset-bottom))",
        }}>
        <div style={{ maxWidth: 480, margin: "auto" }}>
          <div style={{ position: "sticky", top: 0, zIndex: 2, background: fullPage ? C.ground : C.surface,
            display: "flex", alignItems: "center", gap: 10, padding: "18px 0 12px" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={{ color: C.slate, fontSize: 13 }}>{eyebrowText}</span>
              <Dialog.Title style={{ margin: 0, fontSize: 24, overflowWrap: "anywhere" }}>{title}</Dialog.Title>
            </div>
            <button aria-label={"Close " + title.toLowerCase()} onClick={onClose}
              style={{ width: 44, borderRadius: 24, color: C.ink, background: C.sunk }}><X size={18} /></button>
          </div>
          {children}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function JessCard({ eyebrow, digest, chips, sheetSections, accent, open, onOpen, onClose }) {
  const launcher = useRef(null);
  const close = useRef(null);
  const previouslyOpen = useRef(open);
  useEffect(() => {
    if (open === previouslyOpen.current) return;
    previouslyOpen.current = open;
    (open ? close : launcher).current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <FwCard snap={false} minHeight={SWIPE_H} accent={accent} Icon={Leaf} eyebrow={eyebrow} flower="camellia" idx="v2-jess">
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <p style={{ fontFamily: SERIF, fontSize: 15.5, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>{digest}</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{chips.map((c) => (
          <div key={c.label} style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 26, height: 26, borderRadius: 8, background: `${cwOf(c.cw).petal}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><c.Icon size={13} color={cwOf(c.cw).petal} /></span>
            <span style={{ flex: 1, minWidth: 0, fontFamily: SERIF, fontSize: 13.5, color: T.ink, lineHeight: 1.3 }}><b style={{ color: cwOf(c.cw).petal, fontFamily: UI, fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em", marginRight: 6 }}>{c.label}</b>{c.text}</span>
          </div>
        ))}</div>
        <div style={{ marginTop: "auto", paddingTop: 12 }}>
          <button ref={launcher} aria-expanded={open} onClick={onOpen} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, width: "100%", boxSizing: "border-box", background: accent, color: "#fff", border: "none", borderRadius: 12, padding: "12px 16px", fontFamily: UI, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>Open Jess's full read <ChevronUp size={16} /></button>
        </div>
      </div>
      {/* upward-sliding inner sheet — slides up WITHIN the card so it holds much more without growing it */}
      <div onKeyDown={event => { if (event.key === "Escape") onClose(); }} inert={!open} aria-hidden={!open} style={{ position: "absolute", top: -20, left: -20, right: -20, bottom: -20, background: T.paperHi, transform: open ? "translateY(0)" : "translateY(101%)", transition: "transform .34s cubic-bezier(.32,.72,.24,1)", zIndex: 6, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "15px 20px 10px", borderBottom: `1px solid ${T.paperDeep}` }}>
          <Leaf size={15} color={accent} />
          <span style={{ flex: 1, fontFamily: SERIF, fontStyle: "italic", fontSize: 18, fontWeight: 600, color: FW_OXBLOOD }}>Jess's full read</span>
          <button ref={close} onClick={onClose} aria-label="Close Jess’s full read" className="fw-elite-press" style={{ width: 44, height: 30, borderRadius: 999, background: T.paper, border: `1px solid ${T.paperDeep}`, color: T.muted, cursor: "pointer", display: "grid", placeItems: "center" }}><ChevronDown size={17} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "13px 20px 18px", display: "flex", flexDirection: "column", gap: 15 }}>{sheetSections.map((s) => (
          <div key={s.title}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}><span style={{ width: 24, height: 24, borderRadius: 7, background: `${cwOf(s.cw).petal}1F`, display: "grid", placeItems: "center" }}><s.Icon size={12} color={cwOf(s.cw).petal} /></span><span style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: cwOf(s.cw).petal }}>{s.title}</span></div>
            <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.inkSoft, lineHeight: 1.5, margin: 0 }}>{s.body}</p>
            {s.action && <div style={{ marginTop: 8 }}>{s.action}</div>}
          </div>
        ))}</div>
      </div>
    </FwCard>
  );
}
function JessGlanceSwipe({ accent, glancePanel, jessPanel }) {
  const [idx, setIdx] = useState(0);
  const ref = useRef(null);
  const onScroll = () => { const el = ref.current; if (!el) return; setIdx(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); };
  const go = (i) => { const el = ref.current; if (el) el.scrollTo({ left: i * el.clientWidth, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  return (
    <div>
      <div ref={ref} onScroll={onScroll} className="fw-v2-swipe" style={{ display: "flex", alignItems: "stretch", overflowX: "auto", scrollSnapType: "x mandatory", gap: 12, WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain" }}>
        <style>{`.fw-v2-swipe{scrollbar-width:none}.fw-v2-swipe::-webkit-scrollbar{display:none}`}</style>
        <div style={{ flex: "0 0 100%", scrollSnapAlign: "center", minWidth: 0 }}>{glancePanel}</div>
        <div style={{ flex: "0 0 100%", scrollSnapAlign: "center", minWidth: 0 }}>{jessPanel}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8 }}>
        {[0, 1].map((i) => <button key={i} onClick={() => go(i)} aria-label={i === 0 ? "Today at a glance" : "Jess's read"} style={{ width: idx === i ? 16 : 6, height: 6, borderRadius: 999, background: idx === i ? accent : T.paperDeep, border: "none", cursor: "pointer", transition: "width .2s" }} />)}
        <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: T.muted, marginLeft: 4 }}>{idx === 0 ? "swipe for Jess's read →" : "← today's glance"}</span>
      </div>
    </div>
  );
}

// ── V2 · below-main = a horizontal row of COMPACT one-line cards. Every one is a real
// jump/action. Now the shared brand QuickRow (was an identical local copy — see brand/QuickRow). ──
const V2QuickRow = QuickRow;

// A lost response can outlive a route change. Keep only the active owner's
// current day in memory and never put meal names or health data in storage.
let pendingKitchen;
function kitchenAttempts(owner, day) {
  if (pendingKitchen?.owner !== owner || pendingKitchen.day !== day) {
    pendingKitchen = { owner, day, meals: new Map(), water: new Map() };
  }
  return pendingKitchen;
}

// ════════════════════════════════════════════════════════════════════════════
export default function NutritionV2Shell({ tab, navigationKey, onClosePlanLink }) {
  const { user, isAuthenticated } = useAuth();
  useEffect(() => {
    if (!isAuthenticated || pendingKitchen?.owner !== user?.id) pendingKitchen = undefined;
  }, [isAuthenticated, user?.id]);
  if (!isAuthenticated || !user?.id) return <p role="status">Sign in to open your kitchen.</p>;
  return <NutritionKitchen key={user.id} owner={user.id} tab={tab} navigationKey={navigationKey}
    onClosePlanLink={onClosePlanLink} />;
}

function NutritionKitchen({ owner, tab, navigationKey, onClosePlanLink }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [nutritionProfile, setNutritionProfile] = useState(null);
  const [bodyMetrics, setBodyMetrics] = useState(null);
  const [loading, setLoading] = useState(true);

  // today's plate (real)
  const [summary, setSummary] = useState({ kcal: 0, meals: 0, hydrationMl: 0 });
  const [dayMeals, setDayMeals] = useState([]);          // {id, slot, title, kcal}
  const [dayMealRows, setDayMealRows] = useState([]);    // raw rows (ai_analysis) for the spine
  const [recents, setRecents] = useState([]);            // {id, name}
  // kitchen (real)
  const [mealPlan, setMealPlan] = useState(null);
  const [shopItems, setShopItems] = useState([]);
  const [savedRecipes, setSavedRecipes] = useState([]);
  const [pantry, setPantry] = useState([]);              // PantryItem rows (powers "cook what's in")
  const [weekKcal, setWeekKcal] = useState([]);          // 7-day energy sparkbars
  const [insightText, setInsightText] = useState(null);  // WeeklyInsights/NutritionInsight body

  // recipes lens local state
  const [recipeFilter, setRecipeFilter] = useState("all"); // All · Quick · Iron · Protein · Veg · Vegan · Comfort
  const [cookInOnly, setCookInOnly] = useState(false);     // "Cook what's in" toggle
  const [genRecipe, setGenRecipe] = useState(null);        // last "Generate"-d recipe (pinned to front)
  const [genSeed, setGenSeed] = useState(0);
  const [pantryInput, setPantryInput] = useState("");
  const [busy, setBusy] = useState(false);
  const actions = useRef(new Set());
  const pendingShopping = useRef(null);
  const pendingWeek = useRef(null);

  // overlays
  const [loggerOpen, setLoggerOpen] = useState(false);
  const [loggerView, setLoggerView] = useState(null);
  const openLogger = (view) => { setLoggerView(view || null); setLoggerOpen(true); };
  const [calOpen, setCalOpen] = useState(false);
  const calendarTrigger = useRef(null);
  const plannerTrigger = useRef(null);
  const calendarHandoff = useRef(false);
  const [plannerOpen, setPlannerOpen] = useState(false); // full-screen meal-generator overlay
  const openPlanner = event => {
    calendarHandoff.current = false;
    plannerTrigger.current = event?.currentTarget || document.activeElement;
    setPlannerOpen(true);
  };
  // V2 · seed + Jess-sheet open-state are backed by module vars so they survive the route's periodic re-mounts
  const [loadSeed] = useState(v2Seed);
  const [jessSheetOpen, setJessSheetOpen] = useState(() => lastKitchen?.owner === owner && lastKitchen.sheet);
  const [heroCard, setHeroCard] = useState(() => lastKitchen?.owner === owner ? lastKitchen.card : 1);
  useEffect(() => {
    lastKitchen = { owner, card: heroCard, sheet: jessSheetOpen };
  }, [owner, heroCard, jessSheetOpen]);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const sliderRef = useRef(null);
  const planButton = useRef(null);
  const mealButton = useRef(null);
  const waterButton = useRef(null);
  const linkedPlan = useRef(false);
  useEffect(() => {
    if (loading || !user) return;
    if (linkedPlan.current) setPlannerOpen(false);
    linkedPlan.current = tab === "plan";
    if (linkedPlan.current) {
      calendarHandoff.current = false;
      setHeroCard(0);
      plannerTrigger.current = planButton.current;
      planButton.current?.focus({ preventScroll: true });
      setPlannerOpen(true);
      return;
    }
    const target = tab === "today" ? mealButton.current : tab === "hydration" ? waterButton.current : null;
    if (!target) return;
    // A link brings the action into view. Logging still takes an explicit tap.
    target.closest(".fw-v2-swipe").scrollLeft = 0;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "center", inline: "nearest" });
  }, [loading, user, tab, navigationKey]);

  function closePlanner() {
    setPlannerOpen(false);
    if (linkedPlan.current) onClosePlanLink?.();
    linkedPlan.current = false;
  }

  const [numbersOff, setNumbersOff] = useState(false);
  const [condition, setCondition] = useState("pcos");
  const [glp1, setGlp1] = useState(false);
  const [fullness, setFullness] = useState("");
  const [sharedCount, setSharedCount] = useState(0);
  const [planGoal, setPlanGoal] = useState("");
  const [planCuisine, setPlanCuisine] = useState("Any");
  const [planDietary, setPlanDietary] = useState([]);
  const [planAllergens, setPlanAllergens] = useState([]);
  const [localError, setLocalError] = useState(false);
  const [profileError, setProfileError] = useState(false);
  const prefQueue = useRef(Promise.resolve());
  const profileRef = useRef(null);
  const unsavedPrefs = useRef({});
  const createPending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function remember(setting, value) {
    if (!setPreference(owner, setting, value)) setLocalError(true);
  }
  const setNumbersOffP = value => { setNumbersOff(value); remember("numbers_off", value ? "1" : "0"); };
  const setConditionP = value => { setCondition(value); remember("condition", value); };
  const setGlp1P = value => { setGlp1(value); remember("glp1", value ? "1" : "0"); };
  const setFullnessP = value => {
    setFullness(value);
    remember(`fullness_${todayKey()}`, value);
    flash("Noticed — thank you for checking in");
  };

  const [planIngredients, setPlanIngredients] = useState([]); // picks + free-typed "cook from what I have"
  const [ingredientInput, setIngredientInput] = useState(""); // free-text ingredient the user types in
  const [allergyInput, setAllergyInput] = useState("");
  const [planResult, setPlanResult] = useState(null); // last generateMealPlan result (focus + tip)
  const [planHistory, setPlanHistory] = useState([]); // every saved MealPlans row (look-back history)
  // Empty lists and a cleared goal are deliberate choices. Only an absent key falls back to the profile.
  const hydratePreferences = useCallback(profile => {
    setNumbersOff(getPreference(owner, "numbers_off") === "1");
    const savedCondition = getPreference(owner, "condition");
    setCondition(CONDITIONS.some(item => item.id === savedCondition) ? savedCondition : "pcos");
    setGlp1(getPreference(owner, "glp1") === "1");
    const savedFullness = getPreference(owner, `fullness_${todayKey()}`);
    setFullness(FULLNESS.some(([id]) => id === savedFullness) ? savedFullness : "");
    const count = Number(getPreference(owner, "shared_count"));
    setSharedCount(Number.isSafeInteger(count) && count >= 0 ? count : 0);
    setPlanGoal(getPreference(owner, "goalmode") ?? profile?.goal_mode ?? "");
    setPlanCuisine(getPreference(owner, "cuisine") || "Any");
    setPlanDietary(getListPreference(owner, "dietary", profile?.diet_preferences));
    setPlanAllergens(getListPreference(owner, "allergens", profile?.allergens_avoid));
  }, [owner]);

  // Reconcile a lost receipt before retrying. Never create a second profile
  // when the previous request may already have reached the server.
  function saveNutPref(patch) {
    if (!user || failed.includes("preferences") || busy) return;
    prefQueue.current = prefQueue.current.then(async () => {
      const values = { ...unsavedPrefs.current, ...patch };
      unsavedPrefs.current = values;
      const entity = base44.entities.NutritionProfile;
      const rows = await readKitchenRows(entity, owner, {});
      if (!mounted.current) return;
      if (rows.length > 1) throw new Error("Ambiguous preferences");
      const current = rows[0];
      const same = row => Object.entries(values).every(([field, value]) => row[field] === value);
      const updated_at = nowISO();
      let saved = current;
      if (current && !same(current)) {
        saved = await changeKitchenRow(entity, owner, { id: current.id }, { ...values, updated_at },
          (row, written) => !written || same(row));
      } else if (!current) {
        if (createPending.current || profileRef.current) throw new Error("Previous profile unconfirmed");
        createPending.current = true;
        saved = await createKitchenRow(entity, owner, { ...values, created_at: updated_at, updated_at }, same);
      }
      if (!mounted.current) return;
      createPending.current = false;
      unsavedPrefs.current = {};
      setProfileError(false);
      profileRef.current = saved;
      setNutritionProfile(saved);
    }).catch(() => { if (mounted.current) setProfileError(true); });
  }
  function setPlanGoalP(value) {
    const next = value === planGoal ? "" : value;
    if (busy) return;
    setPlanGoal(next);
    remember("goalmode", next);
    saveNutPref({ goal_mode: next || null });
  }
  const setPlanCuisineP = value => { if (busy) return; setPlanCuisine(value); remember("cuisine", value); };
  function togglePlanDietary(value) {
    if (busy) return;
    const next = planDietary.includes(value) ? planDietary.filter(item => item !== value) : [...planDietary, value];
    setPlanDietary(next);
    remember("dietary", JSON.stringify(next));
    saveNutPref({ diet_preferences: next.join(", ") });
  }
  function changeAllergens(next) {
    if (busy) return;
    setPlanAllergens(next);
    remember("allergens", JSON.stringify(next));
    saveNutPref({ allergens_avoid: next.join(", ") });
  }
  function addAllergen(raw) {
    const next = [...planAllergens];
    for (const value of raw.split(",").map(item => item.trim()).filter(Boolean)) {
      if (!next.some(item => item.toLowerCase() === value.toLowerCase())) next.push(value);
    }
    if (next.length !== planAllergens.length) changeAllergens(next);
    setAllergyInput("");
  }
  const removeAllergen = value => changeAllergens(planAllergens.filter(item => item !== value));
  const togglePlanIngredient = (g) => setPlanIngredients((p) => p.includes(g) ? p.filter((x) => x !== g) : [...p, g]);
  // free-text ingredient add (type your own — not just the preset chips). Accepts comma-separated too.
  const addIngredient = (raw) => {
    const parts = String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    setPlanIngredients((p) => {
      const next = [...p];
      parts.forEach((a) => { if (!next.some((x) => x.toLowerCase() === a.toLowerCase())) next.push(a); });
      return next;
    });
    setIngredientInput("");
  };
  const removeIngredient = (g) => setPlanIngredients((p) => p.filter((x) => x !== g));

  const toastTimer = useRef(null);
  const flash = useCallback(message => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4400);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // ── cycle phase + derived targets ──────────────────────────────────────────
  const phaseKey = useMemo(() => getCurrentCyclePhase(profile), [profile]);
  const ph = phaseKey ? phaseMeta(phaseKey) : { ...phaseMeta("follicular"), note: "Add cycle dates to see your phase here." };
  const cycleDay = useMemo(() => {
    if (!profile?.last_period_start_date) return null;
    const len = profile.cycle_avg_length || 28;
    const diff = Math.floor((Date.now() - new Date(profile.last_period_start_date).getTime()) / 86400000);
    if (!Number.isFinite(diff) || diff < 0) return null;
    return (diff % len) + 1;
  }, [profile]);

  const targets = useMemo(() => deriveTargets({ profile, nutritionProfile, bodyMetrics }), [profile, nutritionProfile, bodyMetrics]);
  const calorieTarget = targets.energy_kcal;
  const proteinTarget = targets.protein_g;
  const fibreTarget = targets.fibre_g;
  const ironTarget = Math.round(targets.iron_mg);
  const carbsTarget = carbsFromEnergy(calorieTarget);
  const fatTarget = fatFromEnergy(calorieTarget);
  const hydrationTarget = nutritionProfile?.hydration_target_ml || 2000;
  const glassesTarget = hydrationTarget / WATER_GLASS_ML;
  const glasses = summary.hydrationMl / WATER_GLASS_ML;
  const kcalLeft = Math.max(0, calorieTarget - summary.kcal);

  const macroSums = useMemo(() => {
    const n = dayNutrition(dayMealRows, { floor: true });
    return { protein: Math.round(n.protein_g), fibre: Math.round(n.fiber_g), iron: Math.round(n.iron_mg) };
  }, [dayMealRows]);

  // ── loaders (real, guarded) ────────────────────────────────────────────────
  // Keep each source independent. A failed refresh retains its last confirmed
  // data, and an older response cannot replace a newer read.
  const requests = useRef({});
  const [failed, setFailed] = useState([]);
  const read = useCallback(async (name, query, apply) => {
    const request = Symbol(name);
    requests.current[name] = request;
    try {
      const rows = await withTimeout(query(() => requests.current[name] === request), 6500, name);
      if (!Array.isArray(rows) || !loggerReceipt(rows) || rows.some(row => !row?.id || !loggerReceipt(row)) ||
          new Set(rows.map(row => row.id)).size !== rows.length) {
        throw new Error("Couldn’t load " + name);
      }
      if (requests.current[name] !== request) return;
      apply(rows.filter(Boolean));
      setFailed(previous => previous.filter(key => key !== name));
      return rows;
    } catch {
      if (requests.current[name] === request) {
        setFailed(previous => previous.includes(name) ? previous : [...previous, name]);
      }
    }
  }, []);

  const loadMeals = useCallback(async u => {
    const end = todayKey();
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = new Date();
      day.setDate(day.getDate() - 6 + i);
      return format(day, "yyyy-MM-dd");
    });
    return read("meals", async current => {
      const query = { user_id: u.id, day_key: { $gte: days[0], $lte: end } };
      const rows = [];
      const ids = new Set();
      // Page a busy week rather than presenting a partial prior day as complete.
      for (let page = 0; page < 8; page++) {
        const result = await base44.entities.MealLog.filter(query, "-logged_at", 250, rows.length);
        if (!current() || !Array.isArray(result) || result.length > 250 || !loggerReceipt(result)) {
          throw new Error("Incomplete week");
        }
        for (const row of result) {
          if (!row?.id || ids.has(row.id)) throw new Error("Incomplete week");
          ids.add(row.id);
          rows.push(row);
        }
        if (result.length < 250) {
          await verifyNutritionOwner(u.id);
          return rows;
        }
      }
      throw new Error("Incomplete week");
    }, rows => {
      const owned = rows.filter(row => row.user_id === u.id && days.includes(row.day_key));
      const ordered = owned.filter(row => row.day_key === end)
        .sort((a, b) => (a.logged_at || "").localeCompare(b.logged_at || ""));
      const kcal = Math.round(dayNutrition(ordered, { floor: true }).kcal);
      setSummary(s => ({ ...s, kcal, meals: ordered.length }));
      setDayMealRows(ordered);
      setDayMeals(ordered.filter(m => m.raw_text).map(m => ({
        id: m.id, slot: m.meal_type || "meal", title: m.raw_text,
        kcal: Math.round(dayNutrition([m], { floor: true }).kcal),
      })));
      setWeekKcal(days.map(key => {
        const meals = owned.filter(row => row.day_key === key);
        return { key, kcal: meals.length ? Math.round(dayNutrition(meals, { floor: true }).kcal) : 0, days: meals.length > 0 };
      }));
    });
  }, [read]);

  const loadWater = useCallback(u => {
    const key = todayKey();
    let hydrationMl;
    return read("water", async () => {
      const { water, total } = await readWater(u.id, key);
      hydrationMl = total;
      return water;
    }, () => {
      setSummary(s => ({ ...s, hydrationMl }));
    });
  }, [read]);

  const loadRecents = useCallback(u =>
    read("recents", () => base44.entities.MealLog.filter({ user_id: u.id }, "-created_date", 12), rows => {
      const seen = new Set();
      const out = [];
      for (const m of rows) {
        if (m.user_id !== u.id) continue;
        const text = (m.raw_text || "").trim();
        const key = text.toLowerCase();
        if (!text || seen.has(key)) continue;
        seen.add(key);
        out.push({ id: m.id, name: text, kcal: getMealSummary(m).summary?.calories || 0 });
        if (out.length >= 6) break;
      }
      setRecents(out);
    }), [read]);

  const loadKitchen = useCallback((u, only) => {
    const weekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
    const tasks = [];
    if (!only || only.includes("saved weeks")) tasks.push(read("saved weeks",
      () => base44.entities.MealPlans.filter({ user_id: u.id }, "-created_date", 24), rows => {
        const plans = rows.filter(p => p.user_id === u.id);
        setPlanHistory(plans);
        setMealPlan(plans.find(p => p.week_start === weekStart) || plans[0] || null);
      }));
    if (!only || only.includes("shopping")) tasks.push(read("shopping",
      () => base44.entities.ShoppingList.filter({ user_id: u.id, week_start: weekStart }),
      rows => setShopItems(rows.filter(row => row.user_id === u.id && row.week_start === weekStart))));
    if (!only || only.includes("recipes")) tasks.push(read("recipes",
      () => base44.entities.MealTemplates.filter({ user_id: u.id }, "-created_date", 50),
      rows => setSavedRecipes(rows.filter(r => r.user_id === u.id && r.title).map(r => ({
        id: r.id, title: r.title, items: Array.isArray(r.items) ? r.items : [],
      })))));
    return Promise.all(tasks);
  }, [read]);

  const loadPantry = useCallback(u => read("pantry",
    () => base44.entities.PantryItem.filter({ user_id: u.id }, "-created_date", 60),
    rows => setPantry(rows.filter(row => row.user_id === u.id))), [read]);

  const loadInsights = useCallback(u => read("insights", async () => {
    const weekly = await base44.entities.WeeklyInsights.filter({ user_id: u.id }, "-created_date", 1);
    const row = weekly.find(r => r?.user_id === u.id);
    if (row?.summary || row?.body || row?.text || row?.nutrition_summary) return [row];
    return base44.entities.NutritionInsight.filter({ user_id: u.id }, "-created_date", 1);
  }, rows => {
    const row = rows.find(r => r.user_id === u.id);
    setInsightText(row?.summary || row?.body || row?.text || row?.nutrition_summary || null);
  }), [read]);

  const loadData = useCallback((u, only) => {
    const tasks = [loadKitchen(u, only)];
    const add = (name, action) => {
      if (!only || only.includes(name)) tasks.push(action());
    };
    add("profile", () => read("profile", () => readProfileRows(u.id),
      rows => setProfile(pickProfile(rows.filter(row => row.user_id === u.id)))));
    add("preferences", () => read("preferences", async () => {
      const rows = await base44.entities.NutritionProfile.filter({ user_id: u.id });
      await verifyNutritionOwner(u.id);
      return rows;
    }, rows => {
      if (rows.some(row => !row.id || row.user_id !== u.id)) throw new Error("Preferences unavailable");
      profileRef.current = rows[0] || null;
      setNutritionProfile(profileRef.current);
    }));
    add("measurements", () => read("measurements", () => base44.entities.BodyMetrics.filter({ user_id: u.id }, "-day_key", 1),
      rows => setBodyMetrics(rows.find(row => row.user_id === u.id) || null)));
    add("meals", () => loadMeals(u));
    add("water", () => loadWater(u));
    add("recents", () => loadRecents(u));
    add("insights", () => loadInsights(u));
    add("pantry", () => loadPantry(u));
    return Promise.all(tasks);
  }, [read, loadMeals, loadWater, loadRecents, loadKitchen, loadInsights, loadPantry]);

  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    if (!user) {
      setLoading(true);
      setAttempt(value => value + 1);
      return;
    }
    setRetrying(true);
    try {
      await loadData(user, failed);
      await verifyNutritionOwner(owner);
      if (mounted.current && failed.includes("preferences")) hydratePreferences(profileRef.current);
    } catch {
      setUser(null);
    } finally {
      setRetrying(false);
    }
  };

  useEffect(() => {
    let alive = true;
    let unsubHydration;
    let unsubDrinks;
    let unsubMeals;
    (async () => {
      try {
        const u = await verifyNutritionOwner(owner);
        if (!alive) return;
        // The first screen needs owned preferences, totals and the active plan.
        // A slow insight or pantry request must not hold those controls back.
        await loadData(u, ["profile", "preferences", "measurements", "meals", "water", "saved weeks", "recents"]);
        await verifyNutritionOwner(owner);
        if (!alive) return;
        hydratePreferences(profileRef.current);
        setUser(u);
        loadData(u, ["shopping", "recipes", "insights", "pantry"]);
        const refresh = new Set();
        const queueRefresh = name => {
          if (!alive || refresh.has(name) || actions.current.has(name)) return;
          refresh.add(name);
          queueMicrotask(() => {
            refresh.delete(name);
            if (!alive) return;
            if (name === "water") loadWater(u);
            else { loadMeals(u); loadRecents(u); }
          });
        };
        try { unsubHydration = base44.entities.HydrationLog.subscribe(() => queueRefresh("water")); } catch { /* manual refresh available */ }
        try { unsubDrinks = base44.entities.DrinkLog.subscribe(() => queueRefresh("water")); } catch { /* manual refresh available */ }
        try { unsubMeals = base44.entities.MealLog.subscribe(() => queueRefresh("meals")); } catch { /* manual refresh available */ }
      } catch {
        if (alive) setUser(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      requests.current = {};
      unsubHydration?.();
      unsubDrinks?.();
      unsubMeals?.();
    };
  }, [attempt, owner, hydratePreferences, loadData, loadMeals, loadRecents, loadWater]);

  // Single-flight by action. An uncertain result never triggers a second write.
  async function runWrite(kind, work, errorMessage) {
    if (!user || actions.current.has(kind)) return false;
    actions.current.add(kind);
    try {
      await verifyNutritionOwner(owner);
      if (!mounted.current) return false;
      const message = await work();
      await verifyNutritionOwner(owner);
      if (mounted.current && message) flash(message);
      return true;
    } catch {
      if (mounted.current) {
        try {
          await verifyNutritionOwner(owner);
          flash(errorMessage);
        } catch {
          setUser(null);
        }
      }
      return false;
    } finally {
      actions.current.delete(kind);
    }
  }

  async function logMeals(meals, message, source) {
    const day_key = todayKey();
    const pending = kitchenAttempts(owner, day_key).meals;
    const key = JSON.stringify([day_key, source || meals]);
    let batch = pending.get(key);
    if (!batch) {
      const start = Date.now();
      batch = meals.map((meal, index) => {
        const stamp = new Date(start + index).toISOString();
        return { values: { ...meal, day_key, logged_at: stamp, created_at: stamp }, attempt: {} };
      });
      pending.set(key, batch);
    }
    const active = () => mounted.current && todayKey() === day_key;
    try {
      for (const entry of batch) {
        if (!active()) throw new Error("Day changed");
        if (entry.saved) continue;
        const { values } = entry;
        entry.saved = await createKitchenRow(base44.entities.MealLog, owner, values,
          row => row.day_key === day_key && row.raw_text === values.raw_text &&
            row.meal_type === values.meal_type && row.method === values.method &&
            row.created_at === values.created_at, entry.attempt, active);
      }
    } finally {
      if (active()) {
        const rows = await loadMeals(user);
        loadRecents(user);
        if (!rows || !batch.every(entry => entry.saved && rows.some(row =>
          row.id === entry.saved.id && row.user_id === owner && row.day_key === day_key &&
          row.raw_text === entry.values.raw_text && row.meal_type === entry.values.meal_type))) {
          throw new Error("Couldn’t refresh meals");
        }
      }
    }
    if (!active()) throw new Error("Day changed");
    pending.delete(key);
    return message;
  }

  function reLog(name, mealType) {
    const text = (name || "").trim();
    if (!text) return;
    const slot = mealType || inferMealTypeFromTime();
    const est = mealEstimate(text, slot);
    const ai_analysis = est ? { summary: {
      calories: est.kcal, protein_g: est.protein_g, carbs_g: est.carbs_g, fat_g: est.fat_g,
      fiber_g: est.fiber_g, iron_mg: est.iron_mg, folate_ug: est.folate_ug, calcium_mg: est.calcium_mg,
    }, estimated: true } : undefined;
    return runWrite("meals", () => logMeals(
      [{ meal_type: slot, method: "text", raw_text: text, ai_analysis }],
      est && !numbersOff ? `Added — about ${est.kcal} kcal` : "Added to today",
    ), "Couldn’t confirm the meal. Check your log before trying again.");
  }

  function removeMeal(meal) {
    if (!meal?.id) return;
    return runWrite("meals", async () => {
      await removeKitchenRow(base44.entities.MealLog, owner, { id: meal.id, day_key: todayKey() });
      const rows = await loadMeals(user);
      loadRecents(user);
      if (!rows || rows.some(row => row.id === meal.id)) throw new Error("Meal still present");
      return "Removed from today";
    }, "Couldn’t confirm removal. Check your log.");
  }

  function addWater(ml) {
    if (!Number.isFinite(ml) || ml <= 0) return;
    return runWrite("water", async () => {
      const day_key = todayKey();
      const pending = kitchenAttempts(owner, day_key).water;
      const key = JSON.stringify([day_key, ml]);
      const attempt = pending.get(key) || {};
      pending.set(key, attempt);
      const stamp = nowISO();
      const saved = await createKitchenRow(base44.entities.HydrationLog, owner,
        { day_key, amount_ml: ml, logged_at: stamp, created_at: stamp, source: "manual" },
        row => row.day_key === day_key && row.amount_ml === ml, attempt,
        () => mounted.current && todayKey() === day_key);
      const rows = await loadWater(user);
      if (!rows?.some(row => row.id === saved.id && row.user_id === owner && row.amount_ml === ml)) {
        throw new Error("Water not confirmed");
      }
      pending.delete(key);
      syncWater(owner, day_key, saved);
      return `+${ml} ml water`;
    }, "Couldn’t confirm the water. Check your log before trying again.");
  }

  const thisMonday = () => format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");

  function toggleShop(item) {
    if (!item?.id || item.user_id !== owner || item.week_start !== thisMonday()) return;
    return runWrite("shopping", async () => {
      const next = !item.is_checked;
      const row = await changeKitchenRow(base44.entities.ShoppingList, owner,
        { id: item.id, week_start: item.week_start, ingredient_name: item.ingredient_name },
        { is_checked: next }, (record, changed) => Boolean(record.is_checked) === (changed ? next : !next));
      setShopItems(list => list.map(entry => entry.id === item.id ? row : entry));
    }, "Couldn’t confirm the change. Check your shopping list.");
  }

  function addPantry(rawName) {
    const name = (rawName || "").trim();
    if (!name) return;
    return runWrite("pantry", async () => {
      const saved = await createKitchenRow(base44.entities.PantryItem, owner,
        { name, category: pantryCategoryFor(name) }, row => row.name === name);
      setPantry(list => [saved, ...list.filter(item => item.id !== saved.id)]);
      setPantryInput(value => value.trim() === name ? "" : value);
      return `Added ${name} to your pantry`;
    }, "Couldn’t confirm the pantry item. Check your list.");
  }

  function removePantry(item) {
    if (!item?.id || item.user_id !== owner) return;
    return runWrite("pantry", async () => {
      await removeKitchenRow(base44.entities.PantryItem, owner, { id: item.id, name: item.name });
      setPantry(list => list.filter(entry => entry.id !== item.id));
    }, "Couldn’t confirm removal. Check your pantry.");
  }

  function addShopItem(rawName) {
    const name = (rawName || "").trim();
    if (!name) return;
    return runWrite("shopping", async () => {
      const rows = await saveShopping(owner, thisMonday(), [{ name }]);
      setShopItems(rows);
      return `On your list · ${name}`;
    }, "Couldn’t confirm the item. Check your list.");
  }

  function removeShop(item) {
    if (!item?.id || item.user_id !== owner || item.week_start !== thisMonday()) return;
    return runWrite("shopping", async () => {
      await removeKitchenRow(base44.entities.ShoppingList, owner,
        { id: item.id, week_start: item.week_start, ingredient_name: item.ingredient_name });
      setShopItems(list => list.filter(entry => entry.id !== item.id));
    }, "Couldn’t confirm removal. Check your shopping list.");
  }

  function addRecipeToShopping(recipe) {
    return runWrite("shopping", async () => {
      const rows = await saveShopping(owner, thisMonday(), recipe.ingredients || []);
      setShopItems(rows);
      return "Ingredients on your shopping list";
    }, "Some items may be missing. Check your shopping list and retry.");
  }

  function logRecipe(recipe) {
    if (!recipe) return;
    return runWrite("meals", () => logMeals([{
      meal_type: "dinner", method: "template", raw_text: recipe.title,
      ai_analysis: { summary: { calories: recipe.rough_kcal, protein_g: recipe.rough_protein_g }, estimated: true },
    }], `Logged ${recipe.title} for dinner`), "Couldn’t confirm the recipe. Check your log.");
  }

  function saveRecipe(recipe) {
    if (!recipe) return;
    if (savedRecipes.some(item => item.title === recipe.title)) {
      flash("Already in your saved recipes");
      return;
    }
    return runWrite("recipes", async () => {
      const values = {
        title: recipe.title, default_meal_type: "dinner",
        items: (recipe.ingredients || []).map(ing => ({ name: ing.name, quantity_text: ing.quantity_text || "" })),
      };
      const row = await createKitchenRow(base44.entities.MealTemplates, owner, values,
        saved => saved.title === values.title && saved.items?.length === values.items.length &&
          values.items.every((item, index) => item.name === saved.items[index]?.name));
      setSavedRecipes(list => [row, ...list.filter(entry => entry.id !== row.id)]);
      return `Saved ${recipe.title}`;
    }, "Couldn’t confirm the recipe. Check your saved recipes.");
  }
  const isAllowed = useCallback((name, recipe) =>
    !failed.includes("preferences") && !conflictsWithChoices(name, planDietary, planAllergens, recipe),
  [failed, planDietary, planAllergens]);

  function generateRecipeNow() {
    const stage = profile?.life_stage || profile?.stage;
    const diet = recipeFilter === "veg" || recipeFilter === "vegan" ? recipeFilter : "all";
    const candidate = generateRecipe({ stage, phaseKey, diet, seed: genSeed });
    const candidates = filterRecipes(RECIPE_LIBRARY, diet).filter(recipe => isAllowed(recipe.title, recipe));
    const recipe = candidates.includes(candidate) ? candidate : candidates[genSeed % candidates.length];
    if (!recipe) return flash("No recipe matches these choices. Check your preferences.");
    setGenRecipe(recipe);
    setGenSeed(seed => seed + 1);
    setCookInOnly(false);
    flash(`Here’s an idea · ${recipe.title}`);
  }

  const mealRequest = {
    mode: "meal_plan",
    wellness_goal: GOAL_TO_WELLNESS[planGoal] || "a gentle, varied week",
    ingredients: [...new Set([...planIngredients, ...pantry.map(item => item.name)])]
      .filter(name => name && isAllowed(name)).slice(0, 16),
    duration_days: 7,
    dietary_preferences: [...planDietary, ...planAllergens.map(name => /(-|\s)free$/i.test(name) ? name : `No ${name}`)],
    included_meal_types: mealSlots,
    cuisine_preference: planCuisine !== "Any" ? planCuisine : undefined,
    calorie_target: numbersOff ? undefined : nutritionProfile?.calories_target || calorieTarget,
    protein_target: numbersOff ? undefined : nutritionProfile?.protein_target_g || proteinTarget,
  };
  const canUseLibrary = !mealRequest.dietary_preferences.length && planCuisine === "Any" &&
    !planIngredients.length && !planGoal && !allergyInput.trim();

  async function buildMenu(week_start, library) {
    const { dietary_preferences: dietary, wellness_goal: wellness } = mealRequest;
    let data;
    let plan_days;
    if (!library) {
      const receipt = await generateMeal(owner, mealRequest, () => mounted.current);
      data = receipt.data;
      plan_days = validateMenu(data, planDietary, planAllergens);
    } else {
      if (!canUseLibrary) throw new Error("Menu unavailable");
      const base = generatePlanDays({ stage: profile?.life_stage || profile?.stage, phaseKey, diet: "all" });
      const seed = Math.floor(Date.now() / 86400000);
      plan_days = base.map((day, i) => ({
        ...day,
        lunch: day.lunch.length ? day.lunch : base[(i + 3) % base.length].dinner,
        breakfast: [FALLBACK_BREAKFASTS[(i + seed) % FALLBACK_BREAKFASTS.length]],
        snack: [FALLBACK_SNACKS[(i + seed + 2) % FALLBACK_SNACKS.length]],
      }));
    }
    return {
      data,
      values: { week_start, plan_days, wellness_goal: wellness, dietary_preferences: dietary, is_active: true, created_at: nowISO() },
    };
  }

  function sameDays(stored, expected) {
    return Array.isArray(stored) && stored.length === expected.length && expected.every(day => {
      const match = stored.find(item => item?.day === day.day);
      return match && SLOT_META.every(([slot]) => JSON.stringify(day[slot]) === JSON.stringify(match[slot]));
    });
  }

  async function generatePlan(library = false) {
    if (!user || busy || actions.current.has("shopping")) return;
    if (failed.includes("preferences") || failed.includes("saved weeks") || profileError || allergyInput.trim()) {
      flash("Check your preferences and saved weeks before building a week.");
      return;
    }
    const week_start = thisMonday();
    const signature = JSON.stringify([week_start, library, mealRequest]);
    setBusy(true);
    flash("Building your varied week…");
    try {
      await runWrite("shopping", async () => {
        await prefQueue.current;
        if (!mounted.current) return;
        if (Object.keys(unsavedPrefs.current).length) throw new Error("Preferences unconfirmed");
        await verifyNutritionOwner(owner);
        const pending = pendingWeek.current;
        let menu;
        let saved;
        if (pending) {
          if (!library) await requireAiConsent(owner, () => mounted.current);
          // A lost acknowledgement is ambiguous. Read back this exact attempt
          // before considering another creation or another generation.
          if (pending.signature !== signature) throw new Error("Confirm the earlier week first");
          menu = pending.menu;
          const rows = await readKitchenRows(base44.entities.MealPlans, owner,
            { week_start, created_at: menu.values.created_at });
          if (rows.length > 1) throw new Error("Multiple weeks found");
          saved = rows[0];
        } else {
          try {
            menu = await buildMenu(week_start, library);
          } catch (error) {
            return generationError(error);
          }
        }
        if (!mounted.current) return;
        const matches = row => row.week_start === week_start && sameDays(row.plan_days, menu.values.plan_days);
        if (!saved) {
          pendingWeek.current = { signature, menu };
          saved = await createKitchenRow(base44.entities.MealPlans, owner, menu.values, matches);
        } else if (!matches(saved)) {
          throw new Error("Week does not match");
        }
        if (!mounted.current) return;
        pendingWeek.current = null;
        setMealPlan(saved);
        setPlanHistory(list => [saved, ...list.filter(entry => entry.id !== saved.id)]);
        setPlanResult(menu.data || null);
        pendingShopping.current = null;
        const entries = menu.data?.shopping_list?.map(name => ({ name })) || [];
        if (entries.length) {
          pendingShopping.current = { id: saved.id, week: week_start, entries };
          try {
            const rows = await saveShopping(owner, week_start, entries, saved.id, true);
            pendingShopping.current = null;
            setShopItems(rows);
          } catch {
            await loadKitchen(user, ["shopping"]);
            return "Week saved. Some shopping items need another try.";
          }
        }
        return menu.data ? "Your week is saved." : "Your week is saved using the recipe library.";
      }, "Couldn’t confirm your week. Check your choices and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function buildShoppingFromPlan() {
    if (!user || busy || !mealPlan?.id || mealPlan.user_id !== owner) return;
    if (failed.includes("preferences")) return flash("Check your preferences before building a list.");
    const week = thisMonday();
    const pending = pendingShopping.current;
    const retry = pending?.id === mealPlan.id && pending.week === week;
    const entries = retry ? pending.entries : [];
    if (!retry) {
      for (const day of mealPlan.plan_days || []) {
        for (const [slot] of SLOT_META) {
          const title = cellName(day[slot]);
          if (!title) continue;
          const recipe = recipeByTitle(title);
          if (!isAllowed(title, recipe)) return flash("Check this week against your current choices first.");
          if (recipe) entries.push(...recipe.ingredients);
          else entries.push({ name: title });
        }
      }
    }
    if (!entries.length) return flash("Nothing to add from this plan.");
    setBusy(true);
    try {
      await runWrite("shopping", async () => {
        const [current] = await readKitchenRows(base44.entities.MealPlans, owner, { id: mealPlan.id });
        if (!current || !sameDays(current.plan_days, mealPlan.plan_days)) throw new Error("Plan changed");
        if (!mounted.current) return;
        try {
          const rows = await saveShopping(owner, week, entries, mealPlan.id, retry);
          setShopItems(rows);
          if (retry) pendingShopping.current = null;
          return "Shopping list built from your plan";
        } catch (error) {
          await loadKitchen(user, ["shopping"]);
          throw error;
        }
      }, "Some items may be missing. Check your list and try again.");
    } finally {
      setBusy(false);
    }
  }

  function usePlan(plan) {
    if (!plan || plan.user_id !== owner || busy) return;
    setMealPlan(plan);
    setPlanResult(null);
    flash("Brought that week back");
  }

  async function swapMeal(dayIdx, slot) {
    if (!user || !mealPlan?.id || busy || mealPlan.user_id !== owner || failed.includes("preferences")) return;
    const days = (mealPlan.plan_days || []).filter(Boolean);
    const day = days.find(item => item.day === dayIdx);
    if (!day) return;
    const current = cellName(day[slot]);
    const pool = slot === "breakfast" ? FALLBACK_BREAKFASTS : slot === "snack" ? FALLBACK_SNACKS
      : RECIPE_LIBRARY.map(recipe => recipe.title);
    const choices = pool.filter(name => name !== current && isAllowed(name));
    if (!choices.length) {
      flash("No other idea matches these choices.");
      return;
    }
    const next = choices[Math.floor(Math.random() * choices.length)];
    const changed = days.map(item => item.day === dayIdx ? { ...item, [slot]: [next] } : item);
    setBusy(true);
    try {
      const confirmed = await runWrite("plan", async () => {
        const saved = await changeKitchenRow(base44.entities.MealPlans, owner,
          { id: mealPlan.id, week_start: mealPlan.week_start },
          { plan_days: changed, updated_at: nowISO() },
          (row, written) => sameDays(row.plan_days, written ? changed : days));
        setMealPlan(saved);
        setPlanHistory(list => list.map(item => item.id === saved.id ? saved : item));
        pendingShopping.current = null;
        return "Meal swap saved";
      }, "Couldn’t confirm this swap. Check your saved week.");
      if (confirmed) return next;
    } finally {
      setBusy(false);
    }
  }

  function shopMeal(name) {
    if (!name) return;
    const recipe = recipeByTitle(name);
    if (!isAllowed(name, recipe)) return flash("Check your current choices before adding this meal.");
    if (recipe?.ingredients?.length) return addRecipeToShopping(recipe);
    return addShopItem(name);
  }
  function logPlanDay(dayIdx) {
    if (!user || !mealPlan || busy) return;
    const day = mealPlan.plan_days?.find(item => item?.day === dayIdx);
    if (!day) return;
    const meals = SLOT_META.map(([slot]) => ({ slot, name: cellName(day[slot]) })).filter(meal => meal.name);
    if (!meals.length) return flash("Nothing to log for this day");
    return runWrite("meals", async () => {
      const records = meals.map(({ slot, name }) => {
        const est = mealEstimate(name, slot);
        return {
          meal_type: slot, method: "template", raw_text: name,
          ai_analysis: est ? { summary: {
            calories: est.kcal, protein_g: est.protein_g, carbs_g: est.carbs_g, fat_g: est.fat_g,
            fiber_g: est.fiber_g, iron_mg: est.iron_mg, folate_ug: est.folate_ug, calcium_mg: est.calcium_mg,
          }, estimated: true } : undefined,
        };
      });
      return logMeals(records, "Today’s plan logged");
    }, "Some meals may be missing. Check your log before trying again.");
  }

  function logYesterday() {
    return runWrite("meals", async () => {
      const day = todayKey();
      const key = JSON.stringify([day, "yesterday"]);
      let meals = [];
      if (!kitchenAttempts(owner, day).meals.has(key)) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        const rows = await readManualDay(owner, format(yesterday, "yyyy-MM-dd"), "MealLog");
        await verifyNutritionOwner(owner);
        if (!mounted.current || todayKey() !== day) throw new Error("Day changed");
        meals = rows.filter(row => row.raw_text).map(row => ({
          meal_type: row.meal_type || "lunch", method: "text", raw_text: row.raw_text, ai_analysis: row.ai_analysis,
        }));
        if (!meals.length) return "Nothing logged yesterday to copy";
      }
      return logMeals(meals, "Yesterday’s meals copied", "yesterday");
    }, "Couldn’t confirm every meal. Check today’s log before trying again.");
  }

  function shareToTable(text) {
    const body = (text || dinner?.name || "Tonight’s plate").toString().slice(0, 280);
    return runWrite("share", async () => {
      const session_date = todayKey();
      await createKitchenRow(base44.entities.JournalEntries, owner, {
        session_date, text: body, tags: ["kitchen-table", "shared-plate"],
        prompt: "Shared to the kitchen table", card_type: "free", card_color: "cream",
      }, row => row.session_date === session_date && row.text === body && row.tags?.includes("shared-plate"));
      const count = Number(getPreference(owner, "shared_count")) || 0;
      remember("shared_count", String(count + 1));
      setSharedCount(count + 1);
      return "Shared to the table";
    }, "Couldn’t confirm your entry. Check your journal.");
  }
  // recipes for the lens: filter pills, then "cook what's in" (pantry overlap), then pin a generated one
  const pantryNames = useMemo(() => (pantry || []).map((p) => p?.name).filter(Boolean), [pantry]);
  const recipeList = useMemo(() => {
    let list = filterRecipes(RECIPE_LIBRARY, recipeFilter).filter(recipe => isAllowed(recipe.title, recipe));
    if (cookInOnly) list = list.filter((r) => recipeMatchesPantry(r, pantryNames));
    if (genRecipe && isAllowed(genRecipe.title, genRecipe)) list = [genRecipe, ...list.filter((r) => r.youtube_id !== genRecipe.youtube_id)];
    return list;
  }, [recipeFilter, cookInOnly, pantryNames, genRecipe, isAllowed]);

  // distinct plant foods logged today — for the "30 plants this week" gentle tally
  const plantsToday = useMemo(() => countPlants(dayMealRows), [dayMealRows]);

  const jumpTo = (idx) => {
    setJumpOpen(false);
    sliderRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
    const track = sliderRef.current?.querySelector(".fw-clipboard-track"); if (!track) return;
    const boards = [...track.children].filter((c) => c.offsetWidth > 40);
    const child = boards[idx]; if (child) track.scrollLeft = child.offsetLeft - track.offsetLeft;
  };

  const gold = cwOf("gold").petal, sage = cwOf("sage").petal, sky = cwOf("sky").petal;
  const suggested = suggestedDinner(mealPlan, savedRecipes, profile);
  const dinner = isAllowed(suggested.name) ? suggested : { name: "", why: "Check your preferences before choosing dinner." };
  const logDinner = () => dinner.name ? reLog(dinner.name, "dinner") : openLogger();
  const BOARDS = [
    { t: "Eat today", sub: "Plate · log · water · plan" },
    { t: "Cook tonight", sub: "Recipes · cook videos · pantry" },
    { t: "Plan & explore", sub: "Week · shop · progress · insights" },
    { t: "For your body", sub: "Watch-list · GLP-1 · feeding · intuitive" },
    { t: "The kitchen table", sub: "Dinner tonight · 30 plants · joy" },
  ];

  // First name for the hero — fall back to "Your plate" if it looks like a handle/username.
  const rawFirst = (user?.full_name || "").split(" ")[0] || "";
  const firstName = (/\d/.test(rawFirst) || rawFirst.length > 16) ? "" : (rawFirst ? rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1) : "");

  if (!loading && !user) {
    return <div className="fw-clean" style={{ ...CLEAN_BG, padding: 24 }}>
      <p role="alert">Your kitchen couldn’t open.</p>
      <button onClick={retry}>Try again</button>
    </div>;
  }

  if (loading) {
    return (
      <div style={{ ...CLEAN_BG, minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <div style={{ display: "grid", placeItems: "center", gap: 12, color: T.muted }}>
          <Loader size={26} color={cwOf("sage").petal} style={{ animation: "spin 1s linear infinite" }} />
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16 }}>Tending your day…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="fw-clean fw-nutrition" style={{ ...CLEAN_BG, minHeight: "100vh", overflowX: "clip", paddingBottom: "calc(96px + env(safe-area-inset-bottom))" }}>
      <style>{floraKeyframes}{ELITE_MOTION}{CLEAN_CSS}{NUTRITION_CSS}</style>
      <TopChrome onJump={() => setJumpOpen(true)} onCalendar={() => setCalOpen(true)} />

      <div style={{ maxWidth: 430, margin: "0 auto", padding: "54px 16px 0" }} className="fw-elite-in">
        {failed.length > 0 && <div role="alert" style={{ padding: 14, background: C.surface, borderRadius: 16, color: C.ink }}>
          <p>Couldn’t refresh your {failed.join(", ")}. Check your connection and try again.</p>
          <button disabled={retrying} onClick={retry}>{retrying ? "Checking…" : "Try again"}</button>
        </div>}
        {localError && <p role="status">This device couldn’t keep your choices for next time.</p>}
        <WaterNotice ownerId={owner} day={todayKey()} />
        {profileError && <div role="status">
          We couldn’t confirm the change to your nutrition profile.
          <button disabled={busy} onClick={() => saveNutPref({})}>Try saving preferences again</button>
        </div>}
        {/* FLORAL HERO with TAP-TO-BLOOM — the small cards below it ARE the controller (same flower, different bloom stage) */}
        {(() => {
          const HERO_CARDS = [
            { id: "plan", Icon: CalendarDays, label: "Plan", title: "Your week", line: "Set it once, and 6pm sorts itself.", openness: 0.5, cw: "sage", creature: "ladybird", action: { label: "Open the planner", on: openPlanner } },
            { id: "snap", Icon: Camera, label: "Snap", title: firstName ? `${firstName}'s plate` : "Your plate", line: "A photo now, and I'll do the maths — you just eat.", openness: 0.8, cw: "gold", creature: "bee", action: { label: "Snap a photo", on: () => openLogger("photo") } },
            { id: "tonight", Icon: ChefHat, label: "Tonight", title: "Tonight", line: dinner.why || "Something warm to come home to.", openness: 1, cw: "crimson", creature: "butterfly", action: { label: "Log tonight's dinner", on: logDinner } },
            { id: "cook", Icon: PlayCircle, label: "Cook", title: "In the kitchen", line: "Short clips you can actually cook from.", openness: 0.92, cw: "sage", creature: "dragonfly", action: { label: "Browse cook videos", on: () => jumpTo(1) } },
            { id: "body", Icon: HeartPulse, label: "Body", title: "For your body", line: "Gentle, sensible steers — never clinical.", openness: 0.66, cw: "plum", creature: "bee", action: { label: "Open for your body", on: () => jumpTo(3) } },
          ];
          const active = HERO_CARDS[heroCard] || HERO_CARDS[1];
          const aCol = cwOf(active.cw).petal;
          return (
            <>
              <FwFloraHero title={active.title} colorway={active.cw} bloom={ph.bloom} openness={active.openness} creature={active.creature} flankL="chamomile" flankR="sunflower" titleColor={OXBLOOD} line={active.line} />
              {/* controller cards — UNIFORM size — sit where the little bloom used to be; tap to re-bloom + re-title the hero */}
              <div className="fw-hero-ctl" style={{ display: "flex", gap: 8, overflowX: "auto", padding: "12px 2px 2px", justifyContent: "center" }}>
                <style>{`.fw-hero-ctl{scrollbar-width:none}.fw-hero-ctl::-webkit-scrollbar{display:none}`}</style>
                {HERO_CARDS.map((c, i) => { const on = i === heroCard; const col = cwOf(c.cw).petal; return (
                  <button key={c.id} ref={i === 0 ? planButton : null} onClick={() => setHeroCard(i)} aria-pressed={on} className="fw-elite-press" style={{ flex: "0 0 72px", height: 64, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 14, cursor: "pointer", background: on ? `linear-gradient(160deg, ${T.paperHi} 0%, ${col}20 100%)` : T.paperHi, border: `1px solid ${on ? col : T.paperDeep}`, boxShadow: on ? `0 0 0 1px ${col}, 0 2px 8px ${col}30` : "0 1px 3px rgba(58,44,26,0.08)", transform: on ? "translateY(-1px)" : "none", transition: "border-color .15s, box-shadow .15s, transform .15s" }}>
                    <span style={{ width: 27, height: 27, borderRadius: 8, background: `${col}1F`, display: "grid", placeItems: "center" }}><c.Icon size={15} color={col} /></span>
                    <span style={{ fontFamily: UI, fontSize: 10.5, fontWeight: 700, color: on ? col : T.muted }}>{c.label}</span>
                  </button>
                ); })}
              </div>
              {/* phase pill + the SELECTED card's primary action (log-tonight etc. stays reachable) */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "11px 0 10px" }}>
                <span style={{ width: 9, height: 9, borderRadius: 99, background: ph.hue }} />
                <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.inkSoft }}>{phaseKey ? `${phaseLabel(phaseKey)}${cycleDay ? ` · Day ${cycleDay}` : ""}` : stageLabel(profile)}</span>
              </div>
              <button onClick={active.action.on} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", boxSizing: "border-box", background: aCol, color: "#fff", border: "none", borderRadius: 14, padding: "13px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer", transition: "background .35s ease" }}>
                <active.Icon size={16} /> {active.action.label}
              </button>
            </>
          );
        })()}

        {/* 3 + 4 · TOP SLIDING ROW — uniform panels. Slide 1 = today-at-a-glance + add-to-today; Slide 2 = the detailed Jess card */}
        {(() => {
          const jess = nutritionJessSummary(loadSeed, { firstName, kcalLeft, glasses, glassesTarget, phaseKey, hasPlan: (mealPlan?.plan_days || []).filter(Boolean).length > 0, numbersOff, plants: plantsToday, loggedCount: dayMeals.length });
          const planDays = (mealPlan?.plan_days || []).filter(Boolean);
          const hasPlan = planDays.length > 0;
          const distinctDinners = new Set(planDays.map((d) => cellName(d?.dinner)).filter(Boolean)).size;
          const glanceRows = numbersOff ? [
            { Icon: Flame, cw: "gold", label: "Energy", text: "Nourished — numbers are off. You're doing lovely.", onClick: () => jumpTo(0) },
            { Icon: ListChecks, cw: "sage", label: "Balance", text: `Protein, fibre & iron tracked gently${macroSums.iron >= ironTarget ? " — iron's there" : " — a nudge for iron"}.`, onClick: () => jumpTo(0) },
            { Icon: Droplet, cw: "sky", label: "Water", text: glasses >= glassesTarget ? "Well watered today" : "A few more sips would be kind", onClick: () => jumpTo(0) },
          ] : [
            { Icon: Flame, cw: "gold", label: "Energy", text: `${summary.kcal} of ${calorieTarget} kcal · room for ${kcalLeft} more`, onClick: () => jumpTo(0) },
            { Icon: ListChecks, cw: "sage", label: "Macros", text: `Protein ${macroSums.protein}/${proteinTarget}g · fibre ${macroSums.fibre}/${fibreTarget}g · iron ${macroSums.iron}/${ironTarget}mg`, onClick: () => jumpTo(0) },
            { Icon: Droplet, cw: "sky", label: "Water", text: `${glasses} of ${glassesTarget} glasses today`, onClick: () => jumpTo(0) },
          ];
          const mealsUnavailable = failed.includes("meals");
          const waterUnavailable = failed.includes("water");
          if (mealsUnavailable) {
            glanceRows[0].text = "Meals unavailable";
            glanceRows[1].text = "Try again above";
          }
          if (waterUnavailable) glanceRows[2].text = "Water unavailable";
          const cravingLine = phaseKey === "menstrual" ? "Chocolate around your period is your body chasing magnesium — a couple of squares is a perfectly sensible answer." : "Sweet cravings are usually tiredness; fruit with yoghurt holds you longer than sweets alone.";
          return (
            <div style={{ marginTop: 18 }}>
              <JessGlanceSwipe accent={gold}
                glancePanel={
                  <FwCard snap={false} minHeight={SWIPE_H} accent={gold} Icon={Flame} eyebrow="Today, at a glance" flower="marigold" idx="v2-glance"
                    action={<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, width: "100%" }}>
                      <button onClick={() => openLogger("say")} className="fw-elite-press" style={focusPill(cwOf("plum").petal)}><Mic size={16} /> Say a meal</button>
                      <button ref={mealButton} onClick={() => openLogger()} className="fw-elite-press" style={focusPill(T.crimson)}><UtensilsCrossed size={16} /> Add a meal</button>
                      <button ref={waterButton} onClick={() => addWater(WATER_GLASS_ML)} className="fw-elite-press" style={focusPill(sky)}><Droplet size={16} /> Add water</button>
                      <button onClick={busy ? undefined : logYesterday} className="fw-elite-press" style={focusPill(sage)}><Repeat size={16} /> Same as yesterday</button>
                    </div>}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 2 }}>{glanceRows.map((r) => (
                      <button key={r.label} onClick={r.onClick} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 10, textAlign: "left", background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "9px 11px", cursor: "pointer" }}>
                        <span style={{ width: 28, height: 28, borderRadius: 8, background: `${cwOf(r.cw).petal}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><r.Icon size={14} color={cwOf(r.cw).petal} /></span>
                        <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontFamily: UI, fontSize: 11, fontWeight: 700, color: cwOf(r.cw).petal }}>{r.label}</span><span style={{ fontFamily: SERIF, fontSize: 14, color: T.ink, lineHeight: 1.3 }}>{r.text}</span></span>
                      </button>
                    ))}</div>
                  </FwCard>
                }
                jessPanel={
                  <JessCard accent={sage} eyebrow={jess.eyebrow} digest={mealsUnavailable || waterUnavailable ? "Let’s check your logs again before looking at today." : jess.body}
                    open={jessSheetOpen} onOpen={() => setJessSheetOpen(true)} onClose={() => setJessSheetOpen(false)}
                    chips={[
                      { Icon: CalendarDays, cw: "sage", label: "Plan", text: failed.includes("saved weeks") ? "Saved weeks unavailable" : hasPlan ? `${distinctDinners > 1 ? `${distinctDinners} different dinners` : "a plan"} this week — tap below to open it` : "No plan yet — I can sort the week for you" },
                      { Icon: Flame, cw: "gold", label: "Today", text: mealsUnavailable || waterUnavailable ? "Logs unavailable" : numbersOff ? "Balance over numbers — you're doing lovely" : `${summary.kcal}/${calorieTarget} kcal · ${glasses}/${glassesTarget} glasses water` },
                      { Icon: Sprout, cw: "plum", label: phaseKey ? phaseLabel(phaseKey) : stageLabel(profile), text: ph.note },
                      { Icon: ChefHat, cw: "crimson", label: "Tonight", text: dinner.name },
                    ]}
                    sheetSections={[
                      { Icon: Sprout, cw: "plum", title: phaseKey ? `Your ${phaseLabel(phaseKey).toLowerCase()} phase` : "Your cycle", body: !phaseKey ? ph.note : <>Your appetite, energy and cravings shift across the month — that's biology, not a lack of willpower. {phaseKey === "luteal" ? "Right now, steady carbs and a little magnesium (dark chocolate counts) soften the dip, and slightly bigger portions are completely normal." : phaseKey === "menstrual" ? "Right now, iron-rich and warming foods tend to settle best — lentils, red meat if you eat it, and a warm bowl over a cold salad." : "Right now, fresh and bright food tends to match your rising energy — lean into colour and protein."} Nothing here is a rule; it's just what tends to feel good.</> },
                      { Icon: HeartHandshake, cw: "sage", title: "Cravings, and how to ride them", body: <>A craving is your body asking for a top-up, not a failing. <b>Salty</b> often means you need a drink first. {cravingLine} And sometimes a craving is just wanting something nice — also allowed. The trick isn't willpower, it's not arriving ravenous.</> },
                      { Icon: ChefHat, cw: "crimson", title: "What to cook", body: <>Tonight I'd reach for <b>{dinner.name}</b>. {dinner.why || "A warm, balanced plate that fits where you are this week."}</>, action: <button onClick={() => jumpTo(1)} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: "#fff", background: cwOf("crimson").petal, border: "none", borderRadius: 999, padding: "8px 14px", cursor: "pointer" }}><ChefHat size={13} /> Browse cook videos</button> },
                    ]}
                  />
                }
              />
            </div>
          );
        })()}

        {/* ED-safe "numbers off" toggle — hides every calorie & number on the page, persists */}
        <button onClick={() => setNumbersOffP(!numbersOff)} className="fw-elite-press" aria-pressed={numbersOff} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", marginTop: 12, background: numbersOff ? `${sage}1A` : T.paperHi, border: `1px solid ${numbersOff ? sage : T.paperDeep}`, borderRadius: 16, padding: "10px 13px", cursor: "pointer", textAlign: "left" }}>
          {numbersOff ? <EyeOff size={17} color={sage} /> : <Eye size={17} color={T.muted} />}
          <span style={{ flex: 1 }}>
            <span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block" }}>Numbers are {numbersOff ? "off" : "on"}</span>
            <span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>{numbersOff ? "Calories and grams are hidden. Just balance, no counting." : "Tap to hide all calories and grams — log without numbers."}</span>
          </span>
        </button>

        <div ref={sliderRef} style={{ marginTop: 16, position: "relative" }}>
          <SliderArrows sliderRef={sliderRef} />
          <ClipboardSlider hint="Slide your kitchen →" accent={gold}>

            {/* ── BOARD 1 — EAT TODAY ─────────────────────────────────────── */}
            <Clipboard title="Eat today" sub="YOUR PLATE · LOG · WATER · PLAN" accent={gold} flower="marigold" idx="cb-eat" titleColor={OXBLOOD}>
              <BoardBody>
                <StackedCard topAccent={gold} bottomAccent={sage}
                  top={[
                    <Panel key="plate" label="Your plate" Icon={Salad} accent={gold}>{failed.includes("meals") ? <p>Meals unavailable. Try again above.</p> : <PlateLens kcal={summary.kcal} target={calorieTarget} kcalLeft={kcalLeft} macros={macroSums} proteinTarget={proteinTarget} fibreTarget={fibreTarget} ironTarget={ironTarget} basis={targets.derived ? targets.basis : null} numbersOff={numbersOff} />}</Panel>,
                    <Panel key="logged" label="Logged today" Icon={ListChecks} accent={gold}>{failed.includes("meals") ? <p>Meals unavailable. Try again above.</p> : <LoggedLens numbersOff={numbersOff} meals={dayMeals} onRemove={removeMeal} onLog={() => openLogger()} />}</Panel>,
                    <Panel key="methods" label="Quick log" Icon={UtensilsCrossed} accent={gold}><MethodsLens onLog={openLogger} onSnap={() => openLogger("photo")} /></Panel>,
                  ]}
                  bottom={[
                    <Panel key="water" label="Water" Icon={Droplet} accent={sky}>{failed.includes("water") ? <p>Water unavailable. Try again above.</p> : <WaterLens glasses={glasses} target={glassesTarget} onAdd={addWater} />}</Panel>,
                    <Panel key="recents" label="Recents" Icon={Repeat} accent={sage}>{failed.includes("recents") ? <p>Recents unavailable. Try again above.</p> : <RecentsLens recents={recents} onReLog={reLog} onLog={() => openLogger()} onSameYesterday={logYesterday} busy={busy} />}</Panel>,
                    <Panel key="plan" label="My plan" Icon={Target} accent={sage}><MyPlanLens numbersOff={numbersOff} proteinTarget={proteinTarget} carbsTarget={carbsTarget} fatTarget={fatTarget} fibreTarget={fibreTarget} ironTarget={ironTarget} glassesTarget={glassesTarget} profile={profile} basis={targets.basis} /></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 2 — COOK TONIGHT (recipes + cook videos + pantry) ──── */}
            <Clipboard title="Cook tonight" sub="RECIPES · COOK VIDEOS · PANTRY" accent={sage} flower="iris" idx="cb-cook" titleColor={OXBLOOD}>
              <KitchenBoard>
                <RecipesBoard
                  recipes={recipeList} filter={recipeFilter} onFilter={setRecipeFilter}
                  cookInOnly={cookInOnly} onCookIn={() => setCookInOnly((v) => !v)} hasPantry={pantryNames.length > 0}
                  onGenerate={generateRecipeNow} numbersOff={numbersOff}
                  onAddShopping={addRecipeToShopping} onLog={logRecipe} onSave={saveRecipe} savedTitles={(savedRecipes || []).map((r) => r.title)}
                  pantry={pantry} pantryInput={pantryInput} setPantryInput={setPantryInput} onAddPantry={addPantry} onRemovePantry={removePantry}
                />
              </KitchenBoard>
            </Clipboard>

            {/* ── BOARD 3 — PLAN & EXPLORE ────────────────────────────────── */}
            <Clipboard title="Plan & explore" sub="WEEK · SHOP · PROGRESS · INSIGHTS" accent={sage} flower="rose" idx="cb-plan" titleColor={OXBLOOD}>
              <KitchenBoard>
                <StackedCard topAccent={sage} bottomAccent={cwOf("plum").petal}
                  top={[
                    <Panel key="setup" label="Plan your week" Icon={Sparkles} accent={gold}><PlanOpenerLens
                      goal={planGoal} cuisine={planCuisine} allergens={planAllergens}
                      hasPlan={(mealPlan?.plan_days || []).filter(Boolean).length > 0}
                      distinctDinners={new Set((mealPlan?.plan_days || []).map((d) => cellName(d?.dinner)).filter(Boolean)).size}
                      onOpen={openPlanner} /></Panel>,
                    <Panel key="plan" label="Meal plan" Icon={CalendarDays} accent={sage}>{failed.includes("saved weeks") ? <p>Saved weeks unavailable. Try again above.</p> : <MealPlanLens mealPlan={mealPlan} dinner={dinner} planResult={planResult} onLog={logDinner} onOpen={event => {
                      calendarTrigger.current = event.currentTarget;
                      setCalOpen(true);
                    }} onGenerate={openPlanner} busy={busy} />}</Panel>,
                    <Panel key="saved" label="Saved recipes" Icon={BookOpen} accent={sage}>{failed.includes("recipes") ? <p>Recipes unavailable. Try again above.</p> : <SavedRecipesLens recipes={savedRecipes} onReLog={reLog} onExplore={() => jumpTo(1)} />}</Panel>,
                  ]}
                  bottom={[
                    <Panel key="shop" label="Shopping list" Icon={ShoppingBasket} accent={cwOf("plum").petal}>{failed.includes("shopping") ? <p>Shopping list unavailable. Try again above.</p> : <ShoppingLens items={shopItems} onToggle={toggleShop} onAdd={addShopItem} onRemove={removeShop} onBuildFromPlan={buildShoppingFromPlan} hasPlan={(mealPlan?.plan_days || []).filter(Boolean).length > 0} busy={busy} />}</Panel>,
                    <Panel key="progress" label="Progress" Icon={TrendingUp} accent={cwOf("plum").petal}>{failed.includes("meals") ? <p>Meals unavailable. Try again above.</p> : <ProgressLens numbersOff={numbersOff} weekKcal={weekKcal} phaseKey={phaseKey} phase={ph} />}</Panel>,
                    <Panel key="insights" label="Insights" Icon={Sparkles} accent={cwOf("plum").petal}><InsightsLens jess={insightText || jessLine(profile)} nudges={stageNudges(profile)} stage={stageLabel(profile)} /></Panel>,
                  ]} />
              </KitchenBoard>
            </Clipboard>

            {/* ── BOARD 4 — FOR YOUR BODY (+2 · condition watch-lists · GLP-1 · feeding · intuitive) ── */}
            <Clipboard title="For your body" sub="WATCH-LIST · GLP-1 · FEEDING · INTUITIVE" accent={cwOf("plum").petal} flower="foxglove" idx="cb-body" titleColor={OXBLOOD}>
              <KitchenBoard>
                <StackedCard topAccent={cwOf("plum").petal} bottomAccent={sage}
                  top={[
                    <Panel key="cond" label="Your nutrient watch-list" Icon={ShieldCheck} accent={cwOf("plum").petal}><ConditionLens condition={condition} onSelect={setConditionP} onPlan={() => jumpTo(2)} /></Panel>,
                    <Panel key="glp1" label="On GLP-1 meds" Icon={Dumbbell} accent={T.crimson}><Glp1Lens on={glp1} onToggle={() => setGlp1P(!glp1)} /></Panel>,
                    <Panel key="feeding" label="Pregnancy & feeding" Icon={Baby} accent={sage}><FeedingLens /></Panel>,
                  ]}
                  bottom={[
                    <Panel key="intuitive" label="How hungry, how full?" Icon={HeartPulse} accent={cwOf("blush").petal}><IntuitiveLens value={fullness} onSet={setFullnessP} localError={localError} /></Panel>,
                    <Panel key="nevergrade" label="We never grade food" Icon={ShieldCheck} accent={sage}><NeverGradeLens /></Panel>,
                  ]} />
              </KitchenBoard>
            </Clipboard>

            {/* ── BOARD 5 — THE KITCHEN TABLE (joyful, whole-life) ─────────── */}
            <Clipboard title="The kitchen table" sub="DINNER TONIGHT · 30 PLANTS · JOY" accent={cwOf("blush").petal} flower="dahlia" idx="cb-table" titleColor={OXBLOOD}>
              <KitchenBoard>
                <StackedCard topAccent={cwOf("blush").petal} bottomAccent={sage}
                  top={[
                    <Panel key="dinner" label="What's for dinner tonight?" Icon={ChefHat} accent={cwOf("blush").petal}><DinnerPromptLens onLog={() => openLogger()} onShare={shareToTable} sharedCount={sharedCount} /></Panel>,
                    <Panel key="plants" label="30 plants this week" Icon={Sprout} accent={sage}>{failed.includes("meals") ? <p>Meals unavailable. Try again above.</p> : <PlantsLens plants={plantsToday} onLog={() => openLogger()} />}</Panel>,
                  ]}
                  bottom={[
                    <Panel key="myths" label="Myth vs fact" Icon={ShieldCheck} accent={cwOf("plum").petal}><MythsLens /></Panel>,
                    <Panel key="comfort" label="Joy & comfort" Icon={HeartHandshake} accent={cwOf("blush").petal}><ComfortLens /></Panel>,
                  ]} />
              </KitchenBoard>
            </Clipboard>

          </ClipboardSlider>
        </div>

        {/* 6 · QUICK JUMPS — a horizontal row of COMPACT one-line cards; every one is a real action/jump */}
        <div style={{ marginTop: 22 }}>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 18, fontWeight: 600, color: OXBLOOD, margin: "0 2px 9px" }}>Handy right now</div>
          <V2QuickRow items={[
            { Icon: Check, cw: "crimson", label: "Log tonight's dinner", onClick: logDinner },
            { Icon: ShoppingBasket, cw: "plum", label: "This week's shopping", onClick: openPlanner },
            { Icon: ChefHat, cw: "sage", label: "Cook videos", onClick: () => jumpTo(1) },
            { Icon: CalendarDays, cw: "gold", label: "Saved weeks", onClick: openPlanner },
            { Icon: Sprout, cw: "sage", label: `${plantsToday} of 30 plants`, onClick: () => jumpTo(4) },
            { Icon: HeartPulse, cw: "plum", label: "For your body", onClick: () => jumpTo(3) },
          ]} />
        </div>

        <div style={{ display: "grid", placeItems: "center", margin: "22px 0 0" }}><Pollinator kind="bee" size={32} color={T.gold} color2={cwOf(ph.cw).tip} pattern="bands" animate idx="elite-close" /></div>
        <p style={{ textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, margin: "6px auto 0", maxWidth: 300, lineHeight: 1.55 }}>One nourishing thing is plenty. A guide for your day, never a cap.</p>
      </div>

      {jumpOpen && <KitchenDialog title="Jump to" eyebrowText="Nutrition" onClose={() => setJumpOpen(false)}>
        <div style={{ display: "grid", gap: 8 }}>
          {BOARDS.map((board, index) => <button key={board.t} onClick={() => jumpTo(index)}
            style={{ textAlign: "left", padding: 14, borderRadius: 14, background: C.sunk, color: C.ink }}>
            <strong>{board.t}</strong><br /><span style={{ color: C.slate }}>{board.sub}</span>
          </button>)}
        </div>
      </KitchenDialog>}
      {calOpen && <CalendarOverlay user={user} profile={profile} opener={calendarTrigger.current} onClose={() => setCalOpen(false)} />}
      {plannerOpen && (
        <GeneratorOverlay
          onClose={closePlanner} calendarHandoff={calendarHandoff}
          setup={{
            goal: planGoal, onGoal: setPlanGoalP, cuisine: planCuisine, onCuisine: setPlanCuisineP,
            dietary: planDietary, onToggleDietary: togglePlanDietary, allergens: planAllergens, onAddAllergen: addAllergen, onRemoveAllergen: removeAllergen,
            allergyInput, setAllergyInput,
            ingredients: planIngredients, onToggleIngredient: togglePlanIngredient, onAddIngredient: addIngredient, onRemoveIngredient: removeIngredient,
            ingredientInput, setIngredientInput, pantryCount: pantryNames.length, onGenerate: () => generatePlan(),
            requestScope: mealScope(mealRequest), onLibrary: canUseLibrary ? () => generatePlan(true) : null,
          }}
          mealPlan={mealPlan} planResult={planResult} history={planHistory} activeId={mealPlan?.id} numbersOff={numbersOff}
          onUsePlan={usePlan} onOpenWeek={() => {
            calendarHandoff.current = true;
            calendarTrigger.current = plannerTrigger.current?.isConnected ? plannerTrigger.current : planButton.current;
            closePlanner();
            setCalOpen(true);
          }}
          onBuildShopping={buildShoppingFromPlan} isAllowed={isAllowed} toast={toast} onLogMeal={reLog} onSwapMeal={swapMeal} onShopMeal={shopMeal} onLogDay={logPlanDay} busy={busy}
        />
      )}
      {loggerOpen && user && (
        <KitchenDialog title={loggerView === "photo" ? "Snap your meal" : loggerView === "say" ? "Say your meal" : "Add a meal"} eyebrowText={loggerView === "photo" ? "Photo → we'll estimate it" : loggerView === "say" ? "Speak it → we'll log it" : "Snap · say · scan · search · recent"} onClose={() => { setLoggerOpen(false); setLoggerView(null); }}>
          <UnifiedLogger user={user} profile={profile} initialView={loggerView} numbersOff={numbersOff} onLogged={() => { loadMeals(user); loadRecents(user); setLoggerOpen(false); setLoggerView(null); flash("Added to today"); }} />
        </KitchenDialog>
      )}
      {toast && !plannerOpen && <div role="status" className="fw-elite-in" style={{ position: "fixed", left: "50%", bottom: "calc(110px + env(safe-area-inset-bottom))", transform: "translateX(-50%)", zIndex: 9999, background: T.ink, color: T.paperHi, fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "10px 16px", borderRadius: 999, boxShadow: "0 4px 16px rgba(11,8,5,0.3)" }}>{toast}</div>}
    </div>
  );
}

// ── lens components (real-data-driven) ───────────────────────────────────────
function Ring({ value, guide, size = 116, color }) {
  const pct = guide > 0 ? Math.min(100, Math.round((value / guide) * 100)) : 0;
  const R = (size - 18) / 2, C = 2 * Math.PI * R, off = C * (1 - pct / 100);
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={R} fill="none" stroke={T.paperDeep} strokeWidth="9" />
        <circle cx={size / 2} cy={size / 2} r={R} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={off} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" }}>
        <div><div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 700, color: T.ink, lineHeight: 1 }}>{value}</div><div style={{ fontFamily: UI, fontSize: 10.5, color: T.muted }}>kcal</div></div>
      </div>
    </div>
  );
}
function MacroBar({ label, had, guide, unit, cw }) {
  const c = cwOf(cw).petal, p = guide > 0 ? Math.min(100, Math.round((had / guide) * 100)) : 0;
  return (
    <div style={{ marginBottom: 9 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 11.5, marginBottom: 3 }}>
        <span style={{ color: T.ink, fontWeight: 600 }}>{label}</span><span style={{ color: T.muted }}>{had}<span style={{ opacity: 0.6 }}> / {guide}{unit}</span></span>
      </div>
      <div style={{ height: 6, borderRadius: 99, background: T.paperDeep, overflow: "hidden" }}><div style={{ width: `${p}%`, height: "100%", background: c, borderRadius: 99 }} /></div>
    </div>
  );
}
function PlateLens({ kcal, target, kcalLeft, macros, proteinTarget, fibreTarget, ironTarget, basis, numbersOff }) {
  const sage = cwOf("sage").petal;
  if (numbersOff) {
    // ED-safe: no figures — gentle "enough / a nudge" chips instead of bars + ring.
    const chips = [
      { label: "Protein", ok: macros.protein >= proteinTarget * 0.7, cw: "crimson" },
      { label: "Fibre", ok: macros.fibre >= fibreTarget * 0.7, cw: "sage" },
      { label: "Iron", ok: macros.iron >= ironTarget * 0.7, cw: "gold" },
    ];
    return (
      <div style={{ flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
          <span style={{ width: 60, height: 60, borderRadius: 999, background: `${sage}1A`, border: `2px solid ${sage}`, display: "grid", placeItems: "center", flexShrink: 0 }}><Salad size={26} color={sage} /></span>
          <div><div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 700, color: T.ink }}>Nourished today</div><div style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>Numbers are off — just balance.</div></div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{chips.map((c) => (
          <span key={c.label} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: cwOf(c.cw).petal, background: `${cwOf(c.cw).petal}14`, border: `1px solid ${cwOf(c.cw).petal}`, borderRadius: 999, padding: "6px 11px" }}>{c.label} {c.ok ? "✓" : "· a little more"}</span>
        ))}</div>
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, margin: "10px 2px 0", lineHeight: 1.45 }}>Food is care, not a sum. Balance, gently — no cap, no count.</p>
      </div>
    );
  }
  return (
    <div style={{ flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 6 }}>
        <Ring value={kcal} guide={target} color={cwOf("gold").petal} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <MacroBar label="Protein" had={macros.protein} guide={proteinTarget} unit="g" cw="crimson" />
          <MacroBar label="Fibre" had={macros.fibre} guide={fibreTarget} unit="g" cw="sage" />
          <MacroBar label="Iron" had={macros.iron} guide={ironTarget} unit="mg" cw="gold" />
        </div>
      </div>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, margin: "4px 2px 0", lineHeight: 1.45 }}>
        {basis ? `${basis} — ` : ""}a guide for the day, never a cap. Room for <b style={{ color: T.inkSoft }}>{kcalLeft}</b> more if you'd like it.
      </p>
    </div>
  );
}
function LoggedLens({ numbersOff, meals, onRemove, onLog }) {
  const [visible, setVisible] = useState(12);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      {meals.length === 0 && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, margin: "2px 0 10px", lineHeight: 1.45 }}>Nothing logged yet — tap below to add your first.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>{meals.slice(0, visible).map((m) => (
        <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 9, ...subCard(cwOf("gold").petal), padding: "9px 11px" }}>
          {m.slot && <span style={{ fontFamily: UI, fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", color: cwOf("gold").petal, width: 62, flexShrink: 0 }}>{m.slot}</span>}
          <span style={{ flex: 1, minWidth: 0, fontFamily: SERIF, fontSize: 14.5, color: T.ink, lineHeight: 1.25 }}>{m.title}</span>
          {!numbersOff && m.kcal > 0 && <span style={{ fontFamily: UI, fontSize: 12, color: T.muted, flexShrink: 0 }}>{m.kcal} kcal</span>}
          <button onClick={() => onRemove(m)} aria-label="Remove" className="fw-elite-press" style={{ background: "transparent", border: "none", cursor: "pointer", color: T.muted, flexShrink: 0 }}><X size={15} /></button>
        </div>
      ))}</div>
      {visible < meals.length && <button type="button" style={{ minHeight: 44, color: T.inkSoft }}
        onClick={() => setVisible(value => value + 12)}>Show more meals</button>}
      <div style={{ marginTop: "auto", paddingTop: 10 }}><Pill Icon={Plus} cw="crimson" filled onClick={onLog}>Log another meal</Pill></div>
    </div>
  );
}
const METHODS = [
  { id: "snap", label: "Snap a photo", Icon: Camera, cw: "plum", sub: "we read the plate" },
  { id: "say", label: "Say it", Icon: Mic, cw: "sage", sub: "speak your meal" },
  { id: "search", label: "Search", Icon: Search, cw: "gold", sub: "food list" },
  { id: "scan", label: "Scan barcode", Icon: ScanLine, cw: "crimson", sub: "packaged food" },
  { id: "recents", label: "Recent", Icon: Repeat, cw: "sage", sub: "your go-tos" },
  { id: "favourites", label: "Favourites", Icon: Star, cw: "gold", sub: "saved meals" },
];
function MethodsLens({ onLog, onSnap }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "0 0 10px", lineHeight: 1.45 }}>Pick the easiest way right now — a photo is quickest.</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>{METHODS.map((m) => {
        const c = cwOf(m.cw).petal;
        const handle = m.id === "snap" ? onSnap : () => onLog(m.id);
        return (
          <button key={m.id} onClick={handle} className="fw-elite-press" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "11px 4px", borderRadius: 12, background: `${c}10`, border: `1px solid ${c}44`, cursor: "pointer" }}>
            <m.Icon size={17} color={c} /><span style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: T.ink, textAlign: "center", lineHeight: 1.1 }}>{m.label}</span><span style={{ fontFamily: UI, fontSize: 9, color: T.muted, textAlign: "center", lineHeight: 1 }}>{m.sub}</span>
          </button>
        );
      })}</div>
      <div style={{ marginTop: "auto", paddingTop: 10 }}><Pill Icon={Camera} cw="plum" filled onClick={onSnap}>Snap a photo of my plate</Pill></div>
    </div>
  );
}
function WaterLens({ glasses, target, onAdd }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 8 }}>
        <span style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink }}>Hydration</span>
        <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: cwOf("sky").petal }}>{glasses} / {target} glasses</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>{Array.from({ length: Math.min(40, Math.ceil(target)) }, (_, i) => {
        const fill = Math.min(100, Math.max(0, (glasses - i) * 100));
        return <span key={i} style={{ width: 18, height: 24, borderRadius: "3px 3px 7px 7px", border: `1px solid ${cwOf("sky").petal}`, background: `linear-gradient(to top, ${cwOf("sky").petal} ${fill}%, transparent ${fill}%)` }} />;
      })}</div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => onAdd(250)} className="fw-elite-press" style={waterPill}><Droplet size={14} /> +250 ml</button>
        <button onClick={() => onAdd(500)} className="fw-elite-press" style={waterPill}><Droplet size={14} /> +500 ml</button>
      </div>
      <p style={{ marginTop: "auto", paddingTop: 10, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>Every sip counts — half a glass is still a glass.</p>
    </div>
  );
}
function RecentsLens({ recents, onReLog, onLog, onSameYesterday, busy }) {
  const list = (recents || []).filter(Boolean);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ ...lbl, marginBottom: 8 }}>Your go-tos — tap to log</div>
      {list.length === 0 && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "0 0 8px" }}>No recents yet — log a meal and it'll appear here for one-tap re-logging.</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{list.map((r) => (
        <button key={r.id} onClick={() => onReLog(r.name)} className="fw-elite-press" style={{ background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "7px 12px", cursor: "pointer", fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: T.ink }}>{r.name}</button>
      ))}</div>
      {/* +2 · one-tap "same as yesterday" — copies yesterday's real meals forward */}
      <div style={{ marginTop: "auto", paddingTop: 10, display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Pill Icon={Repeat} cw="gold" filled onClick={busy ? undefined : onSameYesterday}>Same as yesterday</Pill>
        <Pill Icon={Plus} cw="sage" onClick={onLog}>Add a recent</Pill>
      </div>
    </div>
  );
}
const PLAN_ROWS = (p) => [
  { label: "Protein", v: `${p.proteinTarget} g`, cw: "crimson", Icon: Beef },
  { label: "Carbs", v: `${p.carbsTarget} g`, cw: "gold", Icon: Wheat },
  { label: "Fat", v: `${p.fatTarget} g`, cw: "sage", Icon: Apple },
  { label: "Fibre", v: `${p.fibreTarget} g`, cw: "sage", Icon: Leaf },
  { label: "Iron", v: `${p.ironTarget} mg`, cw: "gold", Icon: Flame },
  { label: "Water", v: `${p.glassesTarget} glasses`, cw: "sky", Icon: Droplet },
];
function MyPlanLens(p) {
  if (p.numbersOff) return <p>Protein, fibre, iron and water. Follow your appetite and use your plan as a guide.</p>;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>{PLAN_ROWS(p).map((t) => (
        <div key={t.label} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 70, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "9px 5px" }}>
          <t.Icon size={15} color={cwOf(t.cw).petal} /><span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 700, color: T.ink, marginTop: 4 }}>{t.v}</span><span style={{ fontFamily: UI, fontSize: 10.5, color: T.muted }}>{t.label}</span>
        </div>
      ))}</div>
      <p style={{ marginTop: "auto", paddingTop: 10, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, textAlign: "center", lineHeight: 1.45 }}>{stageLabel(p.profile)} — gentle targets {p.basis ? `(${p.basis})` : ""}. Nothing here is pass/fail.</p>
    </div>
  );
}
// Compact inline opener — keeps the board short; the full editor + result + history live in the overlay.
function PlanOpenerLens({ goal, cuisine, allergens, hasPlan, distinctDinners, onOpen }) {
  const gold = cwOf("gold").petal, sage = cwOf("sage").petal, crim = cwOf("crimson").petal;
  const goalLabel = (GOAL_MODES.find((g) => g.id === goal) || {}).label;
  const chip = (c, txt) => <span key={txt} style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: "#fff", background: c, border: `1px solid ${c}`, borderRadius: 999, padding: "5px 10px" }}>{txt}</span>;
  const hasPrefs = goalLabel || (cuisine && cuisine !== "Any") || allergens.length > 0;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.muted, margin: "0 0 10px", lineHeight: 1.5 }}>Tell me your goal, the food you love and what's in your kitchen — I'll plan a varied week and keep every one you make.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {goalLabel && chip(gold, goalLabel)}
        {cuisine && cuisine !== "Any" && chip(sage, cuisine)}
        {allergens.slice(0, 2).map((a) => chip(crim, `No ${a}`))}
        {!hasPrefs && <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.muted }}>No preferences set yet — tap to choose.</span>}
      </div>
      {hasPlan && <div style={{ ...subCard(sage), background: `${sage}10`, marginBottom: 10 }}><p style={{ fontFamily: SERIF, fontSize: 13.5, color: T.ink, margin: 0, lineHeight: 1.4 }}>You've a week ready{distinctDinners > 1 ? <> · <b>{distinctDinners} different dinners</b></> : ""}. Open it to view, tweak or regenerate.</p></div>}
      <div style={{ marginTop: "auto", paddingTop: 6 }}>
        <Pill Icon={Sparkles} cw="gold" filled onClick={onOpen}>{hasPlan ? "Open the planner" : "Plan my week"}</Pill>
      </div>
    </div>
  );
}
// RECOVERED: the meal-plan preferences editor — body goal · cuisine · dietary/allergy · ingredients.
// Every choice persists (localStorage + NutritionProfile) and feeds the real generateMealPlan fn.
function PlanSetupLens({ goal, onGoal, cuisine, onCuisine, dietary, onToggleDietary, allergens, onAddAllergen, onRemoveAllergen, allergyInput, setAllergyInput, ingredients, onToggleIngredient, onAddIngredient, onRemoveIngredient, ingredientInput, setIngredientInput, pantryCount, onGenerate, requestScope, onLibrary, busy }) {
  const sage = cwOf("sage").petal, gold = cwOf("gold").petal, crim = cwOf("crimson").petal, plum = cwOf("plum").petal;
  const chip = (on, c) => ({ fontFamily: UI, fontSize: 11.5, fontWeight: 700, padding: "5px 10px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? c : T.paperDeep}`, background: on ? c : `${c}10`, color: on ? "#fff" : T.inkSoft });
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 9 }}>
      <div>
        <div style={{ ...lbl, color: sage, marginBottom: 5 }}>Body goal</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{GOAL_MODES.map((g) => <button key={g.id} onClick={() => onGoal(g.id)} className="fw-elite-press" style={chip(goal === g.id, sage)}>{g.label}</button>)}</div>
      </div>
      <div>
        <div style={{ ...lbl, color: gold, marginBottom: 5 }}>Cuisine</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{PLAN_CUISINES.map((c) => <button key={c} onClick={() => onCuisine(c)} className="fw-elite-press" style={chip(cuisine === c, gold)}>{c}</button>)}</div>
      </div>
      <div>
        <div style={{ ...lbl, color: plum, marginBottom: 5 }}>Dietary</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{PLAN_DIETARY.map((d) => <button key={d} onClick={() => onToggleDietary(d)} className="fw-elite-press" style={chip(dietary.includes(d), plum)}>{d}</button>)}</div>
      </div>
      <div>
        <div style={{ ...lbl, color: crim, marginBottom: 5 }}>Allergies to avoid</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>{allergens.map((a) => (
          <span key={a} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 600, color: crim, background: `${crim}14`, border: `1px solid ${crim}`, borderRadius: 999, padding: "5px 7px 5px 11px" }}>{a}<button onClick={() => onRemoveAllergen(a)} aria-label={`Remove ${a}`} className="fw-elite-press" style={{ background: "transparent", border: "none", cursor: "pointer", color: crim, display: "grid", placeItems: "center", padding: 0 }}><X size={12} /></button></span>
        ))}</div>
        <form onSubmit={(e) => { e.preventDefault(); onAddAllergen(allergyInput); }} style={{ display: "flex", gap: 7 }}>
          <input value={allergyInput} onChange={(e) => setAllergyInput(e.target.value)} placeholder="e.g. peanuts, shellfish, gluten" style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "8px 11px", borderRadius: 11, background: T.paper, border: `1px solid ${T.paperDeep}`, fontFamily: SERIF, fontSize: 13.5, color: T.ink, outline: "none" }} />
          <button type="submit" aria-label="Add allergy" className="fw-elite-press" style={{ flexShrink: 0, width: 38, borderRadius: 11, border: `1px solid ${crim}`, background: crim, color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><Plus size={15} /></button>
        </form>
      </div>
      <div>
        <div style={{ ...lbl, color: sage, marginBottom: 5 }}>Cook from what I have{pantryCount > 0 ? ` · +${pantryCount} from your pantry` : ""}</div>
        {/* anything you've added — typed or tapped — shown as removable chips */}
        {ingredients.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 7 }}>{ingredients.map((g) => (
            <span key={g} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 600, color: "#fff", background: sage, border: `1px solid ${sage}`, borderRadius: 999, padding: "5px 7px 5px 11px" }}>{g}<button onClick={() => onRemoveIngredient(g)} aria-label={`Remove ${g}`} className="fw-elite-press" style={{ background: "transparent", border: "none", cursor: "pointer", color: "#fff", display: "grid", placeItems: "center", padding: 0 }}><X size={12} /></button></span>
          ))}</div>
        )}
        {/* TYPE YOUR OWN — free text, not just the presets (comma-separate to add several) */}
        <form onSubmit={(e) => { e.preventDefault(); onAddIngredient(ingredientInput); }} style={{ display: "flex", gap: 7, marginBottom: 7 }}>
          <input value={ingredientInput} onChange={(e) => setIngredientInput(e.target.value)} placeholder="Type any ingredient — courgette, feta, leftover rice…" style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "8px 11px", borderRadius: 11, background: T.paper, border: `1px solid ${T.paperDeep}`, fontFamily: SERIF, fontSize: 13.5, color: T.ink, outline: "none" }} />
          <button type="submit" aria-label="Add ingredient" className="fw-elite-press" style={{ flexShrink: 0, width: 38, borderRadius: 11, border: `1px solid ${sage}`, background: sage, color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><Plus size={15} /></button>
        </form>
        <div style={{ fontFamily: UI, fontSize: 10.5, color: T.muted, marginBottom: 5 }}>Or tap a quick pick:</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{QUICK_PLAN_INGREDIENTS.filter((g) => !ingredients.some((x) => x.toLowerCase() === g.toLowerCase())).map((g) => <button key={g} onClick={() => onToggleIngredient(g)} className="fw-elite-press" style={chip(false, sage)}>{g}</button>)}</div>
      </div>
      <div style={{ marginTop: "auto", paddingTop: 6 }}>
        {(allergens.length > 0 || dietary.length > 0) && <p className="text-sm mb-2">
          Check ingredients and labels before cooking. A dish name alone can’t confirm what it contains.
        </p>}
        <p className="text-sm mb-2" style={{ overflowWrap: "anywhere" }}>{requestScope}</p>
        <Pill Icon={Sparkles} cw="gold" filled onClick={busy ? undefined : onGenerate}>{busy ? "Building your week…" : "Generate my varied week"}</Pill>
        {onLibrary && <button type="button" disabled={busy} onClick={onLibrary} className="min-h-11 text-sm underline">
          Build a week from the recipe library
        </button>}
      </div>
    </div>
  );
}

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOT_META = [["breakfast", "B", "gold"], ["lunch", "L", "sage"], ["dinner", "D", "crimson"], ["snack", "S", "plum"]];
const cellName = (cell) => Array.isArray(cell) ? cell[0] : (typeof cell === "string" ? cell : cell?.name);
function MealPlanLens({ mealPlan, dinner, planResult, onLog, onOpen, onGenerate, busy }) {
  const planDays = (mealPlan?.plan_days || []).filter(Boolean);
  const todayIdx = (new Date().getDay() + 6) % 7;
  // count distinct dinners → proof of variety (no "same 4 meals")
  const distinctDinners = new Set(planDays.map((d) => cellName(d?.dinner)).filter(Boolean)).size;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      {planResult?.wellness_focus && (
        <div style={{ ...subCard(cwOf("gold").petal), background: `${cwOf("gold").petal}10`, marginBottom: 8 }}>
          <div style={{ ...lbl, color: cwOf("gold").petal, marginBottom: 2 }}>Focus · {planResult.wellness_focus}</div>
          {planResult.weekly_tip && <p style={{ fontFamily: SERIF, fontSize: 13.5, color: T.ink, margin: 0, lineHeight: 1.45 }}>{planResult.weekly_tip}</p>}
        </div>
      )}
      {planDays.length > 0 ? (<>
        <div style={{ fontFamily: UI, fontSize: 11, color: T.muted, marginBottom: 6 }}>{distinctDinners > 1 ? <><b style={{ color: cwOf("sage").petal }}>{distinctDinners} different dinners</b> this week · breakfast · lunch · dinner · snack</> : "Breakfast · lunch · dinner · snack each day"}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>{planDays.slice(0, 4).map((d) => (
          <div key={d.day} style={{ ...subCard(d.day === todayIdx ? cwOf("sage").petal : T.paperDeep), padding: "8px 10px" }}>
            <div style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: cwOf("sage").petal, marginBottom: 4 }}>{DOW[d.day] || "—"}{d.day === todayIdx ? " · today" : ""}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>{SLOT_META.map(([slot, letter, cw]) => { const nm = cellName(d?.[slot]); if (!nm) return null; return (
              <div key={slot} style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
                <span style={{ fontFamily: UI, fontSize: 9.5, fontWeight: 800, color: cwOf(cw).petal, width: 12, flexShrink: 0 }}>{letter}</span>
                <span style={{ fontFamily: SERIF, fontSize: 13.5, color: T.ink, lineHeight: 1.3 }}>{nm}</span>
              </div>
            ); })}</div>
          </div>
        ))}</div>
      </>) : (
        <div style={{ ...subCard(cwOf("sage").petal), background: `${cwOf("sage").petal}10`, marginBottom: 10 }}>
          <div style={{ ...lbl, color: cwOf("sage").petal, marginBottom: 3 }}>Suggested · dinner</div>
          <div style={{ fontFamily: SERIF, fontSize: 16, fontWeight: 600, color: T.ink }}>{dinner.name}</div>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>{dinner.why}</div>
          <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, margin: "8px 0 0", lineHeight: 1.45 }}>Set your goal, cuisine &amp; allergies in <b>Plan setup</b> (slide ←), then generate a real varied week.</p>
        </div>
      )}
      <div style={{ marginTop: "auto", display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Pill Icon={Sparkles} cw="gold" filled onClick={busy ? undefined : onGenerate}>{busy ? "Building…" : (planDays.length > 0 ? "Regenerate week" : "Generate this week")}</Pill>
        <Pill Icon={Check} cw="sage" onClick={onLog}>Log tonight's dinner</Pill>
        <Pill Icon={CalendarDays} cw="sage" onClick={onOpen}>Open week</Pill>
      </div>
    </div>
  );
}
// Saved recipes (MealTemplates: title + items) — tap to log for tonight, or jump to the cook board.
function SavedRecipesLens({ recipes, onReLog, onExplore }) {
  const list = (recipes || []).filter(Boolean);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.muted, margin: "0 0 10px", lineHeight: 1.45 }}>Your saved recipes — tap one to log it for tonight.</p>
      {list.length === 0 && <div style={{ ...subCard(cwOf("sage").petal), background: `${cwOf("sage").petal}10`, marginBottom: 10 }}><p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.ink, margin: 0, lineHeight: 1.45 }}>No saved recipes yet. Browse the cook board, watch a clip, and tap “Save recipe”.</p></div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>{list.slice(0, 5).map((r) => (
        <button key={r.id} onClick={() => onReLog(r.title, "dinner")} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", textAlign: "left", ...subCard(cwOf("sage").petal), padding: "9px 11px", cursor: "pointer" }}>
          <BookOpen size={14} color={cwOf("sage").petal} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0, fontFamily: SERIF, fontSize: 14.5, color: T.ink }}>{r.title}</span>
          {(r.items?.length > 0) && <span style={{ fontFamily: UI, fontSize: 11, color: T.muted, flexShrink: 0 }}>{r.items.length} items</span>}
        </button>
      ))}</div>
      <div style={{ marginTop: "auto", display: "flex", gap: 8 }}>
        <Pill Icon={ChefHat} cw="sage" filled onClick={onExplore}>Browse cook videos</Pill>
      </div>
    </div>
  );
}
// ShoppingList real schema: ingredient_name + quantity_text + category (capitalised enum) + is_checked.
const AISLE_ORDER = ["Produce", "Dairy & Eggs", "Meat & Seafood", "Bakery", "Pantry", "Frozen", "Beverages", "Snacks", "Other"];
function ShoppingLens({ items, onToggle, onAdd, onRemove, onBuildFromPlan, hasPlan, busy }) {
  const list = (items || []).filter(Boolean);
  const groups = {};
  list.forEach((it) => { const a = it.category || "Other"; (groups[a] = groups[a] || []).push(it); });
  const aisles = Object.keys(groups).sort((a, b) => AISLE_ORDER.indexOf(a) - AISLE_ORDER.indexOf(b));
  const plum = cwOf("plum").petal, sage = cwOf("sage").petal;
  const inputRef = useRef(null);
  const [collapsed, setCollapsed] = useState({});
  const [note, setNote] = useState("");
  const checked = list.filter((i) => i.is_checked).length;
  const flashNote = (m) => { setNote(m); clearTimeout(flashNote._t); flashNote._t = setTimeout(() => setNote(""), 1900); };
  const buildText = () => {
    const out = ["Shopping list", ""];
    aisles.forEach((a) => { out.push(a.toUpperCase()); groups[a].forEach((it) => out.push(`${it.is_checked ? "✓ " : "• "}${it.ingredient_name}${it.quantity_text ? ` (${it.quantity_text})` : ""}`)); out.push(""); });
    return out.join("\n").trim();
  };
  const doCopy = async () => { try { await navigator.clipboard.writeText(buildText()); flashNote("Copied to clipboard"); } catch { flashNote("Couldn't copy — try again"); } };
  const doShare = async () => { const text = buildText(); try { if (navigator.share) { await navigator.share({ title: "My shopping list", text }); } else { await navigator.clipboard.writeText(text); flashNote("Copied (sharing not supported here)"); } } catch { /* user cancelled the share sheet */ } };
  const submitAdd = async event => {
    event.preventDefault();
    const name = inputRef.current?.value.trim();
    if (name && await onAdd(name) && inputRef.current?.value.trim() === name) inputRef.current.value = "";
  };
  const ghost = { display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 700, color: plum, background: `${plum}12`, border: `1px solid ${plum}44`, borderRadius: 999, padding: "6px 11px", cursor: "pointer" };
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      {/* ADD YOUR OWN ITEM — writes to ShoppingList (persists) */}
      <form onSubmit={submitAdd} style={{ display: "flex", gap: 7, marginBottom: 9 }}>
        <input ref={inputRef} placeholder="Add an item — e.g. oat milk, bananas" aria-label="Add a shopping item" style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "9px 12px", borderRadius: 11, background: T.paper, border: `1px solid ${T.paperDeep}`, fontFamily: SERIF, fontSize: 14, color: T.ink, outline: "none" }} />
        <button type="submit" aria-label="Add item" className="fw-elite-press" style={{ flexShrink: 0, width: 40, borderRadius: 11, border: `1px solid ${plum}`, background: plum, color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><Plus size={16} /></button>
      </form>

      {/* count + EXPORT (copy / share) */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.muted }}>{list.length ? `${list.length} item${list.length === 1 ? "" : "s"}${checked ? ` · ${checked} ticked` : ""}` : "Empty"}</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={doCopy} disabled={!list.length} className="fw-elite-press" style={{ ...ghost, opacity: list.length ? 1 : 0.45 }}><Copy size={13} /> Copy</button>
          <button onClick={doShare} disabled={!list.length} className="fw-elite-press" style={{ ...ghost, opacity: list.length ? 1 : 0.45 }}><Share2 size={13} /> Share</button>
        </div>
      </div>
      {note && <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: sage, background: `${sage}18`, border: `1px solid ${sage}`, borderRadius: 10, padding: "6px 10px", marginBottom: 8 }}>{note}</div>}

      {list.length === 0 && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, margin: "2px 0 10px", lineHeight: 1.45 }}>Nothing here yet — type an item above, add ingredients from a recipe, or build a list from this week's plan, then tick things off as you shop.</p>}

      {/* COLLAPSIBLE aisle sections in a capped scroll — never one giant wall */}
      <div style={{ flex: 1, minHeight: 0, maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingRight: 2 }}>{aisles.map((a) => {
        const grp = groups[a]; const open = !collapsed[a]; const done = grp.filter((i) => i.is_checked).length;
        return (
          <div key={a}>
            <button onClick={() => setCollapsed((c) => ({ ...c, [a]: !c[a] }))} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: `${plum}10`, border: `1px solid ${plum}33`, borderRadius: 10, padding: "7px 10px", cursor: "pointer" }}>
              <ChevronDown size={15} color={plum} style={{ transition: "transform .2s", transform: open ? "none" : "rotate(-90deg)", flexShrink: 0 }} />
              <span style={{ flex: 1, fontFamily: UI, fontSize: 11.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: plum }}>{a}</span>
              <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: T.muted }}>{done}/{grp.length}</span>
            </button>
            {open && <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 5 }}>{grp.map((it) => (
              <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button onClick={() => onToggle(it)} className="fw-elite-press" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 9, textAlign: "left", ...subCard(it.is_checked ? sage : T.paperDeep), padding: "7px 10px", cursor: "pointer", opacity: it.is_checked ? 0.6 : 1 }}>
                  <span style={{ width: 20, height: 20, borderRadius: 6, flexShrink: 0, border: `1.5px solid ${it.is_checked ? sage : T.paperDeep}`, background: it.is_checked ? sage : "transparent", display: "grid", placeItems: "center" }}>{it.is_checked && <Check size={12} color="#fff" />}</span>
                  <span style={{ flex: 1, minWidth: 0, fontFamily: SERIF, fontSize: 14.5, color: T.ink, textDecoration: it.is_checked ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.ingredient_name}{it.quantity_text ? <span style={{ color: T.muted, fontSize: 13 }}> · {it.quantity_text}</span> : null}</span>
                </button>
                <button onClick={() => onRemove(it)} aria-label={`Remove ${it.ingredient_name}`} className="fw-elite-press" style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 8, background: T.paper, border: `1px solid ${T.paperDeep}`, color: T.muted, display: "grid", placeItems: "center", cursor: "pointer" }}><Trash2 size={13} /></button>
              </div>
            ))}</div>}
          </div>
        );
      })}</div>

      <div style={{ marginTop: 10 }}>
        <Pill Icon={ShoppingBasket} cw="plum" filled onClick={busy ? undefined : onBuildFromPlan}>{hasPlan ? "Build from this week's plan" : "Build from a plan (generate one first)"}</Pill>
      </div>
    </div>
  );
}
function Sparkbars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.kcal));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 52, marginTop: 8 }}>
      {data.map((d, i) => <div key={d.key} style={{ flex: 1, height: `${Math.max(4, Math.round((d.kcal / max) * 100))}%`, background: i === data.length - 1 ? T.crimson : cwOf("gold").petal, borderRadius: "4px 4px 0 0", opacity: d.days ? 0.9 : 0.3 }} />)}
    </div>
  );
}
function ProgressLens({ numbersOff, weekKcal, phaseKey, phase }) {
  const logged = (weekKcal || []).filter((d) => d.days).length;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ ...lbl, color: cwOf("gold").petal, marginBottom: 4 }}>This week</div>
      <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink, margin: "0 0 4px", lineHeight: 1.4 }}>You logged on {logged} of 7 days — no scores here, just the pattern.</p>
      {!numbersOff && <Sparkbars data={weekKcal || []} />}
      <div style={{ ...subCard(cwOf("plum").petal), marginTop: 12 }}>
        <div style={{ ...lbl, color: cwOf("plum").petal, marginBottom: 3 }}>Cycle lens</div>
        <p style={{ fontFamily: SERIF, fontSize: 14, color: T.ink, margin: 0, lineHeight: 1.45 }}>{phaseKey ? `Across your ${phaseLabel(phaseKey).toLowerCase()} days — ${phase.note}` : "Add your cycle dates to see how your plate shifts across phases."}</p>
      </div>
      <p style={{ marginTop: "auto", paddingTop: 10, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>Patterns, not pass/fail — track what helps you.</p>
    </div>
  );
}
function InsightsLens({ jess, nudges, stage }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ ...subCard(cwOf("sage").petal), background: `${cwOf("sage").petal}10`, marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 5 }}><span style={{ width: 22, height: 22, borderRadius: 999, background: cwOf("sage").petal, display: "grid", placeItems: "center" }}><Leaf size={12} color="#fff" /></span><span style={{ ...lbl, color: cwOf("sage").petal }}>Jess · your week</span></div>
        <p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, margin: 0, lineHeight: 1.5 }}>{jess}</p>
      </div>
      <div style={{ ...lbl, marginBottom: 7 }}>For your stage · {stage}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{nudges.map((n) => (
        <div key={n.label} style={{ display: "flex", alignItems: "flex-start", gap: 9, ...subCard(cwOf(n.cw).petal), padding: "8px 11px" }}>
          <span style={{ width: 26, height: 26, borderRadius: 8, background: `${cwOf(n.cw).petal}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><n.Icon size={13} color={cwOf(n.cw).petal} /></span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, lineHeight: 1.2 }}>{n.label}</div><div style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.3 }}>{n.foods} — {n.why}</div></div>
        </div>
      ))}</div>
    </div>
  );
}

// ── COOK board — filter pills + a Deck of cook-cards (embedded video + ingredients + actions) ──
function CookCard({ recipe, onAddShopping, onLog, onSave, saved, numbersOff }) {
  const sage = cwOf("sage").petal, gold = cwOf("gold").petal;
  const kcalLo = recipe.rough_kcal ? recipe.rough_kcal - 40 : null;
  const kcalHi = recipe.rough_kcal ? recipe.rough_kcal + 60 : null;
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", paddingRight: 2 }}>
      {/* title + meta ABOVE the player (never overlaid) */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink, lineHeight: 1.2 }}>{recipe.title}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 3 }}>
          <span style={{ fontFamily: UI, fontSize: 11.5, color: T.muted }}>{recipe.channel}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontFamily: UI, fontSize: 11.5, color: T.muted }}><Clock size={11} /> {recipe.minutes} min</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: gold }}><Leaf size={11} /> {recipe.nutrient_story}</span>
        </div>
      </div>
      <CookVideo youtubeId={recipe.youtube_id} title={recipe.title} accent={gold} />
      {/* blurb + ingredients BELOW the player */}
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.muted, margin: "8px 0 6px", lineHeight: 1.4 }}>{recipe.blurb}</p>
      <div style={{ ...lbl, color: sage, marginBottom: 5 }}>Ingredients</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>{(recipe.ingredients || []).map((ing, i) => (
        <span key={i} style={{ fontFamily: UI, fontSize: 11.5, color: T.inkSoft, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "4px 9px" }}>{ing.name}{ing.quantity_text ? <span style={{ color: T.muted }}> · {ing.quantity_text}</span> : null}</span>
      ))}</div>
      {/* +2 · composite accuracy — a macro RANGE from the dish's ingredients, not a single false figure */}
      {kcalLo != null && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, ...subCard(gold), background: `${gold}0D`, padding: "7px 11px", marginBottom: 9 }}>
          <Flame size={14} color={gold} style={{ flexShrink: 0 }} />
          <span style={{ fontFamily: UI, fontSize: 12, color: T.inkSoft, lineHeight: 1.4 }}>
            {numbersOff ? <>Logs as a <b>balanced, protein-rich</b> plate · built from its ingredients</> : <>Logs ≈ <b>{kcalLo}–{kcalHi} kcal</b> · protein <b>~{recipe.rough_protein_g}g</b> — a range from the real ingredients, not a guess</>}
          </span>
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: "auto" }}>
        <Pill Icon={ShoppingBasket} cw="plum" onClick={() => onAddShopping(recipe)}>Add ingredients to shopping</Pill>
        <Pill Icon={Check} cw="sage" filled onClick={() => onLog(recipe)}>Watched it → log it</Pill>
        <Pill Icon={saved ? Check : Star} cw="gold" onClick={() => onSave(recipe)}>{saved ? "Saved" : "Save recipe"}</Pill>
      </div>
    </div>
  );
}
function RecipesBoard({ recipes, filter, onFilter, cookInOnly, onCookIn, hasPantry, onGenerate, numbersOff, onAddShopping, onLog, onSave, savedTitles, pantry, pantryInput, setPantryInput, onAddPantry, onRemovePantry }) {
  const sage = cwOf("sage").petal, gold = cwOf("gold").petal, carrotCw = cwOf("sage").petal;
  const list = (recipes || []);
  return (
    <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column" }}>
      {/* filter pills + cook-what's-in + generate */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8, flexShrink: 0 }}>
        {RECIPE_FILTERS.map((f) => (
          <button key={f.id} aria-pressed={filter === f.id} onClick={() => onFilter(f.id)} className="fw-elite-press" style={{ minWidth: 44, fontFamily: UI, fontSize: 12, fontWeight: 700, padding: "5px 11px", borderRadius: 999, cursor: "pointer", border: `1px solid ${filter === f.id ? gold : T.paperDeep}`, background: filter === f.id ? gold : `${gold}10`, color: filter === f.id ? "#fff" : T.inkSoft }}>{f.label}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8, flexShrink: 0 }}>
        <button onClick={onCookIn} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${cookInOnly ? carrotCw : T.paperDeep}`, background: cookInOnly ? carrotCw : `${carrotCw}12`, color: cookInOnly ? "#fff" : T.inkSoft }}><Carrot size={13} color={cookInOnly ? "#fff" : carrotCw} /> Cook what's in{hasPantry ? "" : " (add pantry below)"}</button>
        <button onClick={onGenerate} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${gold}`, background: `${gold}14`, color: T.inkSoft }}><Sparkles size={13} color={gold} /> Generate</button>
      </div>
      {/* the cook-card deck (its own horizontal slider) */}
      <div style={{ flex: 1, minHeight: 0 }}>
        {list.length === 0 ? (
          <div style={{ ...subCard(sage), background: `${sage}10`, margin: "4px 0" }}>
            <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.ink, margin: 0, lineHeight: 1.45 }}>{cookInOnly ? "Nothing matches your pantry yet — add a few items below, or turn off “Cook what's in”." : "No recipes match that filter — try “All”."}</p>
          </div>
        ) : (
          <Deck accent={gold}>{list.map((r) => (
            <CookCard key={r.youtube_id} recipe={r} onAddShopping={onAddShopping} onLog={onLog} onSave={onSave} saved={(savedTitles || []).includes(r.title)} numbersOff={numbersOff} />
          ))}</Deck>
        )}
      </div>
      {/* gold hairline + the light pantry editor (powers "cook what's in") */}
      <div aria-hidden style={{ flexShrink: 0, height: 1, background: `linear-gradient(90deg, transparent, ${T.gold}, transparent)`, opacity: 0.5, margin: "9px 0" }} />
      <PantryStrip pantry={pantry} pantryInput={pantryInput} setPantryInput={setPantryInput} onAdd={onAddPantry} onRemove={onRemovePantry} />
    </div>
  );
}
// PantryStrip — the light "what's in" editor inside the cook board (PantryItem CRUD)
function PantryStrip({ pantry, pantryInput, setPantryInput, onAdd, onRemove }) {
  const sage = cwOf("sage").petal;
  const list = (pantry || []).filter(Boolean);
  return (
    <div style={{ flexShrink: 0 }}>
      <div style={{ ...lbl, color: sage, marginBottom: 6 }}>Your pantry — powers “cook what's in”</div>
      <form onSubmit={(e) => { e.preventDefault(); onAdd(pantryInput); }} style={{ display: "flex", gap: 7, marginBottom: 8 }}>
        <input value={pantryInput} onChange={(e) => setPantryInput(e.target.value)} placeholder="Add what you have in — e.g. spinach, tinned chickpeas"
          style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "9px 12px", borderRadius: 11, background: T.paper, border: `1px solid ${T.paperDeep}`, fontFamily: SERIF, fontSize: 14, color: T.ink, outline: "none" }} />
        <button type="submit" aria-label="Add to pantry" className="fw-elite-press" style={{ flexShrink: 0, width: 40, borderRadius: 11, border: `1px solid ${sage}`, background: sage, color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><Plus size={16} /></button>
      </form>
      {list.length === 0 ? (
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, margin: 0 }}>Add a few staples and we'll surface recipes you can make right now.</p>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{list.map((p) => (
          <span key={p.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: T.ink, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "5px 6px 5px 11px" }}>
            {p.name}
            <button onClick={() => onRemove(p)} aria-label={`Remove ${p.name}`} className="fw-elite-press" style={{ background: "transparent", border: "none", cursor: "pointer", color: T.muted, display: "grid", placeItems: "center", padding: 0 }}><X size={13} /></button>
          </span>
        ))}</div>
      )}
    </div>
  );
}

// ── KITCHEN TABLE lenses (joyful, whole-life) ──────────────────────────────────
function todayIndex(len) { return Math.floor(Date.now() / 86400000) % len; }
function DinnerPromptLens({ onLog, onShare, sharedCount }) {
  const blush = cwOf("blush").petal;
  const [text, setText] = useState("");
  const prompt = TABLE_PROMPTS[todayIndex(TABLE_PROMPTS.length)];
  const share = () => { onShare(text); setText(""); };
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ ...subCard(blush), background: `${blush}12`, marginBottom: 10 }}>
        <div style={{ ...lbl, color: blush, marginBottom: 4 }}>Tonight</div>
        <p style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink, margin: 0, lineHeight: 1.35 }}>{prompt}</p>
      </div>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "0 0 8px", lineHeight: 1.5 }}>No right answer — food is pleasure and belonging here, not a test.</p>
      {/* +2 · share to the table — a real, anonymous-safe note (persists to your journal, tagged) */}
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What's on your plate? (optional)"
        style={{ width: "100%", boxSizing: "border-box", padding: "9px 12px", borderRadius: 11, background: T.paper, border: `1px solid ${T.paperDeep}`, fontFamily: SERIF, fontSize: 14, color: T.ink, outline: "none", marginBottom: 8 }} />
      {sharedCount > 0 && <div style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, marginBottom: 6 }}>You've shared <b style={{ color: blush }}>{sharedCount}</b> plate{sharedCount === 1 ? "" : "s"} to the table.</div>}
      <div style={{ marginTop: "auto", display: "flex", gap: 8 }}>
        <Pill Icon={UtensilsCrossed} cw="crimson" filled onClick={onLog}>Log what I'm making</Pill>
        <Pill Icon={HeartHandshake} cw="blush" onClick={share}>Share to the table</Pill>
      </div>
    </div>
  );
}
function PlantsLens({ plants, onLog }) {
  const sage = cwOf("sage").petal;
  const goal = 30; const pct = Math.min(100, Math.round((plants / goal) * 100));
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 8 }}>
        <span style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink }}>Eat the rainbow</span>
        <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: sage }}>{plants} plant{plants === 1 ? "" : "s"} today</span>
      </div>
      <div style={{ height: 8, borderRadius: 99, background: T.paperDeep, overflow: "hidden", marginBottom: 8 }}><div style={{ width: `${pct}%`, height: "100%", background: sage, borderRadius: 99 }} /></div>
      <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink, margin: "0 0 6px", lineHeight: 1.45 }}>Aiming for around 30 different plants across a week is lovely for your gut — herbs, seeds and grains all count.</p>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, margin: 0, lineHeight: 1.45 }}>A gentle game, never a scoreboard. We count the plants in what you log — no need to tally anything yourself.</p>
      <div style={{ marginTop: "auto", paddingTop: 10 }}><Pill Icon={Sprout} cw="sage" filled onClick={onLog}>Log something with veg in it</Pill></div>
    </div>
  );
}
function MythsLens() {
  const [i, setI] = useState(todayIndex(NUTRITION_MYTHS.length));
  const [open, setOpen] = useState(false);
  const m = NUTRITION_MYTHS[i];
  const crimson = cwOf("crimson").petal, sage = cwOf("sage").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.muted, margin: "0 0 8px", lineHeight: 1.45 }}>The wellness internet sells a lot of nonsense. Tap to flip myth → fact.</p>
      <button onClick={() => setOpen((v) => !v)} className="fw-elite-press" style={{ textAlign: "left", width: "100%", cursor: "pointer", ...subCard(open ? sage : crimson), background: open ? `${sage}10` : `${crimson}0D`, padding: "12px 13px", border: `1px solid ${T.paperDeep}` }}>
        <div style={{ ...lbl, color: open ? sage : crimson, marginBottom: 4 }}>{open ? "The truth" : "The myth"}</div>
        <p style={{ fontFamily: SERIF, fontSize: 15.5, color: T.ink, margin: 0, lineHeight: 1.45 }}>{open ? m.fact : m.myth}</p>
        {open && <a href={m.source_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 7, fontFamily: UI, fontSize: 11.5, fontWeight: 600, color: T.muted, textDecoration: "none" }}><ArrowRight size={11} /> Source</a>}
      </button>
      <div style={{ marginTop: "auto", paddingTop: 10, display: "flex", gap: 8 }}>
        <Pill Icon={RefreshCw} cw="crimson" onClick={() => { setI((x) => (x + 1) % NUTRITION_MYTHS.length); setOpen(false); }}>Another myth</Pill>
        {!open && <Pill Icon={ShieldCheck} cw="sage" filled onClick={() => setOpen(true)}>Reveal the fact</Pill>}
      </div>
    </div>
  );
}
function ComfortLens() {
  const blush = cwOf("blush").petal;
  const idea = TABLE_IDEAS[todayIndex(TABLE_IDEAS.length)];
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ ...subCard(blush), background: `${blush}12`, marginBottom: 10 }}>
        <div style={{ ...lbl, color: blush, marginBottom: 4 }}>An idea for tonight</div>
        <div style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: T.ink, lineHeight: 1.25 }}>{idea.title}</div>
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "4px 0 0", lineHeight: 1.45 }}>{idea.note}</p>
      </div>
      <p style={{ marginTop: "auto", fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, lineHeight: 1.5 }}>Eating together — even over a video call — triggers a little burst of belonging. Food is one of the kindest ways we look after each other.</p>
    </div>
  );
}

// ── +2 · FOR-YOUR-BODY lenses (condition watch-lists · GLP-1 · feeding · intuitive · never-grade) ──
function ConditionLens({ condition, onSelect, onPlan }) {
  const c = CONDITIONS.find((x) => x.id === condition) || CONDITIONS[0];
  const accent = cwOf(c.cw).petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 9 }}>{CONDITIONS.map((x) => {
        const on = x.id === condition, xc = cwOf(x.cw).petal;
        return <button key={x.id} onClick={() => onSelect(x.id)} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 700, padding: "6px 11px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? xc : T.paperDeep}`, background: on ? xc : `${xc}12`, color: on ? "#fff" : T.inkSoft }}><x.Icon size={12} color={on ? "#fff" : xc} /> {x.label}</button>;
      })}</div>
      <div style={{ ...subCard(accent), background: `${accent}0D` }}>
        <span style={{ fontFamily: UI, fontSize: 10, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: cwOf("sage").petal }}>● Kind, sensible guidance</span>
        <p style={{ fontFamily: SERIF, fontSize: 14, color: T.ink, lineHeight: 1.5, margin: "5px 0 9px" }}>{c.body}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{c.watch.map((w) => (
          <span key={w} style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 600, color: accent, background: T.paper, border: `1px solid ${accent}`, borderRadius: 999, padding: "5px 10px" }}>{w}</span>
        ))}</div>
      </div>
      <div style={{ marginTop: "auto", paddingTop: 10 }}><Pill Icon={CalendarDays} cw={c.cw} filled onClick={onPlan}>Build a gentle plan for this →</Pill></div>
    </div>
  );
}
function Glp1Lens({ on, onToggle }) {
  const crim = cwOf("crimson").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink, lineHeight: 1.55, margin: "0 0 10px" }}>On a GLP-1 med, around <b>25–40%</b> of the weight you lose can be <b>muscle</b>. Turn these tips on to help keep it — this is about protecting your body, not losing more.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>{GLP1_POINTS.map((p) => (
        <div key={p.label} style={{ display: "flex", alignItems: "flex-start", gap: 9, ...subCard(crim), padding: "8px 11px" }}>
          <span style={{ width: 26, height: 26, borderRadius: 8, background: `${crim}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><p.Icon size={13} color={crim} /></span>
          <div><div style={{ fontFamily: SERIF, fontSize: 14.5, fontWeight: 600, color: T.ink, lineHeight: 1.2 }}>{p.label}</div><div style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, lineHeight: 1.35 }}>{p.note}</div></div>
        </div>
      ))}</div>
      <div style={{ marginTop: "auto" }}><Pill Icon={Dumbbell} cw="crimson" filled={on} onClick={onToggle}>{on ? "Tips are on" : "Show me these tips"}</Pill></div>
    </div>
  );
}
function FeedingLens() {
  const sage = cwOf("sage").petal, gold = cwOf("gold").petal, crim = cwOf("crimson").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ ...subCard(gold) }}>
        <div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink }}>Cravings — and how to ride them</div>
        <p style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, margin: "3px 0 0", lineHeight: 1.5 }}>A craving is your body asking for a top-up, not a failing. <b>Salty</b> often means you need a drink first — have water, then the snack. <b>Sweet</b> is usually tiredness; fruit with yoghurt holds you longer than sweets. Craving <b>ice or non-food</b> things is worth a quick word with your midwife.</p>
      </div>
      <div style={{ ...subCard(sage) }}>
        <div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink }}>When your tummy's tender</div>
        <p style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, margin: "3px 0 0", lineHeight: 1.5 }}>A <b>dry cracker or some ginger</b> before you get up settles early queasiness. <b>Small, frequent</b> plates sit better than three big ones, and cold food smells less — so it's often kinder on a rough morning.</p>
      </div>
      <div style={{ ...subCard(crim) }}>
        <div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink }}>Feeding a baby is hungry work</div>
        <p style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, margin: "3px 0 0", lineHeight: 1.5 }}>You'll naturally want a bit more while breastfeeding — that's right, not greedy. Keep <b>easy one-handed snacks</b> (oatcakes, nuts, fruit) and a water bottle wherever you feed. Look after you, and the rest follows.</p>
      </div>
      <p style={{ marginTop: "auto", paddingTop: 6, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, lineHeight: 1.45 }}>Feeding yourself counts as much as anything. If something worries you, your midwife is the one to ask.</p>
    </div>
  );
}
const FULLNESS = [["hungry", "Still hungry"], ["satisfied", "Satisfied"], ["full", "A bit full"], ["comfort", "Ate for comfort — that's ok"]];
function IntuitiveLens({ value, onSet, localError }) {
  const blush = cwOf("blush").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink, lineHeight: 1.55, margin: "0 0 10px" }}>A gentle check-in after eating — <b>just noticing, not marking yourself</b>. No streak to break, no number to chase.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>{FULLNESS.map(([id, label]) => {
        const on = value === id;
        return <button key={id} onClick={() => onSet(id)} className="fw-elite-press" style={{ textAlign: "left", display: "flex", alignItems: "center", gap: 9, background: on ? `${blush}1A` : T.paper, border: `1px solid ${on ? blush : T.paperDeep}`, borderRadius: 12, padding: "10px 12px", cursor: "pointer" }}>
          <span style={{ width: 18, height: 18, borderRadius: 999, flexShrink: 0, border: `1.5px solid ${on ? blush : T.paperDeep}`, background: on ? blush : "transparent", display: "grid", placeItems: "center" }}>{on && <Check size={11} color="#fff" />}</span>
          <span style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink }}>{label}</span>
        </button>;
      })}</div>
      <p style={{ marginTop: "auto", paddingTop: 10, fontFamily: SERIF, fontStyle: "italic", fontSize: 12.5, color: T.muted }}>{value && !localError ? "Saved for today — thank you for listening to your body." : "However you feel is information, never a verdict."}</p>
    </div>
  );
}
function NeverGradeLens() {
  const sage = cwOf("sage").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "grid", placeItems: "center", padding: "8px 0 12px" }}><span style={{ width: 56, height: 56, borderRadius: 999, background: `${sage}1A`, border: `2px solid ${sage}`, display: "grid", placeItems: "center" }}><ShieldCheck size={26} color={sage} /></span></div>
      <p style={{ fontFamily: SERIF, fontSize: 16, color: T.ink, lineHeight: 1.55, textAlign: "center", margin: 0 }}>No scores. No <b>“good”</b> or <b>“bad”</b> foods. If something's worth a note, we keep it plain (“higher in salt”) — never a telling-off.</p>
      <p style={{ marginTop: "auto", paddingTop: 12, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted, textAlign: "center", lineHeight: 1.5 }}>You never have to earn your dinner. That trust is the heart of this room.</p>
    </div>
  );
}

// ── Saved plans · history (every generated week, newest first — tap to bring one back) ──────────
function SavedPlansLens({ history, activeId, onUse }) {
  const sage = cwOf("sage").petal, gold = cwOf("gold").petal;
  const list = (history || []).filter(Boolean);
  const whenOf = (p) => { try { const d = new Date(p.created_at || p.created_date || p.week_start); return Number.isNaN(d.getTime()) ? "" : format(d, "d MMM"); } catch { return ""; } };
  if (list.length === 0) return (
    <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "2px 0 0", lineHeight: 1.5 }}>No saved weeks yet — generate one above and it'll be kept here for you to look back on any time.</p>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>{list.map((p) => {
      const dinners = (p.plan_days || []).map((d) => cellName(d?.dinner)).filter(Boolean);
      const distinct = new Set(dinners).size;
      const active = p.id === activeId;
      return (
        <button key={p.id} onClick={() => onUse(p)} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", ...subCard(active ? sage : T.paperDeep), background: active ? `${sage}12` : T.paper, padding: "10px 12px", cursor: "pointer" }}>
          <span style={{ width: 30, height: 30, borderRadius: 9, flexShrink: 0, background: `${gold}1A`, display: "grid", placeItems: "center" }}><CalendarDays size={15} color={gold} /></span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontFamily: SERIF, fontSize: 14.5, fontWeight: 600, color: T.ink, lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.wellness_goal ? p.wellness_goal.charAt(0).toUpperCase() + p.wellness_goal.slice(1) : "A varied week"}</span>
            <span style={{ fontFamily: UI, fontSize: 11.5, color: T.muted }}>{whenOf(p)}{whenOf(p) ? " · " : ""}{distinct > 1 ? `${distinct} different dinners` : `${dinners.length} day${dinners.length === 1 ? "" : "s"}`}</span>
          </span>
          {active ? <span style={{ fontFamily: UI, fontSize: 10, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: sage, flexShrink: 0 }}>Showing</span> : <ArrowRight size={15} color={T.muted} style={{ flexShrink: 0 }} />}
        </button>
      );
    })}</div>
  );
}

// ── elite meal cards — each meal is a proper brand card (flora rail · name · warm macros · tappable) ──
const DOW_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SLOT_ORDER = ["breakfast", "lunch", "dinner", "snack"];
const SLOT_FULL = {
  breakfast: { label: "Breakfast", cw: "gold", flora: "sunflower", line: "A kind way to start the day." },
  lunch: { label: "Lunch", cw: "sage", flora: "dahlia", line: "Enough to carry the afternoon." },
  dinner: { label: "Dinner", cw: "crimson", flora: "poppy", line: "Something warm to come home to." },
  snack: { label: "Snack", cw: "plum", flora: "chrysanthemum", line: "A little something between meals." },
};
const planMacros = (name, slot) => { const e = mealEstimate(name, slot) || {}; return { kcal: Math.round(e.kcal || 0), protein: Math.round(e.protein_g || 0), fibre: Math.round(e.fiber_g || 0), iron: Math.round(e.iron_mg || 0) }; };

function PlanMealCard({ dayIdx, slot, name, numbersOff, onOpen }) {
  const meta = SLOT_FULL[slot]; const c = cwOf(meta.cw).petal;
  const m = planMacros(name, slot);
  const hasVid = !!findRecipeFor(name);
  return (
    <button onClick={() => onOpen({ dayIdx, slot, name })} className="fw-elite-press" style={{ display: "flex", alignItems: "stretch", width: "100%", textAlign: "left", background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 15, overflow: "hidden", cursor: "pointer", padding: 0 }}>
      <span style={{ width: 46, flexShrink: 0, background: `${c}14`, display: "grid", placeItems: "center", borderRight: `1px solid ${c}26` }}><FlowerGlyph variant={meta.flora} size={30} color={c} idx={`pm-${dayIdx}-${slot}`} /></span>
      <span style={{ flex: 1, minWidth: 0, padding: "9px 11px" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 1 }}>
          <span style={{ fontFamily: UI, fontSize: 9.5, fontWeight: 800, letterSpacing: ".07em", textTransform: "uppercase", color: c }}>{meta.label}</span>
          {hasVid && <span style={{ display: "inline-flex", alignItems: "center", gap: 2, fontFamily: UI, fontSize: 9, fontWeight: 700, color: cwOf("crimson").petal }}><PlayCircle size={9} /> cook video</span>}
        </span>
        <span style={{ display: "block", fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
        <span style={{ fontFamily: UI, fontSize: 11, color: T.muted }}>{numbersOff ? "a balanced plate" : <>~<b style={{ color: T.ink }}>{m.kcal}</b> kcal · protein <b style={{ color: T.ink }}>{m.protein}g</b>{m.iron >= 2 ? <> · iron <b style={{ color: T.ink }}>{m.iron}mg</b></> : ""}</>}</span>
      </span>
      <span style={{ display: "grid", placeItems: "center", paddingRight: 7, color: T.muted, flexShrink: 0 }}><ChevronRight size={16} /></span>
    </button>
  );
}
function PlanDayBlock({ day, isToday, numbersOff, onOpenMeal, onLogDay, busy }) {
  const sage = cwOf("sage").petal;
  const slots = SLOT_ORDER.map((slot) => ({ slot, name: cellName(day[slot]) })).filter((s) => s.name);
  if (!slots.length) return null;
  return (
    <div style={{ marginBottom: 15 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 2px 8px" }}>
        <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 17, fontWeight: 600, color: OXBLOOD }}>{DOW_FULL[day.day] || "Day"}</span>
        {isToday && <span style={{ fontFamily: UI, fontSize: 9.5, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", color: "#fff", background: sage, borderRadius: 999, padding: "2px 8px" }}>Today</span>}
        <span style={{ flex: 1, height: 1, background: `linear-gradient(90deg, ${T.paperDeep}, transparent)` }} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>{slots.map((s) => <PlanMealCard key={s.slot} dayIdx={day.day} slot={s.slot} name={s.name} numbersOff={numbersOff} onOpen={onOpenMeal} />)}</div>
      <div style={{ marginTop: 8 }}>
        <button onClick={() => onLogDay(day.day)} disabled={busy} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: sage, background: `${sage}12`, border: `1px solid ${sage}55`, borderRadius: 999, padding: "6px 12px", cursor: "pointer" }}><Check size={13} /> Log this day for today</button>
      </div>
    </div>
  );
}
// meal detail sheet — opens over the planner (recipe · embedded cook video · ingredients · real actions)
function MealSheet({ meal, numbersOff, onClose, onLog, onSwap, onShop, busy, isAllowed }) {
  const meta = SLOT_FULL[meal.slot]; const c = cwOf(meta.cw).petal;
  const match = findRecipeFor(meal.name);
  const recipe = match && isAllowed(meal.name, match) ? match : null;
  const m = planMacros(meal.name, meal.slot);
  return (
    <KitchenDialog title={meal.name} eyebrowText={meta.label} onClose={onClose}>
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "0 0 12px", lineHeight: 1.5 }}>{meta.line}</p>
        <div style={{ display: "flex", alignItems: "center", gap: 8, background: `${cwOf("gold").petal}0D`, border: `1px solid ${cwOf("gold").petal}`, borderRadius: 12, padding: "9px 12px", marginBottom: 12 }}>
          <Flame size={15} color={cwOf("gold").petal} style={{ flexShrink: 0 }} />
          <span style={{ fontFamily: UI, fontSize: 12.5, color: T.inkSoft, lineHeight: 1.4 }}>{numbersOff ? <>Logs as a <b>balanced, protein-rich</b> plate — no numbers.</> : <>Roughly <b style={{ color: T.ink }}>{m.kcal} kcal</b> · protein <b style={{ color: T.ink }}>{m.protein}g</b>{m.fibre >= 2 ? <> · fibre <b style={{ color: T.ink }}>{m.fibre}g</b></> : ""}{m.iron >= 2 ? <> · iron <b style={{ color: T.ink }}>{m.iron}mg</b></> : ""} — an estimate from the dish.</>}</span>
        </div>
        {recipe ? (<>
          <div style={{ ...lbl, color: c, marginBottom: 6 }}>How to make it</div>
          <CookVideo youtubeId={recipe.youtube_id} title={recipe.title} accent={c} />
          {recipe.blurb && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.muted, margin: "8px 0", lineHeight: 1.45 }}>{recipe.blurb}</p>}
          <div style={{ ...lbl, color: cwOf("sage").petal, margin: "4px 0 5px" }}>What's in it</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 14 }}>{(recipe.ingredients || []).map((ing, i) => (
            <span key={i} style={{ fontFamily: UI, fontSize: 11.5, color: T.inkSoft, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "4px 9px" }}>{ing.name}{ing.quantity_text ? <span style={{ color: T.muted }}> · {ing.quantity_text}</span> : null}</span>
          ))}</div>
        </>) : (
          <div style={{ ...subCard(cwOf("sage").petal), background: `${cwOf("sage").petal}0D`, marginBottom: 14 }}>
            <p style={{ fontFamily: SERIF, fontSize: 13.5, color: T.ink, margin: 0, lineHeight: 1.5 }}>A simple, wholesome plate. Add it to your shopping list below, or tap <b>Swap</b> for a different idea. For a step-by-step, the Cook board is full of short recipe videos.</p>
          </div>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Pill Icon={Check} cw="crimson" filled onClick={() => onLog(meal)}>Log it</Pill>
          <Pill Icon={RefreshCw} cw="gold" onClick={busy ? undefined : () => onSwap(meal)}>Swap</Pill>
          <Pill Icon={ShoppingBasket} cw="plum" onClick={() => onShop(meal)}>Add to shopping</Pill>
        </div>
    </KitchenDialog>
  );
}

// ── FULL-SCREEN meal-generator overlay — elite cards: a day at a time, each meal its own tappable card ──
function GeneratorOverlay({ toast, isAllowed, onClose, calendarHandoff, setup, mealPlan, planResult, history, activeId, numbersOff, onUsePlan, onOpenWeek, onBuildShopping, onLogMeal, onSwapMeal, onShopMeal, onLogDay, busy }) {
  const gold = cwOf("gold").petal, sage = cwOf("sage").petal;
  const planDays = [...((mealPlan?.plan_days || []).filter(Boolean))].sort((a, b) => (a.day ?? 0) - (b.day ?? 0));
  const todayIdx = (new Date().getDay() + 6) % 7;
  const distinctDinners = new Set(planDays.map((d) => cellName(d?.dinner)).filter(Boolean)).size;
  const [openMeal, setOpenMeal] = useState(null);
  const Section = ({ children }) => <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 19, fontWeight: 600, color: OXBLOOD, margin: "20px 2px 9px" }}>{children}</div>;
  const card = { background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 18, padding: "13px 14px" };
  const doLog = async meal => { if (await onLogMeal(meal.name, meal.slot)) setOpenMeal(null); };
  const doSwap = async meal => {
    const name = await onSwapMeal(meal.dayIdx, meal.slot);
    if (name) setOpenMeal(previous => previous === meal ? { ...meal, name } : previous);
  };
  const doShop = (meal) => { onShopMeal(meal.name); };
  return (
    <KitchenDialog title="Plan your week" eyebrowText="Plan & cook" onClose={onClose} calendarHandoff={calendarHandoff} fullPage>
        {toast && <p role="status" className="sticky top-0 z-10 rounded-xl p-3" style={{ background: C.ink, color: C.surface }}>{toast}</p>}
        <Section>Tell me what would help</Section>
        <div style={card}><fieldset disabled={busy} style={{ display: "flex", flexDirection: "column", minHeight: 10 }}><PlanSetupLens {...setup} busy={busy} /></fieldset></div>

        {planDays.length > 0 && (<>
          <Section>Your week</Section>
          {planResult?.wellness_focus && (
            <div style={{ ...card, background: `${gold}10`, marginBottom: 10 }}>
              <div style={{ ...lbl, color: gold, marginBottom: 2 }}>Focus · {planResult.wellness_focus}</div>
              {planResult.weekly_tip && <p style={{ fontFamily: SERIF, fontSize: 14, color: T.ink, margin: 0, lineHeight: 1.5 }}>{planResult.weekly_tip}</p>}
            </div>
          )}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, margin: "0 2px 9px", lineHeight: 1.45 }}>{distinctDinners > 1 ? <><b style={{ color: sage }}>{distinctDinners} different dinners</b> this week. Tap any meal to see the recipe, swap it, or log it.</> : "Tap any meal to see the recipe, swap it, or log it."}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
            <Pill Icon={ShoppingBasket} cw="plum" filled onClick={busy ? undefined : onBuildShopping}>Shopping list for the week</Pill>
            <Pill Icon={CalendarDays} cw="gold" onClick={onOpenWeek}>Open in calendar</Pill>
          </div>
          <SprigDivider color={T.gold} my={4} />
          <div style={{ marginTop: 14 }}>{planDays.map((d) => (
            <PlanDayBlock key={d.day} day={d} isToday={d.day === todayIdx} numbersOff={numbersOff} onOpenMeal={setOpenMeal} onLogDay={onLogDay} busy={busy} />
          ))}</div>
        </>)}

        <Section>Saved weeks</Section>
        <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, margin: "0 2px 9px", lineHeight: 1.45 }}>Every week you generate is kept here — tap one to bring it back.</p>
        <SavedPlansLens history={history} activeId={activeId} onUse={onUsePlan} />
      {openMeal && <MealSheet isAllowed={isAllowed} meal={openMeal} numbersOff={numbersOff} onClose={() => setOpenMeal(null)} onLog={doLog} onSwap={doSwap} onShop={doShop} busy={busy} />}
    </KitchenDialog>
  );
}

const waterPill = { flex: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, background: `${cwOf("sky").petal}1f`, border: `1px solid ${cwOf("sky").petal}`, borderRadius: 999, padding: "9px 0", cursor: "pointer", fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: cwOf("sky").petal };
