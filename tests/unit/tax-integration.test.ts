import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Vitest supports virtual mocks at runtime for Next's server-only marker.
vi.mock("server-only", () => ({}), { virtual: true });
import { decryptTaxCredential, encryptTaxCredential } from "../../src/features/tax/credentials";
import { testFbrConnection } from "../../src/features/tax/integrations/fbr";
import { testPraConnection } from "../../src/features/tax/integrations/pra";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TAX_CREDENTIALS_ENCRYPTION_KEY;
});

describe("tax credential encryption", () => {
  it("round-trips an integration token without storing plaintext", () => {
    process.env.TAX_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const secret = "private-token-value";
    const encrypted = encryptTaxCredential(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(decryptTaxCredential(encrypted)).toBe(secret);
  });

  it("rejects a tampered ciphertext", () => {
    process.env.TAX_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString("base64");
    const encrypted = encryptTaxCredential("private-token-value");
    const parts = encrypted.split("."); const bytes = Buffer.from(parts[3], "base64"); bytes[0] ^= 1; parts[3] = bytes.toString("base64");
    expect(() => decryptTaxCredential(parts.join("."))).toThrow();
  });

  it("requires an explicit 32-byte server key", () => {
    expect(() => encryptTaxCredential("token")).toThrow(/not configured/);
    process.env.TAX_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(16).toString("base64");
    expect(() => encryptTaxCredential("token")).toThrow(/32 bytes/);
  });
});

describe("FBR read-only connection check", () => {
  it("makes an authenticated GET to the official reference endpoint and sends no invoice", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await testFbrConnection("sandbox-token")).toEqual({ ok: true, message: "FBR authenticated read-only reference request succeeded. No invoice was sent." });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe("https://gw.fbr.gov.pk/pdi/v1/provinces");
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "GET", redirect: "error", headers: { authorization: "Bearer sandbox-token" } });
  });

  it("does not report success for a rejected token", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    expect(await testFbrConnection("bad-token")).toMatchObject({ ok: false, message: expect.stringContaining("rejected") });
  });

  it("does not report success for a malformed reference response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    expect(await testFbrConnection("token")).toMatchObject({ ok: false, message: expect.stringContaining("unexpected") });
  });
});

describe("PRA connector readiness", () => {
  it("never claims connection without a supported approved adapter", () => {
    expect(testPraConnection()).toMatchObject({ ok: false, status: "configuration_required" });
  });
});

