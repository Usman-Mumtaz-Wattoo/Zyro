import { InvoiceDetailPage } from "@/features/console/pages/invoices";
export const metadata = { title: "Invoice" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <InvoiceDetailPage id={(await params).id} sp={await searchParams}/>;
}
