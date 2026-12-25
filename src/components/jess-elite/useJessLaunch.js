import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { jessRouteDraft, resolveJessHandoff } from "@/components/assistant/jessHandoff";

export function useJessLaunch(ownerId, { fullPage = false } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const request = useRef(0);
  const opener = useRef(null);
  const [draft, setDraft] = useState("");
  const [launch, setLaunch] = useState(null);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);

  const open = useCallback(async (detail, trigger) => {
    const sequence = ++request.current;
    opener.current = trigger || null;
    trigger?.focus({ preventScroll: true });
    setOpening(true);
    setFailed(false);
    try {
      const result = await resolveJessHandoff(ownerId, detail);
      if (sequence !== request.current) return;
      setLaunch(result);
      if (detail?.sendDraft && result.initialPrompt) setDraft("");
    } catch {
      if (sequence === request.current) setFailed(true);
    } finally {
      if (sequence === request.current) setOpening(false);
    }
  }, [ownerId]);

  useEffect(() => {
    setLaunch(null);
    setOpening(false);
    setFailed(false);
    const handoff = jessRouteDraft(ownerId, location.state);
    if (fullPage || handoff) open(handoff || {});
    return () => { request.current++; };
  }, [fullPage, location.state, open]);

  useEffect(() => {
    if (!opening || fullPage) return;
    const cancel = () => {
      request.current++;
      setOpening(false);
    };
    const onKey = event => { if (event.key === "Escape") cancel(); };
    window.addEventListener("fw_close_assistant", cancel);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("fw_close_assistant", cancel);
      window.removeEventListener("keydown", onKey);
    };
  }, [opening, fullPage]);

  const close = () => {
    request.current++;
    setLaunch(null);
    setOpening(false);
    const trigger = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      // The global overlay may have used its nav fallback while the opener
      // was busy. A page-local launch returns to its own control instead.
      if (trigger?.isConnected && (active === document.body || active?.getAttribute("aria-label") === "Open Jess")) {
        trigger.focus({ preventScroll: true });
      }
    });
    if (location.state?.jessHandoff) {
      const state = { ...location.state };
      delete state.jessHandoff;
      navigate(location, { state, replace: true });
    }
  };
  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate("/Today", { replace: true });
  };
  const send = event => {
    if (!draft.trim() || opening || event.nativeEvent?.isComposing) return;
    const trigger = event.currentTarget;
    open({ initialPrompt: draft, sendDraft: true }, trigger.parentElement?.querySelector("input") || trigger);
  };
  return { draft, setDraft, launch, opening, failed, open, close, send, back };
}
