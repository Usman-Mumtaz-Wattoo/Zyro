import { UsersPage } from "@/features/console/pages/users";
export const metadata = { title: "Users" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <UsersPage sp={await searchParams}/>;
}
