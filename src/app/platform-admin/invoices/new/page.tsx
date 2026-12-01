import { NewInvoicePage } from "@/features/console/pages/invoices";
export const metadata = { title: "New invoice" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <NewInvoicePage sp={await searchParams}/>;
}
