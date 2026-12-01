import { BusinessesPage } from "@/features/console/pages/businesses";
export const metadata = { title: "Businesses" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <BusinessesPage sp={await searchParams}/>;
}
