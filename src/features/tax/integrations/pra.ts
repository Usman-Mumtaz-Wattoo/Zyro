export type PraConnectionResult = { ok: false; status: "configuration_required"; message: string };

/** PRA eIMS currently exposes an installer/user-guide workflow, not a documented
 * universal REST health endpoint. Never probe a tenant-provided URL or claim success.
 */
export function testPraConnection(): PraConnectionResult {
  return {
    ok: false,
    status: "configuration_required",
    message: "PRA eIMS requires its approved fiscal component/adapter. No universal REST health endpoint is published, so this connection cannot be verified yet.",
  };
}
