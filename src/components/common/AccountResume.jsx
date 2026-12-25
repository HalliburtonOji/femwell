import { createContext, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";

// A player inside the shell can rely on the same fresh check on return.
// Standalone players continue to verify their own account.
export const AccountResumeOwner = createContext(null);

const validAccount = account => typeof account?.id === "string" && !!account.id.trim() &&
  account.id === account.id.trim() && !account.error && !account.failed && !account.partial &&
  account.ok !== false && account.success !== false;

export default function AccountResume({ children }) {
  const { user } = useAuth();
  const owner = user?.id;
  const [state, setState] = useState("ready");
  const dialog = useRef(null);
  const retry = useRef(null);
  const previousOwner = useRef(owner);

  useLayoutEffect(() => {
    if (previousOwner.current !== owner) {
      if (previousOwner.current) window.dispatchEvent(new Event("fw_account_changed"));
      setState("ready");
    }
    previousOwner.current = owner;
    if (!owner) {
      setState("ready");
      return;
    }
    let request = 0;
    let checking = false;
    let changed = false;
    let restored = false;
    const invalidate = () => {
      if (changed) return;
      changed = true;
      request++;
      window.dispatchEvent(new Event("fw_account_changed"));
      setState("changed");
    };
    const onStorage = event => {
      if (event.key === "base44_access_token" || (event.key === null && event.storageArea === window.localStorage)) invalidate();
    };
    const hide = () => {
      if (changed) return;
      request++;
      checking = false;
      // The page cache can snapshot the screen before a batched update runs.
      flushSync(() => setState("pending"));
    };
    const verify = async () => {
      if (document.hidden || checking || changed) return;
      checking = true;
      const current = ++request;
      setState("pending");
      try {
        const account = await withTimeout(base44.auth.me({ fresh: true }), 4500, "Account");
        if (request !== current) return;
        if (!validAccount(account)) throw new Error("Account unavailable");
        if (account.id !== owner) return invalidate();
        if (restored) {
          window.dispatchEvent(new CustomEvent("fw_account_resumed", { detail: { owner } }));
          restored = false;
        }
        setState("ready");
      } catch {
        if (request === current) setState("failed");
      } finally {
        if (request === current) checking = false;
      }
    };
    const onVisibility = () => document.hidden ? hide() : verify();
    const onShow = event => {
      if (!event.persisted) return;
      restored = true;
      verify();
    };
    retry.current = verify;
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      request++;
      retry.current = null;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [owner]);

  const blocked = !!owner && state !== "ready";
  useLayoutEffect(() => {
    const screen = dialog.current;
    if (!blocked) return;
    document.body.dataset.fwAccountCheck = "";
    try { screen.showModal(); }
    catch { screen.open = true; }
    return () => {
      delete document.body.dataset.fwAccountCheck;
      if (screen.close) screen.close();
      else screen.open = false;
    };
  }, [blocked]);

  return <>
    {state !== "changed" && <AccountResumeOwner.Provider value={owner}>
      <div inert={blocked ? "" : undefined} style={{ display: "contents", visibility: blocked ? "hidden" : undefined }}>
        {children}
      </div>
    </AccountResumeOwner.Provider>}
    {blocked && createPortal(<dialog ref={dialog} className="fw-account-check" aria-label="Account check" onCancel={event => event.preventDefault()}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", maxWidth: "none",
        maxHeight: "none", margin: 0, border: 0, background: "#F5F4F1", color: "#402D46", zIndex: 2147483647,
        pointerEvents: "auto" }}>
      {/* Sheets can be siblings of the app root, outside its inert wrapper. */}
      <style>{"body[data-fw-account-check] > :not(.fw-account-check) { visibility: hidden !important; }"}</style>
      <div style={{ minHeight: "100%", display: "grid", placeContent: "center", textAlign: "center" }}>
        {state === "pending" && <p role="status">Checking your account…</p>}
        {state === "failed" && <>
          <p role="alert">We couldn’t verify your account.</p>
          <button style={{ minHeight: 44 }} onClick={() => retry.current?.()}>Try again</button>
        </>}
        {state === "changed" && <>
          <p role="alert">Your account has changed.</p>
          <button style={{ minHeight: 44 }} onClick={() => window.location.reload()}>Reload FemWell</button>
        </>}
      </div>
    </dialog>, document.body)}
  </>;
}
