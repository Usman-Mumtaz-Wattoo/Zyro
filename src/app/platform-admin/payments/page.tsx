import { PaymentsPage } from "@/features/console/pages/payments";
export const metadata = { title: "Payments" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <PaymentsPage sp={await searchParams}/>;
}
