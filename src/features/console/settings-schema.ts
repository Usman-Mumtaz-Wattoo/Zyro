// Whitelisted, typed platform settings. The same schema renders the forms and
// validates submissions on the server; anything not listed here is discarded.
export type SettingField =
  | { key: string; label: string; type: "text" | "email" | "url" | "textarea"; help?: string; max?: number; placeholder?: string }
  | { key: string; label: string; type: "number"; help?: string; min: number; max: number; suffix?: string }
  | { key: string; label: string; type: "boolean"; help?: string }
  | { key: string; label: string; type: "select"; options: { value: string; label: string }[]; help?: string }
  | { key: string; label: string; type: "list"; help?: string; pattern?: string };

export type SettingSection = { id: string; title: string; description: string; fields: SettingField[]; warning?: string };

const currencies = [{ value: "PKR", label: "PKR — Pakistani rupee" }, { value: "USD", label: "USD — US dollar" }, { value: "AED", label: "AED — UAE dirham" }];

export const settingSections: SettingSection[] = [
  { id: "general", title: "General", description: "Platform identity shown on invoices, emails and the Control Center.", fields: [
    { key: "platform_name", label: "Platform name", type: "text", max: 60 },
    { key: "legal_name", label: "Legal company name", type: "text", max: 120, help: "Printed as the seller on ZYRO subscription invoices." },
    { key: "description", label: "Description", type: "textarea", max: 300 },
    { key: "address", label: "Registered address", type: "textarea", max: 300 },
    { key: "support_email", label: "Support email", type: "email", max: 254 },
    { key: "contact_email", label: "Contact email", type: "email", max: 254 },
    { key: "website", label: "Website", type: "url", max: 200, placeholder: "https://" },
    { key: "default_language", label: "Default language", type: "select", options: [{ value: "en", label: "English" }, { value: "ur", label: "Urdu" }] },
    { key: "default_timezone", label: "Default timezone", type: "select", options: [{ value: "Asia/Karachi", label: "Asia/Karachi (PKT)" }, { value: "Asia/Dubai", label: "Asia/Dubai" }, { value: "UTC", label: "UTC" }] },
    { key: "default_currency", label: "Default currency", type: "select", options: currencies },
    { key: "date_format", label: "Date format", type: "select", options: [{ value: "DD MMM YYYY", label: "01 Dec 2026" }, { value: "YYYY-MM-DD", label: "2026-12-01" }, { value: "MM/DD/YYYY", label: "12/01/2026" }] },
  ] },
  { id: "branding", title: "Branding", description: "Brand assets and email presentation. Asset URLs must point to files you host.", fields: [
    { key: "logo_light_url", label: "Logo (light backgrounds) URL", type: "url", max: 300 },
    { key: "logo_dark_url", label: "Logo (dark backgrounds) URL", type: "url", max: 300 },
    { key: "favicon_url", label: "Favicon URL", type: "url", max: 300 },
    { key: "brand_color", label: "Primary brand color", type: "text", max: 7, placeholder: "#3446D4", help: "Hex color used in emails and invoices." },
    { key: "login_headline", label: "Login page headline", type: "text", max: 120 },
    { key: "email_footer", label: "Email footer", type: "textarea", max: 400 },
  ] },
  { id: "security", title: "Authentication & security", description: "Policies recorded for the platform. Platform-owner MFA (AAL2) is mandatory and cannot be disabled here.",
    warning: "Supabase Auth enforces session length, password rules and rate limits. Keep these values aligned with the Auth settings in your Supabase project.", fields: [
    { key: "session_timeout_minutes", label: "Session expiration", type: "number", min: 15, max: 43200, suffix: "minutes" },
    { key: "inactivity_timeout_minutes", label: "Inactivity timeout", type: "number", min: 5, max: 1440, suffix: "minutes" },
    { key: "password_min_length", label: "Minimum password length", type: "number", min: 8, max: 72 },
    { key: "login_attempt_limit", label: "Login attempt limit", type: "number", min: 3, max: 50 },
    { key: "lockout_minutes", label: "Account lockout", type: "number", min: 1, max: 1440, suffix: "minutes" },
    { key: "tenant_mfa_recommended", label: "Recommend MFA to business owners", type: "boolean" },
  ] },
  { id: "notifications", title: "Notifications", description: "Which platform events appear in the notification center.", fields: [
    { key: "new_business", label: "New business registration", type: "boolean" },
    { key: "new_subscription", label: "New subscription", type: "boolean" },
    { key: "payment_success", label: "Payment success", type: "boolean" },
    { key: "payment_failure", label: "Payment failure", type: "boolean" },
    { key: "refund", label: "Refund", type: "boolean" },
    { key: "trial_expiration", label: "Trial expiration", type: "boolean" },
    { key: "cancellation", label: "Cancellation", type: "boolean" },
    { key: "security_alert", label: "Security alert", type: "boolean" },
    { key: "system_error", label: "System error", type: "boolean" },
  ] },
  { id: "billing", title: "Billing", description: "Rules applied to ZYRO subscription invoices and renewals.", fields: [
    { key: "default_currency", label: "Default billing currency", type: "select", options: currencies },
    { key: "supported_currencies", label: "Supported currencies", type: "list", pattern: "^[A-Z]{3}$", help: "Comma-separated ISO codes. Currencies are never added together in reports." },
    { key: "grace_days", label: "Grace period after missed renewal", type: "number", min: 0, max: 60, suffix: "days" },
    { key: "proration", label: "Prorate mid-period upgrades", type: "boolean", help: "Creates a draft proration invoice for the remaining period." },
    { key: "renewal_notice_days", label: "Issue renewal invoices", type: "number", min: 1, max: 60, suffix: "days before period end" },
    { key: "invoice_due_days", label: "Invoice payment terms", type: "number", min: 0, max: 90, suffix: "days" },
    { key: "invoice_prefix", label: "Invoice number prefix", type: "text", max: 8, help: "Letters and digits. Numbers continue sequentially; existing invoices keep their numbers." },
    { key: "retry_attempts", label: "Payment retry attempts", type: "number", min: 0, max: 10 },
    { key: "retry_interval_days", label: "Retry interval", type: "number", min: 1, max: 30, suffix: "days" },
    { key: "refund_policy", label: "Refund rules", type: "textarea", max: 1000 },
  ] },
  { id: "tax", title: "Subscription tax", description: "Tax charged by ZYRO on its own subscription invoices. Tenant POS tax (PRA/FBR) is configured separately by each business.", fields: [
    { key: "enabled", label: "Charge tax on ZYRO invoices", type: "boolean" },
    { key: "label", label: "Tax label", type: "text", max: 40, placeholder: "Sales tax" },
    { key: "rate_bps", label: "Tax rate (basis points)", type: "number", min: 0, max: 10000, help: "1600 = 16.00%." },
    { key: "inclusive", label: "Prices include tax", type: "boolean" },
    { key: "jurisdiction", label: "Jurisdiction", type: "text", max: 80 },
    { key: "registration_number", label: "Tax registration number", type: "text", max: 60 },
    { key: "invoice_note", label: "Tax note on invoices", type: "textarea", max: 300 },
  ] },
  { id: "legal", title: "Legal", description: "Public policy links shown to businesses.", fields: [
    { key: "terms_url", label: "Terms of service URL", type: "url", max: 300 },
    { key: "privacy_url", label: "Privacy policy URL", type: "url", max: 300 },
    { key: "refund_url", label: "Refund policy URL", type: "url", max: 300 },
    { key: "cancellation_url", label: "Cancellation policy URL", type: "url", max: 300 },
    { key: "data_retention", label: "Data retention policy", type: "textarea", max: 1000 },
  ] },
  { id: "email", title: "Email", description: "Non-secret sender details. SMTP credentials stay in Supabase Auth → SMTP settings, where the working Gmail SMTP configuration is preserved.", fields: [
    { key: "sender_name", label: "Sender name", type: "text", max: 80 },
    { key: "sender_email", label: "Sender email", type: "email", max: 254 },
    { key: "reply_to", label: "Reply-to", type: "email", max: 254 },
    { key: "smtp_host", label: "SMTP host (reference)", type: "text", max: 120, help: "For reference only. The password is never stored by ZYRO." },
    { key: "smtp_port", label: "SMTP port (reference)", type: "number", min: 1, max: 65535 },
    { key: "smtp_username", label: "SMTP username (reference)", type: "text", max: 120 },
  ] },
  { id: "trials", title: "Trial policy", description: "", fields: [
    { key: "require_payment_method", label: "Require a payment method to start a trial", type: "boolean", help: "Saved payment authorizations are not available yet, so this is recorded but not enforced." },
    { key: "auto_convert", label: "Issue the first invoice automatically when a trial ends", type: "boolean", help: "ZYRO never charges without authorization; this only issues an invoice." },
    { key: "grace_days", label: "Grace period after trial end", type: "number", min: 0, max: 30, suffix: "days" },
    { key: "expiration_behavior", label: "When a trial expires", type: "select", options: [{ value: "RESTRICT", label: "Restrict selling and edits; keep data readable" }] },
    { key: "max_extension_days", label: "Maximum total extension", type: "number", min: 0, max: 365, suffix: "days" },
    { key: "notify_started", label: "Trial started", type: "boolean" },
    { key: "notify_7_days", label: "Seven days remaining", type: "boolean" },
    { key: "notify_3_days", label: "Three days remaining", type: "boolean" },
    { key: "notify_1_day", label: "One day remaining", type: "boolean" },
    { key: "notify_expired", label: "Trial expired", type: "boolean" },
    { key: "notify_converted", label: "Trial converted", type: "boolean" },
    { key: "email_subject_7_days", label: "Reminder subject", type: "text", max: 120, placeholder: "Your ZYRO trial ends in {days} days" },
    { key: "email_body_7_days", label: "Reminder message", type: "textarea", max: 2000, placeholder: "Hi {business}, your trial of {plan} ends on {date}." },
  ] },
  { id: "operations", title: "Operations", description: "", fields: [
    { key: "maintenance_mode", label: "Maintenance mode", type: "boolean", help: "Blocks selling and edits for every business. Data stays readable." },
    { key: "registrations_enabled", label: "Allow new business registrations", type: "boolean" },
    { key: "maintenance_message", label: "Maintenance message", type: "text", max: 300 },
  ] },
  { id: "payments", title: "Payments", description: "", fields: [
    { key: "safepay_enabled", label: "Safepay sandbox enabled", type: "boolean", help: "Disabling stops new sandbox checkouts. Live collection is not available in this release." },
  ] },
];

export function sectionById(id: string) { return settingSections.find(section => section.id === id); }

/** Validates submitted form values for a section. Returns a clean object or an error message. */
export function parseSection(id: string, form: FormData): { value: Record<string, unknown> } | { error: string } {
  const section = sectionById(id);
  if (!section) return { error: "Unknown settings section." };
  const value: Record<string, unknown> = {};
  for (const field of section.fields) {
    const raw = form.get(field.key);
    const text = typeof raw === "string" ? raw.trim() : "";
    switch (field.type) {
      case "boolean": value[field.key] = raw === "on" || raw === "true"; break;
      case "number": {
        if (text === "") break;
        const n = Number(text);
        if (!Number.isInteger(n) || n < field.min || n > field.max) return { error: `${field.label} must be a whole number from ${field.min} to ${field.max}.` };
        value[field.key] = n; break;
      }
      case "select":
        if (text === "") break;
        if (!field.options.some(o => o.value === text)) return { error: `Choose a valid ${field.label.toLowerCase()}.` };
        value[field.key] = text; break;
      case "list": {
        const items = text ? text.split(",").map(v => v.trim().toUpperCase()).filter(Boolean) : [];
        if (field.pattern && items.some(v => !new RegExp(field.pattern!).test(v))) return { error: `${field.label} contains an invalid value.` };
        value[field.key] = [...new Set(items)].slice(0, 20); break;
      }
      default: {
        if (text === "") break;
        if (text.length > (field.max ?? 300)) return { error: `${field.label} is too long.` };
        if (field.type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)) return { error: `${field.label} must be a valid email address.` };
        if (field.type === "url" && !/^https:\/\/[^\s]+$/i.test(text)) return { error: `${field.label} must start with https://.` };
        if (field.key === "brand_color" && !/^#[0-9a-f]{6}$/i.test(text)) return { error: "Brand color must be a hex value like #3446D4." };
        if (field.key === "invoice_prefix" && !/^[A-Z0-9]{1,8}$/i.test(text)) return { error: "Invoice prefix may contain up to 8 letters or digits." };
        value[field.key] = field.key === "invoice_prefix" ? text.toUpperCase() : text;
      }
    }
  }
  return { value };
}
