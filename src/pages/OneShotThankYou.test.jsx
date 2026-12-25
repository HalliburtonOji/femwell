import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { openOneShotCheckout, trustedCheckoutUrl } from "@/lib/oneShotCheckout";
import PaidShelf from "@/components/horoscope/sections/PaidShelf";
import OneShotThankYou from "./OneShotThankYou";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: { OneShotPurchases: { filter: vi.fn() } },
    functions: { invoke: vi.fn() },
  },
}));

const owner = "account";
const receipt = {
  id: "row", user_id: owner, product: "year_ahead", price_pence: 1900,
  stripe_session_id: "cs_live_fixture", stripe_payment_intent_id: "pi_fixture",
  status: "paid", paid_at: "2026-01-12T10:30:00Z",
};
const pending = { ...receipt, status: "pending_payment", paid_at: null, stripe_payment_intent_id: null };
const simulated = { id: "interest", user_id: owner, product: "year_ahead", price_pence: 1900, status: "simulated" };
const realQuery = "?product=year_ahead&session_id=cs_live_fixture";
const simulatedQuery = "?product=year_ahead&simulated=1&purchase_id=interest";
const read = base44.entities.OneShotPurchases.filter;

function open(query = realQuery) {
  const router = createMemoryRouter([
    { path: "/OneShotThankYou", element: <OneShotThankYou /> },
    { path: "/Lifestyle", element: <p>The sky</p> },
  ], { initialEntries: ["/OneShotThankYou" + query] });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.resetAllMocks();
  base44.auth.me.mockResolvedValue({ id: owner, email: "private@example.invalid" });
  useAuth.mockReturnValue({ user: { id: owner }, isAuthenticated: true });
  read.mockResolvedValue([receipt]);
});

describe("One-shot receipts", () => {
  it("reads an exact owned row and only confirms a complete verified payment", async () => {
    open();
    const heading = await screen.findByRole("heading", { name: "Payment confirmed" });
    expect(heading).toHaveFocus();
    expect(read).toHaveBeenCalledWith({ user_id: owner, product: receipt.product,
      stripe_session_id: receipt.stripe_session_id }, "-created_date", 2);
    expect(screen.getByText(/£19 for Year Ahead PDF/)).toBeVisible();
    expect(screen.queryByText(/private@example|cs_live_fixture|pi_fixture/)).toBeNull();
  });

  it("distinguishes a test checkout", async () => {
    read.mockResolvedValue([{ ...receipt, stripe_session_id: "cs_test_fixture" }]);
    open(realQuery.replace("live", "test"));
    await screen.findByText("Test payment confirmed");
    expect(screen.queryByText("Payment confirmed")).toBeNull();
  });

  it("rechecks pending payments without starting a checkout", async () => {
    read.mockResolvedValueOnce([pending]);
    open();
    await screen.findByText("Payment pending");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText("Payment confirmed");
    expect(base44.functions.invoke).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("acknowledges interest only after checking the exact simulated receipt", async () => {
    read.mockResolvedValue([simulated]);
    const router = open(simulatedQuery);
    await screen.findByText("Interest recorded");
    expect(read).toHaveBeenCalledWith({ user_id: owner, product: "year_ahead", id: simulated.id }, "-created_date", 2);
    expect(screen.getByText(/No payment was taken/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByText("The sky");
    expect(router.state.location.search).toBe("?section=sky");
  });

  it.each(["", "?product=year_ahead&simulated=1", realQuery + "&session_id=cs_live_other",
    realQuery + "&simulated=1", "?product=__proto__&session_id=cs_live_fixture"])(
    "does not treat an incomplete or ambiguous link as a receipt (%s)", query => {
      open(query);
      expect(screen.getByText(/couldn’t identify/)).toBeVisible();
      expect(read).not.toHaveBeenCalled();
    },
  );

  it.each([
    { user_id: "other" }, { price_pence: 10 }, { product: "chart_atelier" }, { stripe_session_id: "cs_live_other" },
    { paid_at: "invalid" }, { stripe_payment_intent_id: null }, { status: "simulated" },
    { partial: true }, { ok: false }, { error: "offline" },
  ])("withholds confirmation for a mismatched receipt %#", async change => {
    read.mockResolvedValue([{ ...receipt, ...change }]);
    open();
    await screen.findByRole("alert");
    expect(screen.queryByText("Payment confirmed")).toBeNull();
  });

  it("withholds a stale receipt and allows a retry for the original account", async () => {
    base44.auth.me.mockResolvedValueOnce({ id: owner }).mockResolvedValueOnce({ id: "other" });
    open();
    await screen.findByRole("alert");
    expect(screen.queryByText("Payment confirmed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText("Payment confirmed");
  });

  it("does not confirm a missing or duplicate receipt", async () => {
    read.mockResolvedValueOnce([]).mockResolvedValueOnce([receipt, receipt]);
    open();
    await screen.findByText("No matching receipt yet");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Payment confirmed")).toBeNull();
  });
});

describe("Checkout handoff", () => {
  it("uses a local simulated route and ignores a foreign thank-you URL", async () => {
    base44.functions.invoke.mockResolvedValue({ data: { simulated: true, purchase_id: simulated.id,
      thank_you_url: "https://example.invalid/redirect" } });
    expect(await openOneShotCheckout(owner, "year_ahead", () => true)).toBe("/OneShotThankYou" + simulatedQuery);
  });

  it("only allows an exact HTTPS checkout host", () => {
    expect(trustedCheckoutUrl("https://checkout.stripe.com/c/pay/test")).toBe("https://checkout.stripe.com/c/pay/test");
    expect(trustedCheckoutUrl("https://checkout.stripe.com.example.invalid/pay")).toBeNull();
    expect(trustedCheckoutUrl("javascript:alert(1)")).toBeNull();
  });

  it("prevents duplicate clicks and reports an unconfirmed checkout without leaving the shelf", async () => {
    base44.functions.invoke.mockResolvedValue({ data: { simulated: true, purchase_id: null } });
    render(<PaidShelf userId={owner} />);
    fireEvent.click(screen.getByRole("button", { name: /Get my Year Ahead/ }));
    fireEvent.click(screen.getByRole("button", { name: /Read my chart/ }));
    await screen.findByRole("alert");
    expect(base44.functions.invoke).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: /Read my chart/ })).toBeEnabled());
  });
});
