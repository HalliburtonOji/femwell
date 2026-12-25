import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { C, CLEAN_BG, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { applyMigration, loadCandidates, migrationTools, reviewMigration, verifyAdmin } from "./adminMigrationData";

const button = {
  minHeight: 44, padding: "10px 16px", borderRadius: 12, border: "1px solid " + C.hair,
  background: C.surface, color: C.ink, fontWeight: 600, cursor: "pointer",
};
const primary = { ...button, background: C.ink, color: C.surface };
const card = {
  border: "1px solid " + C.hair, borderRadius: 18, background: C.surface,
  marginTop: 18, padding: 18, boxShadow: CLEAN_SHADOW,
};

function Review({ plan, action, confirm, cancel }) {
  const panic = plan.tool === "panic";
  const title = action === "audit" ? "Confirm audit entry" : "Confirm one change";
  return <div role="group" aria-label={title} style={{ marginTop: 18 }}>
    <h3 style={{ fontSize: 18 }}>{title}</h3>
    <p>Record {plan.id}</p>
    {action === "audit" ? <p>The destination matches. Save its missing audit entry.</p> : panic
      ? <p>Copy one entry dated {plan.fields.day_key}. The original stays in PanicLog.</p>
      : <p>Change the category from <strong>{plan.before || "empty"}</strong> to <strong>{plan.fields.category}</strong>.</p>}
    {panic && plan.defaults && <p>Missing values use the existing defaults of anxiety and intensity 3.</p>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
      <button type="button" style={button} onClick={cancel}>Cancel</button>
      <button type="button" style={primary} onClick={confirm}>{action === "audit" ? "Confirm audit" : "Confirm this change"}</button>
    </div>
  </div>;
}

export default function AdminMigrations({ accountId }) {
  const [admin, setAdmin] = useState(null);
  const [busy, setBusy] = useState("Checking admin access…");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(null);
  const [review, setReview] = useState(null);
  const [notice, setNotice] = useState("");
  const operation = useRef(0);
  const lock = useRef(false);
  const pending = useRef(null);

  const reset = useCallback(() => {
    operation.current++;
    setAdmin(null);
    setPreview(null);
    setReview(null);
    setSelected(null);
    setError("");
    setNotice("");
    setBusy("Checking admin access…");
  }, []);

  const check = useCallback(async () => {
    reset();
    const request = operation.current;
    try {
      const id = await verifyAdmin(accountId);
      if (request !== operation.current) return;
      setAdmin(id);
      const previous = pending.current;
      if (previous?.owner === id) {
        setSelected(previous.plan.tool);
        setPreview({ candidates: [previous.plan], limited: false, skipped: 0 });
        setNotice("Review the previous change to check what was saved.");
      } else pending.current = null;
    } catch {
      if (request === operation.current) setError("We couldn’t verify admin access. Sign in and try again.");
    } finally {
      if (request === operation.current) setBusy("");
    }
  }, [accountId, reset]);

  useLayoutEffect(() => {
    const resume = event => {
      if (event.type === "pageshow" && !event.persisted) return;
      if (document.visibilityState === "hidden") reset();
      else check();
    };
    if (document.visibilityState !== "hidden") check();
    window.addEventListener("pagehide", reset);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      operation.current++;
      pending.current = null;
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [check, reset]);

  const run = async (message, work) => {
    if (!admin || lock.current || busy) return;
    lock.current = true;
    const request = ++operation.current;
    const active = () => request === operation.current;
    const guard = async () => {
      if (!active()) throw new Error("Cancelled");
      await verifyAdmin(admin);
      if (!active()) throw new Error("Cancelled");
    };
    setError("");
    setNotice("");
    setBusy(message);
    try {
      const finish = await work(guard);
      if (active()) finish();
    } catch {
      if (active()) {
        setReview(null);
        setPreview(null);
        setAdmin(null);
        setError("We couldn’t confirm this record. Check its current state before trying again.");
      }
    } finally {
      lock.current = false;
      if (active()) setBusy("");
    }
  };

  const inspect = tool => {
    if (pending.current) return;
    setSelected(tool);
    setPreview(null);
    setReview(null);
    run("Checking records…", async guard => {
      const result = await loadCandidates(tool, guard);
      return () => setPreview(result);
    });
  };

  const reviewOne = plan => run("Checking the exact record…", async guard => {
    const action = await reviewMigration(plan, guard);
    return () => {
      if (action === "complete") finishOne(plan, "This record already matches.");
      else setReview({ plan, action });
    };
  });

  function finishOne(plan, message) {
    pending.current = null;
    setReview(null);
    setNotice(message);
    setPreview(previous => ({ ...previous, candidates: previous.candidates.filter(candidate => candidate.id !== plan.id) }));
  }

  const confirm = () => {
    const { plan, action } = review;
    pending.current = { owner: admin, plan };
    run("Verifying this change…", async guard => {
      await applyMigration(plan, action, guard);
      return () => finishOne(plan, action === "audit" ? "Audit entry confirmed." : "One change confirmed.");
    });
  };

  return <main style={{ ...CLEAN_BG, padding: "44px 18px 80px", minHeight: "100dvh", color: C.ink, overflowWrap: "anywhere" }}>
    <div style={{ maxWidth: 540, margin: "auto", lineHeight: 1.5 }}>
      <h1 style={{ fontSize: 25, fontWeight: 600 }}>Admin · Data Migrations</h1>
      {busy && <p role="status">{busy}</p>}
      {error && <div role="alert"><p>{error}</p><button type="button" style={button} onClick={check}>Check admin access</button></div>}
      {admin && <>
        <p>Review a single record before making a change.</p>
        {migrationTools.map(([tool, config]) => (
          <section key={tool} style={card}>
            <h2 style={{ fontSize: 19, fontWeight: 600 }}>{config.title}</h2>
            <p style={{ color: C.slate, margin: "8px 0 14px" }}>{config.description}</p>
            <button type="button" style={button} disabled={!!busy || !!review || !!pending.current} onClick={() => inspect(tool)}
              aria-label={"Review records for " + config.title}>Review records</button>
            {selected === tool && preview && <>
              <p style={{ marginTop: 12 }}>{preview.candidates.length} candidates{preview.limited ? " in the first 500 records" : ""}.</p>
              {preview.skipped > 0 && <p>{preview.skipped} ambiguous or incomplete records skipped.</p>}
              {notice && <p role="status">{notice}</p>}
              {pending.current && !review && !busy && <button type="button" style={button} onClick={() => {
                pending.current = null;
                setPreview(null);
                setNotice("");
              }}>Close review</button>}
              {review ? <Review {...review} confirm={confirm} cancel={() => setReview(null)} /> :
                <ul style={{ maxHeight: 320, overflowY: "auto", listStyle: "none", padding: 0 }}>
                  {preview.candidates.map(plan => (
                    <li key={plan.id} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                      <span style={{ flex: 1 }}>{plan.id}</span>
                      <button type="button" style={button} disabled={!!busy} onClick={() => reviewOne(plan)}
                        aria-label={"Review record " + plan.id}>Review</button>
                    </li>
                  ))}
                </ul>}
            </>}
          </section>
        ))}
      </>}
    </div>
  </main>;
}
