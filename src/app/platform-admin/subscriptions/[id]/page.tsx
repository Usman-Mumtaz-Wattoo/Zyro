import { BusinessDetailPage } from "@/features/console/pages/businesses";
export const metadata = { title: "Subscription" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <BusinessDetailPage id={(await params).id} sp={await searchParams} basePath="/platform-admin/subscriptions"/>;
}
