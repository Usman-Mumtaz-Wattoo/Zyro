import { InvoicesPage } from "@/features/console/pages/invoices";
export const metadata = { title: "Invoices" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <InvoicesPage sp={await searchParams}/>;
}
