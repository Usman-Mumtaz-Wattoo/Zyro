import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifies X-SFPY-SIGNATURE: hex HMAC-SHA512 of the exact raw body, keyed with the endpoint shared secret. */
export function verifyWebhook(rawBody: string, signature: string | null, secret: string) {
  if (!secret || !signature || !/^[0-9a-f]{128}$/i.test(signature.trim())) return false;
  const received = Buffer.from(signature.trim().toLowerCase(), "hex");
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest();
  return expected.length === received.length && timingSafeEqual(expected, received);
}
