import "server-only";

const FBR_REFERENCE_API = "https://gw.fbr.gov.pk/pdi/v1/provinces";

export type FbrConnectionResult = { ok: true; message: string } | { ok: false; message: string };

/** Authenticated, read-only check against FBR's documented province reference API.
 * This does not submit or validate an invoice and never follows redirects.
 */
export async function testFbrConnection(token: string): Promise<FbrConnectionResult> {
  try {
    const response = await fetch(FBR_REFERENCE_API, {
      method: "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 401 || response.status === 403) return { ok: false, message: "FBR rejected this token. Check its environment and value." };
    if (!response.ok) return { ok: false, message: `FBR reference API returned HTTP ${response.status}. Try again later.` };
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return { ok: false, message: "FBR returned an unexpected reference response." };
    return { ok: true, message: "FBR authenticated read-only reference request succeeded. No invoice was sent." };
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") return { ok: false, message: "FBR reference request timed out." };
    return { ok: false, message: "FBR could not be reached or returned an invalid response." };
  }
}
