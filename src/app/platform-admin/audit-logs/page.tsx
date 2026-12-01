import { AuditPage } from "@/features/console/pages/audit";
export const metadata = { title: "Audit Logs" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AuditPage sp={await searchParams}/>;
}
