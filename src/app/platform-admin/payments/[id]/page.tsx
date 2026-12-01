import { PaymentDetailPage } from "@/features/console/pages/payments";
export const metadata = { title: "Payment" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PaymentDetailPage id={(await params).id}/>;
}
