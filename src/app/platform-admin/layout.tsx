import { requireOwner } from "@/features/platform/access";
import { ConsoleShell } from "@/features/console/shell";
import { safepayStatus } from "@/features/console/safepay";

export const metadata = { title: "Control Center", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { client, user } = await requireOwner();
  // Rate-limited server-side (one event per 10 minutes); failures never block the console.
  await client.rpc("platform_record_session_event", { p_event: "admin.session_verified" }).then(() => undefined, () => undefined);
  const sandbox = safepayStatus();
  return <ConsoleShell email={user.email ?? "owner"} userId={user.id} sandbox={sandbox.apiKey && sandbox.secretKey}>{children}</ConsoleShell>;
}
