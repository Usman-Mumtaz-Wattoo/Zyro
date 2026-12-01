import { RevenuePage } from "@/features/console/pages/revenue";
export const metadata = { title: "Revenue Analytics" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <RevenuePage sp={await searchParams}/>;
}
