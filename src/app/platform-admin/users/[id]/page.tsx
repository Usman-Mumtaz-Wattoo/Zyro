import { UserDetailPage } from "@/features/console/pages/users";
export const metadata = { title: "User" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <UserDetailPage id={(await params).id} sp={await searchParams}/>;
}
