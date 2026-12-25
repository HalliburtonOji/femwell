import { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { settingsAccount } from "@/components/profile/profileData";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ContentActionBar from "@/components/common/ContentActionBar";
import NutritionTodayTab from "../components/nutrition/NutritionTodayTab";
import NutritionPlanTab from "../components/nutrition/NutritionPlanTab";
import NutritionProgressTab from "../components/nutrition/NutritionProgressTab";
import NutritionInsightsTab from "../components/nutrition/NutritionInsightsTab";
import RecipeGeneratorTab from "../components/nutrition/RecipeGeneratorTab";
import MealPlanGeneratorTab from "../components/nutrition/MealPlanGeneratorTab";
import ShoppingListTab from "../components/nutrition/ShoppingListTab";

const TABS = [
  { id: "today",    label: "Today"    },
  { id: "plan",     label: "My Plan"  },
  { id: "recipes",  label: "Recipes"  },
  { id: "mealgen",  label: "AI Plan"  },
  { id: "shopping", label: "Shop"     },
  { id: "progress", label: "Progress" },
  { id: "insights", label: "Insights" },
];

const sLabel = {
  fontSize: "0.6rem",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.1em",
  color: "var(--mauve)",
  };

export default function Nutrition() {
  const { user } = useAuth();
  if (!user?.id) return <p role="status">Sign in to open Nutrition.</p>;
  return <OwnedNutrition key={user.id} ownerId={user.id} />;
}

function OwnedNutrition({ ownerId }) {
  const [user, setUser]                       = useState(null);
  const [profile, setProfile]                 = useState(null);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [nutritionProfile, setNutritionProfile] = useState(null);
  const [checkin, setCheckin]                 = useState(null);
  const [loading, setLoading]                 = useState(true);
  const [activeTab, setActiveTab]             = useState("today");

  // Deep-link: ?tab=hydration or ?tab=xxx maps to our tab IDs
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const tabMap = { hydration: "today", today: "today", plan: "plan", recipes: "recipes", mealgen: "mealgen", shopping: "shopping", progress: "progress", insights: "insights" };
    if (tabParam && tabMap[tabParam]) setActiveTab(tabMap[tabParam]);
  }, []);
  const [selectedDate, setSelectedDate]       = useState(new Date());

  const dayKey  = format(selectedDate, "yyyy-MM-dd");
  const isToday = dayKey === format(new Date(), "yyyy-MM-dd");

  useEffect(() => {
    let active = true;
    let unsubscribeHydration;
    let unsubscribeMeals;
    (async () => {
      try {
        const u = await settingsAccount(ownerId);
        if (!active) return;
        const [profiles, nutProfiles, checkins] = await Promise.all([
          base44.entities.UserProfile.filter({ user_id: u.id }).catch(() => []),
          base44.entities.NutritionProfile.filter({ user_id: u.id }).catch(() => null),
          base44.entities.DailyCheckins.filter({ user_id: u.id, date: format(new Date(), "yyyy-MM-dd") }).catch(() => []),
        ]);
        await settingsAccount(ownerId);
        if (!active) return;
        setUser(u);
        setProfile(profiles.find(row => row?.user_id === ownerId) || null);
        if (Array.isArray(nutProfiles) && nutProfiles.length <= 1 && nutProfiles.every(row => row?.id && row.user_id === ownerId)) {
          setNutritionProfile(nutProfiles[0] || null);
          setPreferencesReady(true);
        }
        setCheckin(checkins.find(row => row?.user_id === ownerId) || null);
        try { unsubscribeHydration = base44.entities.HydrationLog.subscribe(() => setSelectedDate(d => new Date(d))); } catch {}
        try { unsubscribeMeals = base44.entities.MealLog.subscribe(() => setSelectedDate(d => new Date(d))); } catch {}
      } catch (err) {
        console.error("Nutrition page init failed:", err);
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      active = false;
      unsubscribeHydration?.();
      unsubscribeMeals?.();
    };
  }, [ownerId]);

  const changeDay = (offset) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + offset);
    setSelectedDate(d);
  };

  const loadNutritionProfile = async () => {
    if (!user) return;
    const profiles = await base44.entities.NutritionProfile.filter({ user_id: user.id });
    await settingsAccount(user.id);
    if (!Array.isArray(profiles) || profiles.length > 1 || profiles.some(row => row?.user_id !== user.id)) {
      setPreferencesReady(false);
      return;
    }
    setNutritionProfile(profiles[0] || null);
    setPreferencesReady(true);
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: "var(--ivory)" }}>
      <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
        style={{ borderColor: "var(--rose-dust-light)", borderTopColor: "var(--rose-dust)" }} />
    </div>
  );

  return (
    <div className="min-h-screen pb-28" style={{ backgroundColor: "var(--ivory)" }}>
      <div className="max-w-screen-xl mx-auto px-4 md:px-8">

        {/* ── Page Header ─────────────────────────────────────────────── */}
        <div className="pt-10 pb-5 flex items-end justify-between flex-wrap gap-4">
          <div>
            <p style={sLabel} className="mb-1.5">Wellness Studio</p>
            <h1 className="fw-display leading-tight">
              Nutrition
            </h1>
            <p className="text-sm mt-1" style={{ color: "var(--mauve)", }}>
              Plan, log, and understand your food
            </p>
          </div>

          {activeTab === "today" && (
            <div className="flex items-center gap-2 rounded-2xl px-3 py-2"
              style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)" }}>
              <button onClick={() => changeDay(-1)}
                className="w-7 h-7 rounded-xl flex items-center justify-center transition-colors"
                style={{ color: "var(--mauve)" }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = "var(--ivory-dark)"}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-center min-w-[110px]">
                <p className="text-sm font-semibold" style={{ color: "var(--plum)", }}>
                  {isToday ? "Today" : format(selectedDate, "EEEE")}
                </p>
                <p className="text-xs" style={{ color: "var(--mauve)" }}>{format(selectedDate, "MMMM d, yyyy")}</p>
              </div>
              <button onClick={() => changeDay(1)} disabled={isToday}
                className="w-7 h-7 rounded-xl flex items-center justify-center transition-colors disabled:opacity-30"
                style={{ color: "var(--mauve)" }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = "var(--ivory-dark)"}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* ── Tab Bar ─────────────────────────────────────────────────── */}
        <div className="overflow-x-auto pb-1 mb-6" style={{ scrollbarWidth: "none" }}>
          <div className="flex gap-1 w-max p-1 rounded-2xl"
            style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)" }}>
            {TABS.map((tab) => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex-shrink-0"
                style={{
                  backgroundColor: activeTab === tab.id ? "var(--plum)" : "transparent",
                  color: activeTab === tab.id ? "white" : "var(--mauve)",
                  }}>
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Tab Content ─────────────────────────────────────────────── */}
        {activeTab === "today"    && user && <NutritionTodayTab user={user} profile={profile} nutritionProfile={nutritionProfile} dayKey={dayKey} checkin={checkin} />}
        {activeTab === "plan"     && user && <NutritionPlanTab user={user} nutritionProfile={nutritionProfile} />}
        {activeTab === "recipes"  && user && <RecipeGeneratorTab preferencesReady={preferencesReady} nutritionProfile={nutritionProfile} user={user} />}
        {activeTab === "mealgen"  && user && <MealPlanGeneratorTab preferencesReady={preferencesReady} user={user} nutritionProfile={nutritionProfile} />}
        {activeTab === "shopping" && user && <ShoppingListTab user={user} />}
        {activeTab === "progress" && user && <NutritionProgressTab user={user} nutritionProfile={nutritionProfile} onProfileUpdated={loadNutritionProfile} />}
        {activeTab === "insights" && user && <NutritionInsightsTab user={user} profile={profile} />}

        {/* Connectivity — thread eating into the doing-surfaces */}
        <div style={{ padding: "0 16px" }}>
          <ContentActionBar
            reflect={{ seed: "How eating felt for me this week — ", type: "reflection" }}
            discuss={{ room: "lounge", seed: "Any phase-friendly meals you swear by? Sharing notes." }}
            jess="eating well for my phase"
          />
        </div>
      </div>
    </div>
  );
}