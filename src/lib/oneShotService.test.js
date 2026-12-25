// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

const product = "year_ahead";
const owner = "account";
const pending = {
  id: "receipt", user_id: owner, product, stripe_session_id: "cs_test_fixture",
  status: "pending_payment", price_pence: 1900,
};
const session = {
  id: pending.stripe_session_id, mode: "payment", payment_status: "paid",
  currency: "gbp", amount_total: 1900, payment_intent: "pi_fixture",
  metadata: { user_id: owner, product, kind: "one_shot" },
};

function handler(name, { event, rows = [], prices = false } = {}) {
  const source = readFileSync("base44/functions/" + name + "/entry.ts", "utf8")
    .replace(/^import .*;\r?\n/gm, "");
  const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
  const purchases = {
    filter: vi.fn().mockResolvedValue(rows),
    update: vi.fn(async (id, changes) => ({ ...rows[0], id, ...changes })),
    create: vi.fn(async data => ({ id: "created", ...data })),
  };
  const invoke = vi.fn();
  const checkout = vi.fn().mockResolvedValue({ id: session.id, url: "https://checkout.stripe.com/c/pay/fixture" });
  let run;
  runInNewContext(code, {
    createClientFromRequest: () => ({
      auth: { me: async () => ({ id: owner }) },
      asServiceRole: { entities: { OneShotPurchases: purchases }, functions: { invoke } },
    }),
    Stripe: class {
      checkout = { sessions: { create: checkout } };
      webhooks = { constructEventAsync: async () => event };
    },
    Deno: {
      serve: callback => { run = callback; },
      env: { get: key => key.endsWith("PRICE_ID") && !prices ? undefined : "fixture" },
    },
    Response, setTimeout, clearTimeout,
  });
  const request = (body = { product, user_id: owner }) => run(new Request("https://example.invalid", {
    method: "POST", headers: { origin: "https://example.invalid" }, body: JSON.stringify(body),
  }));
  return { purchases, request, checkout, invoke };
}

describe("One-shot checkout service", () => {
  it("distinguishes verified interest from a payment", async () => {
    const h = handler("createOneShotCheckout");
    expect(await (await h.request()).json()).toMatchObject({
      simulated: true, purchase_id: "created",
      thank_you_url: "https://femwells.com/OneShotThankYou?product=year_ahead&simulated=1&purchase_id=created",
    });
    expect(h.checkout).not.toHaveBeenCalled();
  });

  it("rejects another account before creating an interest or checkout row", async () => {
    const h = handler("createOneShotCheckout");
    expect((await h.request({ user_id: "foreign", product })).status).toBe(403);
    expect(h.purchases.create).not.toHaveBeenCalled();
  });

  it("returns a verified pending checkout with a working cancel route", async () => {
    const h = handler("createOneShotCheckout", { prices: true });
    expect(await (await h.request()).json()).toMatchObject({ simulated: false, purchase_id: "created" });
    expect(h.checkout).toHaveBeenCalledWith(expect.objectContaining({ cancel_url: "https://femwells.com/Lifestyle?section=sky" }));
    expect(h.purchases.create).toHaveBeenCalledWith(expect.objectContaining({ status: "pending_payment" }));
  });

  it("withholds checkout if the pending receipt is unconfirmed", async () => {
    const h = handler("createOneShotCheckout", { prices: true });
    h.purchases.create.mockResolvedValue({ ...pending, partial: true });
    expect((await h.request()).status).toBe(503);
  });
});

describe("One-shot payment events", () => {
  const webhook = (row, changes = {}, type = "checkout.session.completed") =>
    handler("stripeWebhook", { rows: row, event: { type, data: { object: { ...session, ...changes } } } });

  it.each([{ payment_status: "unpaid" }, { amount_total: 100 }, { currency: "usd" }, { payment_intent: null }])(
    "keeps the purchase pending without matching paid details %j", async changes => {
      const h = webhook([pending], changes);
      expect((await h.request()).status).toBe(200);
      expect(h.purchases.update).not.toHaveBeenCalled();
      expect(h.purchases.create).not.toHaveBeenCalled();
      expect(h.invoke).not.toHaveBeenCalled();
    });

  it.each(["checkout.session.completed", "checkout.session.async_payment_succeeded"])(
    "records the owned receipt on %s without starting unrelated tasks", async type => {
      const h = webhook([pending], {}, type);
      expect((await h.request()).status).toBe(200);
      expect(h.purchases.update).toHaveBeenCalledWith(pending.id, expect.objectContaining({
        status: "paid", stripe_payment_intent_id: session.payment_intent,
      }));
      expect(h.invoke).not.toHaveBeenCalled();
    });

  it("does not repeat a completed receipt", async () => {
    const h = webhook([{ ...pending, status: "paid", paid_at: "2026-12-25", stripe_payment_intent_id: session.payment_intent }]);
    expect((await h.request()).status).toBe(200);
    expect(h.purchases.update).not.toHaveBeenCalled();
  });

  it.each([[{ ...pending, user_id: "foreign" }], [pending, pending], null])(
    "does not create or overwrite a receipt on a mismatched or unreliable read", async (...rows) => {
      const h = webhook(rows[0] === null ? null : rows);
      expect((await h.request()).status).toBe(503);
      expect(h.purchases.create).not.toHaveBeenCalled();
      expect(h.purchases.update).not.toHaveBeenCalled();
    });
});
