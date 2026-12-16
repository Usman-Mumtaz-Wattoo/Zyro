import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, LegalDoc, type LegalSection } from "@/features/site/legal-doc";
import { company } from "@/features/site/company";

export const metadata: Metadata = {
  title: "Privacy policy · ZYRO",
  description: "How ZYRO collects, uses, shares and protects personal and business information.",
};

const sections: LegalSection[] = [
  { id: "who-we-are", title: "Who we are", body: <>
    <p>{company.name} (&ldquo;ZYRO&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) provides a cloud point of sale platform for retail businesses in {company.country}. This policy explains what information we collect when you visit our website or use the ZYRO service, why we collect it, and the choices you have.</p>
    <p>It applies to business owners and their staff who use ZYRO (&ldquo;users&rdquo;), and to visitors of our website. By using ZYRO you acknowledge the practices described here.</p>
  </> },
  { id: "two-roles", title: "Your data and your customers' data", body: <>
    <p>ZYRO plays two roles:</p>
    <ul>
      <li><b>For account information</b> (for example the owner&rsquo;s name, email and subscription), we decide how the information is used and are responsible for it under this policy.</li>
      <li><b>For business records you enter</b> (products, stock, sales, receipts and any customer details you record), your business is in control. We store and process that information only on your behalf and on your instructions, to provide the service.</li>
    </ul>
    <p>If you record details about your own customers in ZYRO, you are responsible for having a lawful reason to do so and for telling them how you use their information.</p>
  </> },
  { id: "what-we-collect", title: "Information we collect", body: <>
    <ul>
      <li><b>Account details:</b> name, email address, password (stored only as a secure hash by our authentication provider), and, if you choose Google sign-in, the basic profile Google shares with us (name, email and profile picture).</li>
      <li><b>Business details:</b> business name, branches, tax settings and registration numbers you enter, and subscription plan.</li>
      <li><b>Team details:</b> email addresses, roles and branch access of the staff you invite.</li>
      <li><b>Business records:</b> products, prices, stock movements, purchases, sales, receipts, customers and reports you create while using ZYRO.</li>
      <li><b>Billing records:</b> invoices, payment amounts, payment references, saved payment method references and status. Safepay handles card details directly. ZYRO does not store full card numbers or security codes.</li>
      <li><b>Security and usage information:</b> sign-in times, IP address, browser and device type, and an audit trail of important actions (such as changes to staff access or billing), which we use to keep accounts safe.</li>
      <li><b>Messages you send us</b> by email, phone or WhatsApp.</li>
    </ul>
  </> },
  { id: "how-we-use", title: "How we use information", body: <>
    <ul>
      <li>To create and run your account and provide the features of the service.</li>
      <li>To keep the service secure, verify identity, prevent fraud and investigate misuse.</li>
      <li>To process subscriptions, issue invoices and confirm payments.</li>
      <li>To send service messages such as sign-in links, password resets, invitations, trial and billing notices. These are part of the service and are not marketing.</li>
      <li>To answer your questions and provide support.</li>
      <li>To understand how the service is used in aggregate and improve it.</li>
      <li>To meet legal, tax and accounting obligations.</li>
    </ul>
    <p>We do <b>not</b> sell personal information, and we do not use your business records to advertise to your customers.</p>
  </> },
  { id: "sharing", title: "Who we share information with", body: <>
    <p>We share information only with service providers that help us run ZYRO, under obligations to protect it, and only as much as they need:</p>
    <ul>
      <li><b>Supabase</b>, which hosts our database, file storage and authentication.</li>
      <li><b>Google</b>, if you choose to sign in with your Google account.</li>
      <li><b>Email delivery providers</b> used to send account and service emails.</li>
      <li><b>Safepay</b>, our payment provider, once online card payments are enabled, to process payments securely.</li>
      <li>Our website hosting and infrastructure providers.</li>
    </ul>
    <p>Tax integrations (FBR or PRA) send invoice data to the tax authority only when your business turns them on and configures them.</p>
    <p>We may also disclose information when required by law or a valid order of a competent authority, to protect the rights, safety and property of ZYRO, our users or the public, or as part of a merger or sale of our business, in which case this policy will continue to protect your information.</p>
  </> },
  { id: "storage", title: "Where information is stored", body: <>
    <p>Our service providers may store and process information on servers located outside {company.country}. Where that happens, we rely on providers that apply recognised security standards and contractual protections.</p>
  </> },
  { id: "security", title: "How we protect information", body: <>
    <ul>
      <li>Encrypted connections (HTTPS) between your browser and our servers.</li>
      <li>Database-level separation so that one business can never read another&rsquo;s records.</li>
      <li>Role-based access inside each business, limited to the branches you assign.</li>
      <li>Multi-factor authentication and restricted access for ZYRO platform administrators.</li>
      <li>Audit logs of sensitive administrative actions.</li>
    </ul>
    <p>No system is perfectly secure. Please use a strong password, keep it private and remove staff access promptly when someone leaves. If we become aware of a breach that affects your information, we will notify you without undue delay.</p>
  </> },
  { id: "retention", title: "How long we keep information", body: <>
    <p>We keep account and business records for as long as your account is active. If your subscription ends, we keep your data for a reasonable period so you can return or request an export. After you ask us to close your account, we delete or anonymise your data within a reasonable time, except where we must keep certain records (such as invoices and payment records) to meet legal, tax or accounting requirements, or to resolve disputes.</p>
  </> },
  { id: "your-rights", title: "Your choices and rights", body: <>
    <p>You can ask us to:</p>
    <ul>
      <li>give you a copy of the personal information we hold about you;</li>
      <li>correct information that is wrong or incomplete;</li>
      <li>export your business records;</li>
      <li>delete your account and data, subject to the legal retention needs described above.</li>
    </ul>
    <p>You can update much of your information yourself inside ZYRO. For anything else, contact us and we will respond within a reasonable time. We may need to verify your identity first. If you are a customer of a business that uses ZYRO, please contact that business, since it controls your records.</p>
  </> },
  { id: "cookies", title: "Cookies and local storage", body: <>
    <p>ZYRO uses only the cookies and browser storage needed for the service to work: sign-in session cookies that keep you logged in securely, and a small setting that remembers whether you prefer light or dark mode. We do not use advertising or cross-site tracking cookies. Blocking essential cookies will prevent you from signing in.</p>
  </> },
  { id: "children", title: "Children", body: <>
    <p>ZYRO is a business service intended for adults. We do not knowingly create accounts for children under 18. If you believe a child has given us personal information, contact us and we will delete it.</p>
  </> },
  { id: "changes", title: "Changes to this policy", body: <>
    <p>We may update this policy as the service or the law changes. We will post the new version on this page with a new effective date, and for significant changes we will notify account owners by email or inside ZYRO before they take effect.</p>
  </> },
  { id: "contact", title: "Contact us", body: <>
    <p>For privacy questions or requests, contact the {company.name} team.</p>
    <ContactLine />
    <p>See also our <Link href="/terms">terms of service</Link> and <Link href="/refund-policy">refund and cancellation policy</Link>.</p>
  </> },
];

export default function PrivacyPage() {
  return <LegalDoc kicker="Legal" title="Privacy" accent="policy." lede="Your business data belongs to you. This policy explains plainly what we collect, why, who helps us process it, and how you stay in control."
    summary={<>We collect what we need to run your point of sale and keep it secure. Your business records are yours: we process them on your behalf, we never sell them, and you can ask for an export or deletion at any time.</>}
    sections={sections} />;
}
