import { useLayoutEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { PLUS_PARKED } from "@/config/plusTier";
import { withTimeout } from "@/utils/safeEntity";

export const ONE_SHOT_PRODUCTS = {
  year_ahead: { label: "Year Ahead PDF", price: 1900 },
  chart_atelier: { label: "Birth Chart Atelier", price: 2900 },
  choose_the_day: { label: "Choose the Day reading", price: 5500 },
};

const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const validSession = id => typeof id === "string" && /^cs_(?:test|live)_[a-zA-Z0-9_-]{1,256}$/.test(id);
const confirmed = value => value && !value.error && !value.partial && !value.failed && value.ok !== false && value.success !== false;

async function checkOwner(ownerId) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!ownerId || !confirmed(user) || user.id !== ownerId) throw new Error("Account unavailable");
}

export function trustedCheckoutUrl(value) {
  if (typeof value !== "string" || !value.startsWith("https://checkout.stripe.com/") ||
      /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.origin === "https://checkout.stripe.com" && url.pathname !== "/" ? url.href : null;
  } catch {
    return null;
  }
}

// Query parameters identify the row to look up. Only an owned receipt can confirm a result.
export function oneShotReceiptRequest(search) {
  const query = new URLSearchParams(search);
  if (["product", "session_id", "purchase_id", "simulated"].some(k => query.getAll(k).length > 1)) return null;
  const product = query.get("product");
  if (!Object.hasOwn(ONE_SHOT_PRODUCTS, product)) return null;
  const session = query.get("session_id");
  const purchase = query.get("purchase_id");
  if (query.get("simulated") === "1" && validId(purchase) && !query.has("session_id")) {
    return { product, id: purchase };
  }
  if (!query.has("simulated") && validSession(session) && !query.has("purchase_id")) {
    return { product, stripe_session_id: session };
  }
  return null;
}

export async function readOneShotReceipt(ownerId, request) {
  await checkOwner(ownerId);
  const filter = { user_id: ownerId, ...request };
  const rows = await withTimeout(base44.entities.OneShotPurchases.filter(filter, "-created_date", 2), 6000, "Receipt");
  await checkOwner(ownerId);
  if (!Array.isArray(rows) || !confirmed(rows) || rows.length > 1) throw new Error("Unverified receipt");
  if (!rows.length) return { state: "missing" };
  const [row] = rows;
  const { label, price } = ONE_SHOT_PRODUCTS[request.product];
  if (!confirmed(row) || !validId(row.id) || row.price_pence !== price ||
      Object.entries(filter).some(([key, value]) => row[key] !== value)) throw new Error("Unverified receipt");
  if (request.id && row.status === "simulated" && !row.paid_at && !row.stripe_session_id) {
    return { state: "simulated", label };
  }
  if (request.stripe_session_id && row.status === "pending_payment" && !row.paid_at) {
    return { state: "pending", label };
  }
  if (request.stripe_session_id && row.status === "paid" && typeof row.paid_at === "string" &&
      /^pi_[a-zA-Z0-9_-]+$/.test(row.stripe_payment_intent_id || "") &&
      Number.isFinite(Date.parse(row.paid_at))) {
    return { state: "paid", label, price, reference: row.id, test: request.stripe_session_id.startsWith("cs_test_") };
  }
  throw new Error("Unverified receipt");
}

export async function openOneShotCheckout(ownerId, product, active) {
  if (!ownerId || !Object.hasOwn(ONE_SHOT_PRODUCTS, product)) throw new Error("Unavailable");
  await checkOwner(ownerId);
  if (!active()) return null;
  const response = await withTimeout(base44.functions.invoke("createOneShotCheckout", {
    user_id: ownerId, product,
  }), 32000, "Checkout");
  if (!active()) return null;
  await checkOwner(ownerId);
  const result = response?.data ?? response;
  if (!confirmed(response) || !confirmed(result) || result.warning || response.warning || !validId(result.purchase_id)) {
    throw new Error("Checkout unavailable");
  }
  if (result.simulated === true && !result.checkout_url) {
    const query = new URLSearchParams({ product, simulated: "1", purchase_id: result.purchase_id });
    return "/OneShotThankYou?" + query;
  }
  const url = result.simulated === false && trustedCheckoutUrl(result.checkout_url);
  if (!url) throw new Error("Checkout unavailable");
  return url;
}

async function openPlusCheckout(ownerId, active) {
  if (PLUS_PARKED) throw new Error("Unavailable");
  await checkOwner(ownerId);
  if (!active()) return null;
  const response = await withTimeout(base44.functions.invoke("stripeCheckout", {
    user_id: ownerId, plan: "plus", return_to: "Lifestyle",
  }), 20000, "Checkout");
  if (!active()) return null;
  await checkOwner(ownerId);
  const result = response?.data ?? response;
  const url = !result?.error && !result?.simulated && trustedCheckoutUrl(result?.url);
  if (!url) throw new Error("Checkout unavailable");
  return url;
}

export function useOneShotCheckout(ownerId) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(null);

  useLayoutEffect(() => {
    setBusy("");
    setError("");
    return () => { pending.current = null; };
  }, [ownerId]);

  const checkout = async product => {
    if (pending.current) return;
    if (!ownerId) {
      setError("Sign in to continue.");
      return;
    }
    const token = {};
    pending.current = token;
    const active = () => pending.current === token;
    setBusy(product);
    setError("");
    try {
      const url = product === "plus" ? await openPlusCheckout(ownerId, active)
        : await openOneShotCheckout(ownerId, product, active);
      if (active() && url) window.location.assign(url);
    } catch {
      if (active()) setError("We couldn’t open checkout. Try again.");
    } finally {
      if (active()) {
        pending.current = null;
        setBusy("");
      }
    }
  };
  return { busy, error, checkout };
}
