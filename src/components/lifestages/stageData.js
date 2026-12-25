import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { confirmCreate } from "@/components/planner-elite/plannerDay";
import { requireAiConsent } from "@/utils/aiConsent";
import { withTimeout } from "@/utils/safeEntity";

export async function stageRows(entity, ownerId, fields = {}, sort = "-created_date", limit = 100) {
  if (!ownerId) throw new Error("Account unavailable");
  const query = { ...fields, user_id: ownerId };
  const rows = await withTimeout(base44.entities[entity].filter(query, sort, limit), 6000, "Care");
  if (!Array.isArray(rows) || rows.length > limit || rows.error || rows.failed || rows.partial ||
      rows.ok === false || rows.success === false ||
      rows.some(row => typeof row?.id !== "string" || !row.id.trim() || row.user_id !== ownerId ||
        row.error || row.failed || row.partial || row.ok === false || row.success === false ||
        Object.entries(fields).some(([key, value]) => row[key] !== value))) {
    throw new Error("Couldn’t verify your records");
  }
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Duplicate records");
  return rows;
}

export async function verifiedRead(ownerId, load) {
  await settingsAccount(ownerId);
  const result = await load();
  await settingsAccount(ownerId);
  return result;
}

export async function legacyRows(...args) {
  try {
    return await stageRows(...args);
  } catch (error) {
    if ((error?.response?.status || error?.status) === 404) return [];
    throw error;
  }
}

export function aiPermission(ownerId, check) {
  return requireAiConsent(ownerId, () => {
    check();
    return true;
  }, ["consent_health_data"]);
}

export async function careInsight(ownerId, prompt, check) {
  if (typeof prompt !== "string" || !prompt.trim()) throw new Error("Insight unavailable");
  await aiPermission(ownerId, check);
  check();
  const response = await withTimeout(base44.integrations.Core.InvokeLLM({ prompt }), 15000, "Care insight");
  check();
  const text = typeof response === "string" ? response : response?.text || response?.content;
  if (response?.error || response?.failed || response?.partial || response?.ok === false ||
      response?.success === false || typeof text !== "string" || !text.trim()) {
    throw new Error("Insight unavailable");
  }
  await aiPermission(ownerId, check);
  check();
  return text;
}

export function useStageRead(ownerId, load) {
  const [state, setState] = useState({ loading: true, data: null });
  const [attempt, setAttempt] = useState(0);
  useLayoutEffect(() => {
    let active = true;
    setState({ loading: true, data: null });
    verifiedRead(ownerId, load).then(data => {
      if (active) setState({ data });
    }).catch(() => {
      if (active) setState({ failed: true, data: null });
    });
    return () => { active = false; };
  }, [ownerId, load, attempt]);
  return { ...state, retry: () => setAttempt(value => value + 1) };
}

export function useStageAction(ownerId, message = "We couldn’t confirm that save. Your draft is still here.") {
  const active = useRef(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    active.current = { ownerId };
    busy.current = false;
    setSaving(false);
    setError("");
    return () => { active.current = null; };
  }, [ownerId]);
  const run = useCallback(async (task, apply) => {
    const session = active.current;
    if (busy.current || !ownerId || session?.ownerId !== ownerId) return;
    const check = () => {
      if (active.current !== session) throw new Error("Care closed");
    };
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      await settingsAccount(ownerId);
      check();
      const result = await task(check);
      await settingsAccount(ownerId);
      check();
      apply(result);
    } catch {
      if (active.current === session) setError(message);
    } finally {
      if (active.current === session) {
        busy.current = false;
        setSaving(false);
      }
    }
  }, [ownerId, message]);
  return { saving, error, run };
}

function matches(row, fields) {
  return !!row && Object.entries(fields).every(([key, value]) =>
    JSON.stringify(row[key]) === JSON.stringify(value));
}

// Profiles and daily logs are single records. Sessions and symptom entries
// keep separate IDs even when their content is identical.
export async function saveStageRow({ entity, ownerId, fields, original, scope, pending, check }) {
  const payload = { ...fields, user_id: ownerId };
  const stamp = new Date().toISOString();
  const read = async query => {
    const rows = await stageRows(entity, ownerId, query, "-created_date", 2);
    if (rows.length > 1) throw new Error("Multiple records");
    return rows;
  };
  if (scope) {
    const [current] = await read(scope);
    await settingsAccount(ownerId);
    check();
    if (current && matches(current, payload) && (!original || current.id === original.id)) {
      pending.delete(entity);
      return current;
    }
    if (current?.id !== original?.id) throw new Error("Record changed");
    if (current) {
      const before = Object.fromEntries(Object.keys(fields).map(key => [key, original[key]]));
      if (!matches(current, before)) throw new Error("Record changed");
      const receipt = await withTimeout(base44.entities[entity].update(current.id, { ...payload, updated_at: stamp }), 6000, "Save");
      if (receipt?.error || receipt?.failed || receipt?.partial || receipt?.success === false || receipt?.ok === false ||
          (receipt?.id && receipt.id !== current.id) || (receipt?.user_id && receipt.user_id !== ownerId)) {
        throw new Error("Save not confirmed");
      }
      await settingsAccount(ownerId);
      check();
      const [saved] = await read({ id: current.id });
      if (!matches(saved, payload)) throw new Error("Save not confirmed");
      return saved;
    }
  }
  const record = { ...payload, created_at: stamp, updated_at: stamp };
  return confirmCreate(entity, record, entity, pending, id => {
    check();
    return read(id ? { id } : { created_at: pending.get(entity).createdAt });
  }, saved => matches(saved, payload));
}

export function useStageWriter(ownerId) {
  const action = useStageAction(ownerId);
  const pending = useRef(new Map());
  const save = (entity, fields, apply, original, scope) =>
    action.run(check => saveStageRow({ entity, fields, ownerId, original, scope, pending: pending.current, check }), apply);
  return { ...action, save };
}
