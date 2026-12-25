import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Clock3 } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { oneShotReceiptRequest, readOneShotReceipt } from "@/lib/oneShotCheckout";
import { CLEAN_BG, CLEAN_CSS, C } from "@/components/brand/cleanTokens";

export default function OneShotThankYou() {
  const { search } = useLocation();
  const { user, isAuthenticated } = useAuth();
  const ownerId = isAuthenticated ? user?.id : null;
  return <Receipt key={JSON.stringify([search, ownerId])} search={search} ownerId={ownerId} />;
}

function Receipt({ search, ownerId }) {
  const navigate = useNavigate();
  const request = useMemo(() => oneShotReceiptRequest(search), [search]);
  const [receipt, setReceipt] = useState({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef(null);

  useEffect(() => {
    if (!request || !ownerId) return;
    let active = true;
    readOneShotReceipt(ownerId, request)
      .then(result => { if (active) setReceipt(result); })
      .catch(() => { if (active) setReceipt({ state: "error" }); });
    return () => { active = false; };
  }, [ownerId, request, attempt]);

  const state = !request ? "invalid" : !ownerId ? "signedOut" : receipt.state;
  useLayoutEffect(() => {
    if (state !== "loading") heading.current?.focus({ preventScroll: true });
  }, [state]);

  const back = () => navigate("/Lifestyle?section=sky", { replace: true });
  const retry = () => {
    setReceipt({ state: "loading" });
    setAttempt(value => value + 1);
  };
  const confirmed = state === "paid" || state === "simulated";
  const copy = {
    loading: ["Checking your receipt", "This will only take a moment."],
    invalid: ["We couldn’t identify this checkout", "Open the full link from your checkout."],
    signedOut: ["Sign in to check your receipt", "Use the account you opened checkout with."],
    error: ["We couldn’t verify this receipt", "Check again for the latest status."],
    missing: ["No matching receipt yet", "We couldn’t find this checkout for your account."],
    pending: ["Payment pending", "We’re waiting for confirmation of your payment for " + receipt.label + "."],
    simulated: ["Interest recorded", "We’ve logged your interest in " + receipt.label + ". No payment was taken."],
    paid: [receipt.test ? "Test payment confirmed" : "Payment confirmed",
      receipt.test ? "This was a test checkout for " + receipt.label + "."
        : "Your payment of £" + receipt.price / 100 + " for " + receipt.label + " is confirmed."],
  };
  const [title, message] = copy[state];

  return (
    <div className="fw-clean" style={pageStyle}>
      <style>{CLEAN_CSS}</style>
      <div style={containerStyle}>
        <button type="button" onClick={back} style={backBtnStyle} aria-label="Back">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div style={iconBubbleStyle}>
          {confirmed ? <Check size={22} aria-hidden="true" /> : <Clock3 size={22} aria-hidden="true" />}
        </div>
        <div role={state === "error" ? "alert" : "status"}>
          <h1 ref={heading} tabIndex={-1} style={titleStyle}>{title}</h1>
          <p style={bodyStyle}>{message}</p>
          {state === "paid" && <p style={metaStyle}>Receipt {receipt.reference}</p>}
        </div>
        {["error", "pending", "missing"].includes(state) && (
          <button type="button" onClick={retry} style={{ ...returnLinkStyle, background: C.ink, color: C.surface }}>
            Check again
          </button>
        )}
        <button type="button" onClick={back} style={returnLinkStyle}>Return to the sky</button>
      </div>
    </div>
  );
}

const pageStyle = {
  minHeight: "100vh",
  ...CLEAN_BG,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "40px 20px calc(110px + env(safe-area-inset-bottom))",
};
const containerStyle = {
  width: "100%",
  maxWidth: 480,
  background: C.surface,
  overflowWrap: "anywhere",
  borderRadius: 22,
  padding: "28px 26px 24px",
  position: "relative",
  boxShadow: "0 2px 4px rgba(43,30,22,0.06), 0 12px 32px rgba(43,30,22,0.10)",
};
const backBtnStyle = {
  position: "absolute",
  top: 14,
  left: 14,
  width: 44,
  height: 44,
  borderRadius: 9999,
  border: "1px solid var(--border, #e3d8c8)",
  ...CLEAN_BG,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
};
const iconBubbleStyle = {
  width: 56,
  height: 56,
  borderRadius: 18,
  background: "var(--rose-dust-subtle, rgba(182,91,102,0.10))",
  border: "1px solid var(--rose-dust-light, rgba(182,91,102,0.22))",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  margin: "20px auto 18px",
};
const titleStyle = {
  fontWeight: 400,
  fontSize: 26,
  letterSpacing: "-0.005em",
  color: C.ink,
  textAlign: "center",
  margin: "0 0 10px",
};
const bodyStyle = {
  fontSize: 14,
  lineHeight: 1.6,
  color: C.slate,
  textAlign: "center",
  margin: "0 0 12px",
};
const metaStyle = {
  fontSize: 12,
  color: C.slate,
  textAlign: "center",
  margin: "0 0 18px",
};
const returnLinkStyle = {
  display: "block",
  textAlign: "center",
  fontWeight: 600,
  fontSize: 13,
  width: "100%",
  minHeight: 44,
  border: "none",
  borderRadius: 14,
  cursor: "pointer",
  color: C.crimson,
  textDecoration: "none",
  padding: "10px 0",
  marginTop: 12,
};
