import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, LegalDoc, type LegalSection } from "@/features/site/legal-doc";

export const metadata: Metadata = {
  title: "Refund and cancellation policy · ZYRO",
  description: "How ZYRO trials, cancellations, plan changes and refunds work.",
};

const sections: LegalSection[] = [
  { id: "trial", title: "Free trial", body: <>
    <p>The Starter plan includes a free trial (currently 14 days). No payment is taken during the trial, and nothing is charged when it ends. If you decide not to continue, simply do nothing: subscription features pause at the end of the trial and no refund is needed.</p>
  </> },
  { id: "cancel", title: "Cancelling your subscription", body: <>
    <p>You can cancel at any time by contacting us. Because ZYRO never charges automatically, cancelling means you will not be asked to renew. You keep full access until the end of the period you have already paid for.</p>
    <p>After that, your account is paused rather than deleted, so you can return or request an export. You can also ask us to delete your account and data, as described in the <Link href="/privacy">privacy policy</Link>.</p>
  </> },
  { id: "refunds", title: "When we refund", body: <>
    <p>We want you to be happy with ZYRO. We will refund a payment in these situations:</p>
    <ul>
      <li><b>First payment guarantee:</b> if you ask within 7 days of your first paid period starting, we refund that first payment in full.</li>
      <li><b>Duplicate or mistaken payments:</b> if you paid twice, or paid more than the invoice amount, we refund the extra.</li>
      <li><b>Service failure:</b> if a serious problem on our side prevents you from using ZYRO for an extended period and we cannot fix it, we will offer a refund or credit for the affected time.</li>
    </ul>
  </> },
  { id: "not-refundable", title: "When refunds do not apply", body: <>
    <ul>
      <li>Partially used monthly periods after the first 7 days of your first payment.</li>
      <li>Yearly plans after the first 30 days of the paid year, except as required by law or listed above.</li>
      <li>Periods where access was suspended for breach of our <Link href="/terms">terms of service</Link>.</li>
      <li>Bank or transfer charges made by your own bank.</li>
    </ul>
    <p>For yearly plans cancelled within the first 30 days, we refund the unused months on a pro-rata basis.</p>
  </> },
  { id: "changes", title: "Upgrades and downgrades", body: <>
    <ul>
      <li><b>Upgrade:</b> takes effect once the difference is paid. We credit the unused value of your current plan toward the new one.</li>
      <li><b>Downgrade:</b> takes effect from your next period. Make sure your branches, staff and usage fit the smaller plan&rsquo;s limits before then.</li>
    </ul>
  </> },
  { id: "how", title: "How to request a refund", body: <>
    <p>Contact us with your business name, the email you sign in with, the invoice number and the reason for your request.</p>
    <ContactLine />
    <p>We review requests within 3 working days. Approved refunds are returned to the original payment method or bank account, usually within 7 to 14 working days, depending on your bank.</p>
  </> },
  { id: "rights", title: "Your legal rights", body: <>
    <p>This policy does not affect any rights you have under the laws of Pakistan that cannot be excluded by agreement.</p>
  </> },
];

export default function RefundPolicyPage() {
  return <LegalDoc kicker="Legal" title="Refund &" accent="cancellation." lede="Fair, simple and in plain words: how trials end, how to cancel, and when you get your money back."
    summary={<>No automatic charges, ever. Cancel any time and keep access until your paid period ends. If ZYRO is not right for you, ask within 7 days of your first payment for a full refund.</>}
    sections={sections} />;
}
