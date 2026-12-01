import { SettingsPage } from "@/features/console/pages/settings";
export const metadata = { title: "Settings" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <SettingsPage sp={await searchParams}/>;
}
