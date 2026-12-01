import { SubscriptionsPage } from "@/features/console/pages/subscriptions";
export const metadata = { title: "Subscriptions" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <SubscriptionsPage sp={await searchParams}/>;
}
