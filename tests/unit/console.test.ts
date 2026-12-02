import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireOwner, rpc, revalidatePath } = vi.hoisted(() => ({ requireOwner: vi.fn(), rpc: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/features/platform/access", () => ({ requireOwner }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/features/auth/actions", () => ({ signOut: vi.fn() }));

import { minorToMajorInput, money, parseMajor, toneFor } from "../../src/features/console/format";
import { parseSection } from "../../src/features/console/settings-schema";
import { toCsv } from "../../src/features/console/export";
import { checkoutUrl, trackerFromWebhook, verifyWebhook } from "../../src/features/console/safepay";
import { resolveRange } from "../../src/features/console/range";
import { consoleAction } from "../../src/features/console/actions";

const initial = { ok: false, message: null, error: null, data: null, at: 0 };
const form = (entries: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(entries)) f.set(k, v); return f; };
const org = "aabbccdd-1234-4567-890a-123456789abc";

describe("money helpers", () => {
  it("parses major units without floating point", () => {
    expect(parseMajor("2,500.5")).toBe(250050n);
    expect(parseMajor("0.29")).toBe(29n);
    expect(parseMajor("12")).toBe(1200n);
    expect(parseMajor("1.234")).toBeNull();
    expect(parseMajor("-5")).toBeNull();
    expect(parseMajor("abc")).toBeNull();
  });
  it("round-trips minor units for form defaults", () => {
    expect(minorToMajorInput(250050)).toBe("2500.50");
    expect(minorToMajorInput(5)).toBe("0.05");
    expect(minorToMajorInput(null)).toBe("");
  });
  it("formats currency codes explicitly and maps status tones", () => {
    expect(money(123456, "PKR")).toContain("1,234.56");
    expect(money(null)).toBe("—");
    expect(toneFor("PAST_DUE")).toBe("orange");
    expect(toneFor("UNKNOWN_STATUS")).toBe("gray");
  });
});

describe("settings schema", () => {
  it("keeps only whitelisted, typed values", () => {
    const parsed = parseSection("billing", form({ grace_days: "7", proration: "on", invoice_prefix: "zy1", supported_currencies: "pkr, usd, PKR", smtp_password: "nope" }));
    expect(parsed).toEqual({ value: expect.objectContaining({ grace_days: 7, proration: true, invoice_prefix: "ZY1", supported_currencies: ["PKR", "USD"] }) });
    expect("value" in parsed && "smtp_password" in parsed.value).toBe(false);
  });
  it("treats an unchecked box as false and validates ranges and formats", () => {
    expect(parseSection("operations", form({}))).toEqual({ value: { maintenance_mode: false, registrations_enabled: false } });
    expect(parseSection("billing", form({ grace_days: "999" }))).toEqual({ error: expect.stringContaining("Grace period") });
    expect(parseSection("general", form({ support_email: "not-an-email" }))).toEqual({ error: expect.stringContaining("valid email") });
    expect(parseSection("legal", form({ terms_url: "http://insecure.example" }))).toEqual({ error: expect.stringContaining("https://") });
    expect(parseSection("nope", form({}))).toEqual({ error: "Unknown settings section." });
  });
});

describe("CSV export", () => {
  it("escapes quotes and neutralises spreadsheet formulas", () => {
    const csv = toCsv([["Name", r => r.name], ["Note", r => r.note]], [{ name: "=HYPERLINK(\"x\")", note: "a,b" }, { name: "+1", note: 'say "hi"' }]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"a,b"`);
    expect(csv).toContain(`'+1`);
    expect(csv).toContain(`"say ""hi"""`);
  });
});

describe("Safepay sandbox helpers", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ type: "payment.succeeded", data: { tracker: { token: "track_1234abcd-5678" }, state: "PAID" } });
  it("accepts only a hex HMAC-SHA512 over the exact raw body", () => {
    const raw = createHmac("sha512", secret).update(body).digest("hex");
    const data = createHmac("sha512", secret).update(JSON.stringify(JSON.parse(body).data)).digest("hex");
    expect(verifyWebhook(body, raw, secret)).toBe(true);
    expect(verifyWebhook(body, raw.toUpperCase(), secret)).toBe(true);
    expect(verifyWebhook(body, data, secret)).toBe(false);
    expect(verifyWebhook(body + " ", raw, secret)).toBe(false);
    expect(verifyWebhook(body, raw, "")).toBe(false);
  });
  it("rejects missing, malformed and forged signatures", () => {
    expect(verifyWebhook(body, null, secret)).toBe(false);
    expect(verifyWebhook(body, "abc", secret)).toBe(false);
    expect(verifyWebhook(body, createHmac("sha512", "other").update(body).digest("hex"), secret)).toBe(false);
  });
  it("extracts the tracker and builds a sandbox-only checkout URL", () => {
    expect(trackerFromWebhook(JSON.parse(body)).tracker).toBe("track_1234abcd-5678");
    expect(trackerFromWebhook({ data: { tracker: "javascript:alert(1)" } }).tracker).toBeNull();
    const url = new URL(checkoutUrl({ tracker: "track_1234abcd-5678", tbt: "tbt-token-value", redirectUrl: "https://zyro.test/r", cancelUrl: "https://zyro.test/c" }));
    expect(url.origin).toBe("https://sandbox.api.getsafepay.com");
    expect(url.searchParams.get("environment")).toBe("sandbox");
  });
});

describe("date ranges", () => {
  it("chooses bucket sizes and clamps custom ranges", () => {
    expect(resolveRange({ range: "7d" }).bucket).toBe("day");
    expect(resolveRange({ range: "90d" }).bucket).toBe("week");
    expect(resolveRange({ range: "12m" }).bucket).toBe("month");
    const custom = resolveRange({ range: "custom", from: "2020-01-01", to: "2026-01-01" });
    expect(custom.days).toBeLessThanOrEqual(1096);
    expect(resolveRange({ range: "custom", from: "2026-02-10", to: "2026-01-01" }).from < "2026-01-01").toBe(true);
  });
});

describe("console actions", () => {
  beforeEach(() => { vi.clearAllMocks(); requireOwner.mockResolvedValue({ client: { rpc, auth: {} }, user: { id: org } }); });

  it("rejects unknown intents before touching the database", async () => {
    expect(await consoleAction(initial, form({ intent: "drop.everything" }))).toMatchObject({ ok: false, error: "Unknown action." });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("requires a reason for suspension and passes typed confirmation to the server", async () => {
    expect(await consoleAction(initial, form({ intent: "business.status", id: org, status: "SUSPENDED", reason: "", confirm: "" }))).toMatchObject({ ok: false });
    rpc.mockResolvedValue({ data: null, error: null });
    const ok = await consoleAction(initial, form({ intent: "business.status", id: org, status: "SUSPENDED", reason: "Chargeback fraud", confirm: "Alpha" }));
    expect(ok).toMatchObject({ ok: true });
    expect(rpc).toHaveBeenCalledWith("platform_set_business_status", { p_org: org, p_status: "SUSPENDED", p_reason: "Chargeback fraud", p_confirm_name: "Alpha" });
    expect(revalidatePath).toHaveBeenCalled();
  });
  it("shows ZYRO validation messages but hides unexpected database errors", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "22023", message: "Type the business name to confirm" } });
    expect(await consoleAction(initial, form({ intent: "business.status", id: org, status: "ARCHIVED", reason: "Closed down", confirm: "x" }))).toMatchObject({ error: "Type the business name to confirm" });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "internal detail: relation private.secret" } });
    const hidden = await consoleAction(initial, form({ intent: "business.status", id: org, status: "ARCHIVED", reason: "Closed down", confirm: "x" }));
    expect(hidden.error).not.toContain("private");
  });
  it("requires CONFIRM for sensitive settings and never sends secrets", async () => {
    expect(await consoleAction(initial, form({ intent: "settings.save", section: "operations", maintenance_mode: "on" }))).toMatchObject({ ok: false, error: expect.stringContaining("CONFIRM") });
    rpc.mockResolvedValue({ data: null, error: null });
    await consoleAction(initial, form({ intent: "settings.save", section: "email", sender_name: "ZYRO", smtp_password: "secret" }));
    expect(JSON.stringify(rpc.mock.calls)).not.toContain("secret");
  });
  it("requires explicit verification before recording an offline payment", async () => {
    const result = await consoleAction(initial, form({ intent: "invoice.offline_payment", id: org, amount: "100.00", method: "BANK_TRANSFER", reference: "HBL-123", received_at: "2026-11-30", confirm: "ZY-2026-000001" }));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("verified") });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("refuses sandbox checkout when the gateway is not configured", async () => {
    delete process.env.SAFEPAY_SANDBOX_API_KEY; delete process.env.SAFEPAY_SANDBOX_SECRET_KEY;
    expect(await consoleAction(initial, form({ intent: "invoice.sandbox_checkout", id: org }))).toMatchObject({ ok: false, error: expect.stringContaining("SAFEPAY_SANDBOX") });
  });
  it("refuses live Safepay configuration outright", async () => {
    process.env.SAFEPAY_ENVIRONMENT = "production"; process.env.SAFEPAY_SANDBOX_API_KEY = "k"; process.env.SAFEPAY_SANDBOX_SECRET_KEY = "s";
    expect(await consoleAction(initial, form({ intent: "invoice.sandbox_checkout", id: org }))).toMatchObject({ ok: false, error: expect.stringContaining("Live collection is disabled") });
    delete process.env.SAFEPAY_ENVIRONMENT;
  });
});
