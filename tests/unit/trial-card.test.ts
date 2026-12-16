import { afterEach, describe, expect, it, vi } from "vitest";
import { checkoutUrl, createTrialInstrument, verifyTrialInstrument, type SafepayConfig } from "@/features/console/safepay";

vi.mock("server-only", () => ({}));
const config: SafepayConfig = { apiKey: "test-key", secretKey: "test-secret", webhookSecret: null, ingestSecret: null };
const customer = "cus_customer-12345", tracker = "track_trial-12345", method = "pm_savedcard-12345";
const completed = { token: tracker, environment: "sandbox", mode: "instrument", customer: { token: customer }, state: "TRACKER_ENDED", purchase_totals: { quote_amount: { currency: "PKR", amount: 0 } } };
const response = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
afterEach(() => vi.unstubAllGlobals());

describe("Safepay free trial card verification", () => {
  it("requests zero amount account verification in instrument mode, with the shopper attached", async () => {
    const fetch = vi.fn().mockResolvedValue(response({ tracker: { token: tracker, environment: "sandbox", mode: "instrument" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await createTrialInstrument(config, customer, "organization-id")).toBe(tracker);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).toMatchObject({ user: customer, mode: "instrument", currency: "PKR", is_account_verification: true, include_fees: false });
    expect(body).not.toHaveProperty("amount");
    const url = new URL(checkoutUrl({ tracker, customer, tbt: "test", redirectUrl: "https://zyro.example/return", cancelUrl: "https://zyro.example/cancel" }));
    expect(url.hostname).toBe("sandbox.api.getsafepay.com");
    expect(url.searchParams.get("user_id")).toBe(customer);
  });

  it("requires authoritative completion and a reusable payment method in the matching wallet", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response(completed)).mockResolvedValueOnce(response({ wallet: [{ token: method, customer, is_deleted: false, kind: 1 }] }));
    vi.stubGlobal("fetch", fetch);
    expect(await verifyTrialInstrument(config, tracker, customer)).toEqual({ status: "verified", method });
    expect(fetch.mock.calls[1][0]).toContain(`/user/customers/v1/${customer}/wallet/`);
  });

  it.each([
    { ...completed, state: "TRACKER_STARTED" },
    { ...completed, customer: { token: "cus_someone-else" } },
    { ...completed, environment: "production" },
    { ...completed, mode: "payment" },
    { ...completed, purchase_totals: { quote_amount: { currency: "PKR", amount: 500 } } },
    { ...completed, charge: { amount: { currency: "PKR", amount: 500 } } },
  ])("does not accept pending, mismatched or charged sessions", async (data) => {
    const fetch = vi.fn().mockResolvedValue(response(data));
    vi.stubGlobal("fetch", fetch);
    expect((await verifyTrialInstrument(config, tracker, customer)).status).not.toBe("verified");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not activate without a saved card", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(completed)).mockResolvedValueOnce(response({ wallet: [] })));
    expect(await verifyTrialInstrument(config, tracker, customer)).toEqual({ status: "pending" });
  });
});
