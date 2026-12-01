/** Parse a rupee amount typed by a person ("2500", "2,500.5") into minor units with string math only. */
export function parseRupeesToMinor(raw: string): bigint | null {
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(raw.trim().replace(/,/g, ""));
  return m ? BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0") : null;
}
