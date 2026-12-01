import { signOut } from "@/features/auth/actions";

export const metadata = { title: "Sign out", robots: { index: false, follow: false } };

export default function LogoutPage() {
  return (
    <main className="mx-auto max-w-lg space-y-6 px-6 py-16">
      <h1 className="text-3xl font-semibold">Sign-out could not be confirmed</h1>
      <p>Your sessions may still be active. Check your connection and try again.</p>
      <form action={signOut}>
        <button className="button" type="submit">Retry sign out</button>
      </form>
    </main>
  );
}
