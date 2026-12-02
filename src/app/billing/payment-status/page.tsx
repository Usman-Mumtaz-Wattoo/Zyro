import Link from "next/link";

export const metadata = { title: "Payment status", robots: { index: false, follow: false } };

const copy: Record<string, [string, string]> = {
  confirmed: ["Payment confirmed", "Safepay confirmed this sandbox test payment."],
  failed: ["Payment not completed", "Safepay reports that this payment did not complete. No money was taken."],
  cancelled: ["Payment cancelled", "You left the checkout before paying. Nothing was charged."],
  pending: ["Payment is being confirmed", "We have not received confirmation from Safepay yet. Your plan updates automatically once Safepay confirms; check your Billing page in a minute."],
  unknown: ["Payment status unavailable", "This link did not include a valid payment reference."],
};

export default async function PaymentStatus({ searchParams }: { searchParams: Promise<{ result?: string; invoice?: string; ctx?: string }> }) {
  const { result = "unknown", invoice, ctx } = await searchParams;
  const tenant = ctx === "tenant";
  const [title, body] = copy[result] ?? copy.unknown;
  return <main style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: 24, fontFamily: "Inter, system-ui, sans-serif" }}>
    <section style={{ maxWidth: 440, textAlign: "center", display: "grid", gap: 12 }}>
      <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: ".08em", color: "#a86a06" }}>SAFEPAY SANDBOX · TEST</p>
      <h1 style={{ margin: 0, fontSize: 24 }}>{title}</h1>
      <p style={{ margin: 0, color: "#737987", lineHeight: 1.6 }}>{body}</p>
      {tenant && <Link href="/workspace/billing" style={{ color: "#3446d4", fontWeight: 600 }}>Go to Billing</Link>}
      {!tenant && invoice && /^[0-9a-f-]{36}$/i.test(invoice) && <Link href={`/platform-admin/invoices/${invoice}`} style={{ color: "#3446d4", fontWeight: 600 }}>Return to the invoice</Link>}
    </section>
  </main>;
}
