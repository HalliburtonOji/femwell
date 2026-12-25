import { useLayoutEffect, useRef, useState } from "react";
import { estimateMeal } from "./mealAnalysis";

export default function MealEstimate({ meal, onEstimated }) {
  const pending = useRef(false);
  const [status, setStatus] = useState("ready");
  useLayoutEffect(() => () => { pending.current = false; }, []);
  const estimate = async () => {
    if (pending.current) return;
    pending.current = true;
    setStatus("loading");
    try {
      const result = await estimateMeal(meal, () => pending.current);
      if (pending.current) onEstimated(result);
    } catch {
      if (pending.current) setStatus("error");
    } finally {
      pending.current = false;
    }
  };
  return (
    <div style={{ margin: "8px 0 12px", fontSize: 13, overflowWrap: "anywhere" }}>
      <div>{meal.raw_text}</div>
      {status === "error" && <p role="alert">Meal saved. We couldn’t confirm an estimate. Check AI insights in Settings or try again.</p>}
      <button type="button" onClick={estimate} disabled={status === "loading"}
        style={{ minHeight: 44, textDecoration: "underline", fontWeight: 600 }}>
        {status === "loading" ? "Estimating…" : status === "error" ? "Retry AI estimate" : "Estimate this meal with AI"}
      </button>
    </div>
  );
}
