import { useLayoutEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";

// An app restored from the browser's page cache can still contain open sheets,
// personal drafts and media controls. A modal also covers portalled tools.
export default function AccountResume({ children }) {
  const { user } = useAuth();
  const owner = user?.id;
  const [state, setState] = useState("ready");
  const dialog = useRef(null);
  const retry = useRef(null);
  const previousOwner = useRef(owner);

  useLayoutEffect(() => {
    if (previousOwner.current && previousOwner.current !== owner) {
      window.dispatchEvent(new Event("fw_account_changed"));
    }
    previousOwner.current = owner;
    if (!owner) return;
    let request = 0;
    let checking = false;
    const hide = () => {
      request++;
      checking = false;
      setState("pending");
    };
    const verify = async () => {
      if (document.hidden || checking) return;
      checking = true;
      const current = ++request;
      setState("pending");
      try {
        const account = await withTimeout(base44.auth.me({ fresh: true }), 4500, "Account");
        if (account?.error || account?.ok === false || account?.success === false || !account?.id) {
          throw new Error("Account unavailable");
        }
        if (request === current) {
          if (account.id !== owner) window.dispatchEvent(new Event("fw_account_changed"));
          setState(account.id === owner ? "ready" : "changed");
        }
      } catch {
        if (request === current) setState("failed");
      } finally {
        if (request === current) checking = false;
      }
    };
    const onVisibility = () => document.hidden ? hide() : verify();
    const onShow = event => { if (event.persisted) verify(); };
    retry.current = verify;
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      request++;
      retry.current = null;
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [owner]);

  const blocked = !!owner && state !== "ready";
  useLayoutEffect(() => {
    const screen = dialog.current;
    if (blocked) screen.showModal();
    return () => { if (screen.open) screen.close(); };
  }, [blocked]);

  return <>
    {state !== "changed" && children}
    <dialog ref={dialog} aria-label="Account check" onCancel={event => event.preventDefault()}
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", maxWidth: "none",
        maxHeight: "none", margin: 0, border: 0, background: "#F5F4F1", color: "#402D46" }}>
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
    </dialog>
  </>;
}
