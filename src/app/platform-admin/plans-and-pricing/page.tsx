import { PlansPage } from "@/features/console/pages/plans";
export const metadata = { title: "Plans & Pricing" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <PlansPage sp={await searchParams}/>;
}
