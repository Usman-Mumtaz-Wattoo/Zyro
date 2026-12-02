import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyWebhook } from "../../src/features/console/webhook-signature.ts";

const secret = "whsec_test_shared_secret";
const body = JSON.stringify({ token: "evt_1", type: "payment.succeeded", data: { tracker: { token: "track_1234abcd-5678" } } });
const sign = (payload: string, key = secret) => createHmac("sha512", key).update(payload).digest("hex");

test("accepts a hex HMAC-SHA512 of the exact raw body (case-insensitive hex)", () => {
  assert.equal(verifyWebhook(body, sign(body), secret), true);
  assert.equal(verifyWebhook(body, sign(body).toUpperCase(), secret), true);
});
test("rejects a signature over only the data field, a changed body, the wrong secret and empty inputs", () => {
  assert.equal(verifyWebhook(body, sign(JSON.stringify(JSON.parse(body).data)), secret), false);
  assert.equal(verifyWebhook(body + " ", sign(body), secret), false);
  assert.equal(verifyWebhook(body, sign(body, "other"), secret), false);
  assert.equal(verifyWebhook(body, sign(body), ""), false);
  assert.equal(verifyWebhook(body, null, secret), false);
  assert.equal(verifyWebhook(body, "abc", secret), false);
});
