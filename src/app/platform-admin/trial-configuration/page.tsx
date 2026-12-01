import { TrialsPage } from "@/features/console/pages/trials";
import { serverNow } from "@/features/console/data";
export const metadata = { title: "Trial Configuration" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <TrialsPage sp={await searchParams} now={serverNow()}/>;
}
