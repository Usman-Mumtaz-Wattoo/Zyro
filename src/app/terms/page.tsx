import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, LegalDoc, type LegalSection } from "@/features/site/legal-doc";
import { company } from "@/features/site/company";

export const metadata: Metadata = {
  title: "Terms of service · ZYRO",
  description: "The terms that apply when a business uses the ZYRO point of sale platform.",
};

const sections: LegalSection[] = [
  { id: "agreement", title: "Agreement to these terms", body: <>
    <p>These terms form an agreement between {company.name} (&ldquo;ZYRO&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) and the business that registers for ZYRO (&ldquo;you&rdquo;, &ldquo;the customer&rdquo;). By creating an account, starting a trial or using the service, you agree to these terms, our <Link href="/privacy">privacy policy</Link> and our <Link href="/refund-policy">refund and cancellation policy</Link>.</p>
    <p>The person who registers confirms they are at least 18 years old and authorised to accept these terms for the business.</p>
  </> },
  { id: "service", title: "The service", body: <>
    <p>ZYRO is a cloud point of sale platform that includes checkout, inventory, purchasing, branches, team access, tax settings and reporting. Available features and limits (such as the number of branches or staff) depend on your plan, as described on our pricing section at the time you subscribe.</p>
    <p>We continually improve ZYRO and may add, change or remove features. We will not materially reduce the core functionality of a plan you have paid for during the paid period.</p>
  </> },
  { id: "accounts", title: "Accounts and security", body: <>
    <ul>
      <li>You must give accurate registration information and keep it up to date.</li>
      <li>You are responsible for everything done through your account, including by staff you invite, and for assigning appropriate roles and branch access.</li>
      <li>Keep passwords confidential. Tell us promptly if you suspect unauthorised access.</li>
      <li>One subscription covers one business. Accounts may not be shared between separate businesses or resold.</li>
    </ul>
  </> },
  { id: "trial-billing", title: "Trials, plans and payment", body: <>
    <ul>
      <li><b>Free trial:</b> the Starter plan includes a free trial for the period shown at sign-up (currently 14 days), starting when Safepay confirms a Rs. 0 card verification. Trials are limited to one per business. There is no permanent free plan.</li>
      <li><b>Fees:</b> plans are priced in Pakistani rupees (PKR) for a monthly or yearly period, as shown when you subscribe. Prices include or exclude taxes as stated on the invoice.</li>
      <li><b>No automatic charges:</b> we do not charge you automatically. A subscription period begins once your payment is confirmed. If a renewal is not paid by the end of the period, paid features are paused until payment is confirmed.</li>
      <li><b>Payment methods:</b> we currently accept bank transfer and other methods confirmed by our team. Online card payments will be offered through our payment provider when available.</li>
      <li><b>Price changes:</b> we may change prices for future periods with at least 30 days&rsquo; notice. Changes never apply to a period you have already paid for.</li>
    </ul>
  </> },
  { id: "acceptable-use", title: "Acceptable use", body: <>
    <p>You agree not to:</p>
    <ul>
      <li>use ZYRO for any unlawful purpose, including recording or selling prohibited goods, tax evasion or fraud;</li>
      <li>try to access another business&rsquo;s data, probe or break our security, or bypass plan limits;</li>
      <li>upload malicious code, or overload or disrupt the service;</li>
      <li>copy, resell or reverse engineer the service, except where the law allows it;</li>
      <li>use ZYRO to send spam or to store information you have no right to hold.</li>
    </ul>
    <p>We may suspend access that breaks these rules or puts the service or other customers at risk. Where reasonable, we will tell you first and give you a chance to fix the problem.</p>
  </> },
  { id: "your-data", title: "Your data", body: <>
    <p>You own the business records you put into ZYRO. You give us permission to host, process and back up that data only as needed to provide, secure and support the service, as described in our <Link href="/privacy">privacy policy</Link>.</p>
    <p>You are responsible for the accuracy and legality of the data you enter, including any personal information about your customers and staff. You can request an export of your data while your account is active and for a reasonable period after it ends.</p>
  </> },
  { id: "tax", title: "Tax and compliance", body: <>
    <p>ZYRO provides tools to configure FBR and PRA tax settings and to produce invoices. You remain solely responsible for your tax registration, for choosing correct rates and settings, for filing returns and for meeting all legal obligations of your business. ZYRO does not provide tax, legal or accounting advice; please consult a qualified adviser.</p>
  </> },
  { id: "availability", title: "Availability and support", body: <>
    <p>We work hard to keep ZYRO available and secure, but the service depends on the internet and third-party providers and may occasionally be interrupted for maintenance, upgrades or reasons outside our control. We will try to schedule planned maintenance at quiet hours and to give notice where practical.</p>
    <p>Support is available by email, phone and WhatsApp during working hours.</p>
  </> },
  { id: "ip", title: "Intellectual property", body: <>
    <p>ZYRO, its software, design, logo and content belong to {company.name} and its licensors. These terms give you a limited, non-exclusive, non-transferable right to use the service during your subscription. Feedback you send us may be used to improve ZYRO without obligation to you.</p>
  </> },
  { id: "liability", title: "Disclaimers and limitation of liability", body: <>
    <p>Except as expressly stated in these terms, ZYRO is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the maximum extent permitted by law, we are not liable for indirect or consequential losses, such as lost profits, lost sales or business interruption, or for losses caused by incorrect data entered by you, your staff&rsquo;s actions, or events outside our reasonable control.</p>
    <p>To the extent permitted by law, our total liability for any claim relating to the service is limited to the fees you paid us for the service in the three months before the event giving rise to the claim. Nothing in these terms limits liability that cannot be limited by law.</p>
  </> },
  { id: "termination", title: "Cancellation and termination", body: <>
    <p>You may cancel at any time as described in our <Link href="/refund-policy">refund and cancellation policy</Link>. We may end or suspend the service for serious or repeated breach of these terms, non-payment, or where required by law. After the account ends, we will keep your data for a reasonable period for export and then delete it, as set out in the privacy policy.</p>
  </> },
  { id: "law", title: "Governing law and disputes", body: <>
    <p>These terms are governed by the laws of {company.country}. We encourage you to contact us first so we can try to resolve any concern informally. If a dispute cannot be resolved within 30 days, it may be brought before the competent courts of {company.country}.</p>
  </> },
  { id: "changes", title: "Changes to these terms", body: <>
    <p>We may update these terms from time to time. We will post the updated version here with a new effective date and notify account owners of material changes at least 14 days before they take effect. Continuing to use ZYRO after that date means you accept the updated terms.</p>
  </> },
  { id: "contact", title: "Contact", body: <ContactLine /> },
];

export default function TermsPage() {
  return <LegalDoc kicker="Legal" title="Terms of" accent="service." lede="The agreement between ZYRO and the businesses that run on it, written to be read, not just accepted."
    summary={<>Use ZYRO lawfully and keep your account secure. You own your data. Starter comes with a free trial, plans are priced in PKR, and we never charge you automatically. You stay responsible for your own tax filings.</>}
    sections={sections} />;
}
