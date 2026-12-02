import { redirect } from "next/navigation";

// Billing moved to its own sidebar page. Kept so old links and bookmarks still work.
export default function LegacySubscriptionPage() { redirect("/workspace/billing"); }
