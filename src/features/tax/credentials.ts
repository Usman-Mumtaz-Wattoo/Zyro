import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey(): Buffer {
  const encoded = process.env.TAX_CREDENTIALS_ENCRYPTION_KEY;
  if (!encoded) throw new Error("Tax credential encryption is not configured on the server.");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("Tax credential encryption key must be 32 bytes encoded as base64.");
  return key;
}

export function encryptTaxCredential(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptTaxCredential(value: string): string {
  const [version, encodedIv, encodedTag, encodedBody, extra] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedBody || extra !== undefined) throw new Error("Stored tax credential is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encodedBody, "base64url")), decipher.final()]).toString("utf8");
}
