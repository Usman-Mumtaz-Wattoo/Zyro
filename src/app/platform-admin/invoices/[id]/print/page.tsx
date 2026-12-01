import { InvoicePrintPage } from "@/features/console/pages/invoices";
import { PrintButton } from "@/features/console/client";
import s from "@/features/console/console.module.css";
export const metadata = { title: "Print invoice" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <div style={{ maxWidth: 860, margin: "0 auto", display: "grid", gap: 16 }}>
    <div className={`${s.between} ${s.noPrint}`}><span className={s.muted}>Use your browser&apos;s “Save as PDF” destination to download.</span><PrintButton/></div>
    <InvoicePrintPage id={(await params).id}/>
  </div>;
}
