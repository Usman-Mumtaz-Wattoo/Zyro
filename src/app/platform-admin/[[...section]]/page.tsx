import { notFound } from "next/navigation";
import { requireOwner } from "@/features/platform/access";
import { OverviewPage } from "@/features/console/pages/overview";

// Each Control Center section has its own route folder. This optional catch-all
// serves the Overview at /platform-admin and returns 404 for unknown paths.
export default async function ControlCenterRoot({ params, searchParams }: {
  params: Promise<{ section?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const { section = [] } = await params;
  if (section.length) notFound();
  return <OverviewPage sp={await searchParams}/>;
}
