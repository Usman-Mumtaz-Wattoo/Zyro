/** Local-only Supabase Auth email templates. Never calls Supabase or sends mail. */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "emails");
const confirmation = "{{ .ConfirmationURL }}";

const templates = {
  confirmation: {
    subject: "Confirm your email | ZYRO", heading: "Confirm your email", kicker: "ACCOUNT SETUP",
    description: "You’re one step away from accessing ZYRO. Confirm this email address to finish setting up your account.",
    button: "Confirm email address", link: confirmation,
    note: "If you didn’t create a ZYRO account, you can ignore this message.",
  },
  recovery: {
    subject: "Reset your ZYRO password", heading: "Reset your password", kicker: "ACCOUNT RECOVERY",
    description: "We received a request to reset the password for your ZYRO account. Choose a new password using the secure link below.",
    button: "Reset password", link: confirmation,
    note: "If you didn’t request a reset, ignore this email. Never share this link with anyone.",
  },
  invite: {
    subject: "Your invitation to ZYRO", heading: "You’re invited to ZYRO", kicker: "ACCOUNT INVITATION",
    description: "You have been invited to access ZYRO. Accept the invitation to continue with your existing invited account. Your access is determined securely after you sign in.",
    button: "Accept invitation", link: confirmation,
    note: "If you weren’t expecting this invitation, you can ignore this email. This link is for the invited recipient only.",
  },
  magic_link: {
    subject: "Your ZYRO sign-in link", heading: "Sign in to ZYRO", kicker: "SECURE SIGN-IN",
    description: "Use this one-time link to sign in to your ZYRO account.",
    button: "Sign in securely", link: confirmation,
    note: "If you didn’t request this link, ignore this email. Never forward a sign-in link.",
  },
  email_change: {
    subject: "Confirm your new ZYRO email address", heading: "Confirm your new email", kicker: "ACCOUNT SECURITY",
    description: "A request was made to use {{ .NewEmail }} for your ZYRO account. Confirm the change with the secure link below.",
    button: "Confirm new email", link: confirmation,
    note: "If you didn’t request this change, do not use the link. Review the security of your account.",
  },
  reauthentication: {
    subject: "{{ .Token }} is your ZYRO verification code", heading: "Verify it’s you", kicker: "SECURITY CHECK",
    description: "Enter this one-time code in the ZYRO screen that requested it:",
    code: "{{ .Token }}", note: "Never share this code. If you didn’t request it, someone may be trying to access your account.",
  },
  password_changed_notification: {
    subject: "Your ZYRO password was changed", heading: "Password changed", kicker: "SECURITY NOTICE",
    description: "The password for your ZYRO account was changed.",
    note: "If this wasn’t you, reset your password and review your account security immediately.",
  },
  email_changed_notification: {
    subject: "Your ZYRO email address was changed", heading: "Email address changed", kicker: "SECURITY NOTICE",
    description: "Your ZYRO account email changed from {{ .OldEmail }} to {{ .Email }}.",
    note: "If this wasn’t you, recover your account and review its security immediately.",
  },
  phone_changed_notification: {
    subject: "Your ZYRO phone number was changed", heading: "Phone number changed", kicker: "SECURITY NOTICE",
    description: "The phone number on your ZYRO account changed from {{ .OldPhone }} to {{ .Phone }}.",
    note: "If this wasn’t you, review your account security immediately.",
  },
  mfa_factor_enrolled_notification: {
    subject: "A verification method was added | ZYRO", heading: "Verification method added", kicker: "SECURITY NOTICE",
    description: "A {{ .FactorType }} verification method was added to your ZYRO account.",
    note: "If this wasn’t you, review your account security immediately.",
  },
  mfa_factor_unenrolled_notification: {
    subject: "A verification method was removed | ZYRO", heading: "Verification method removed", kicker: "SECURITY NOTICE",
    description: "A {{ .FactorType }} verification method was removed from your ZYRO account.",
    note: "If this wasn’t you, review your account security immediately.",
  },
  identity_linked_notification: {
    subject: "A sign-in method was linked | ZYRO", heading: "Sign-in method linked", kicker: "SECURITY NOTICE",
    description: "A {{ .Provider }} sign-in method was linked to the ZYRO account for {{ .Email }}.",
    note: "If this wasn’t you, review your account security immediately.",
  },
  identity_unlinked_notification: {
    subject: "A sign-in method was removed | ZYRO", heading: "Sign-in method removed", kicker: "SECURITY NOTICE",
    description: "A {{ .Provider }} sign-in method was removed from the ZYRO account for {{ .Email }}.",
    note: "If this wasn’t you, review your account security immediately.",
  },
};

function render({ heading, kicker, description, button, link, code, note }) {
  const action = button && link ? `
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:30px 0 22px"><tr><td style="border-radius:9px;background:#135dd1"><a href="${link}" style="display:inline-block;padding:15px 24px;color:#ffffff;font:700 15px/22px Arial,Helvetica,sans-serif;text-decoration:none">${button}</a></td></tr></table>
                <p style="margin:0 0 8px;color:#536579;font:13px/20px Arial,Helvetica,sans-serif">Button not working? Copy and open this link:</p>
                <p style="margin:0 0 28px;overflow-wrap:anywhere;word-break:break-all;font:12px/19px Arial,Helvetica,sans-serif"><a href="${link}" style="color:#135dd1;text-decoration:underline">${link}</a></p>` : "";
  const codeBlock = code ? `<div role="note" aria-label="One-time verification code" style="margin:27px 0;padding:20px 16px;border:1px solid #d8e6fa;border-radius:10px;background:#f1f6ff;text-align:center;color:#102340;font:700 30px/40px Arial,Helvetica,sans-serif;letter-spacing:7px">${code}</div>` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${heading} | ZYRO</title></head>
<body style="margin:0;padding:0;background:#edf4ff;color:#0f172a;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${heading} — ZYRO account notification.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#edf4ff"><tr><td align="center" style="padding:30px 12px 40px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:separate;border:1px solid #d8e6fa;border-radius:14px;overflow:hidden;background:#ffffff">
    <tr><td style="padding:23px 32px;background:#071b47"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:37px;height:37px;border-radius:9px;background:#135dd1;color:#ffffff;text-align:center;font:800 24px/37px Arial,Helvetica,sans-serif">Z</td>
      <td style="padding-left:12px;color:#ffffff;font:800 22px/28px Arial,Helvetica,sans-serif;letter-spacing:3px">ZYRO</td>
    </tr></table></td></tr>
    <tr><td style="padding:36px 32px 30px">
      <p style="margin:0 0 10px;color:#135dd1;font:700 11px/17px Arial,Helvetica,sans-serif;letter-spacing:2px">${kicker}</p>
      <h1 style="margin:0 0 17px;color:#102340;font:700 28px/34px Arial,Helvetica,sans-serif">${heading}</h1>
      <p style="margin:0;color:#475569;font:16px/25px Arial,Helvetica,sans-serif">${description}</p>${codeBlock}${action}
      <div style="margin-top:28px;padding:16px 18px;border-left:3px solid #135dd1;background:#f1f6ff;color:#334155;font:14px/22px Arial,Helvetica,sans-serif">${note}</div>
    </td></tr>
    <tr><td style="padding:22px 32px;border-top:1px solid #d8e6fa;color:#536579;font:13px/21px Arial,Helvetica,sans-serif">ZYRO &nbsp;·&nbsp; Run Your Business. Smarter.<br>This is an account message from the ZYRO platform. Do not share verification codes or access links.</td></tr>
  </table>
  <p style="max-width:600px;margin:16px 8px 0;color:#536579;font:12px/18px Arial,Helvetica,sans-serif">You received this email because of activity associated with a ZYRO account.</p>
</td></tr></table></body></html>\n`;
}

const example = {
  "{{ .ConfirmationURL }}": "https://example.invalid/preview-link",
  "{{ .SiteURL }}": "https://example.invalid",
  "{{ .Token }}": "123456",
  "{{ .NewEmail }}": "new@example.invalid", "{{ .OldEmail }}": "old@example.invalid",
  "{{ .Email }}": "user@example.invalid", "{{ .OldPhone }}": "+1 555 0100",
  "{{ .Phone }}": "+1 555 0101", "{{ .FactorType }}": "authenticator",
  "{{ .Provider }}": "Google",
};
function preview(html) {
  let result = html;
  for (const [variable, value] of Object.entries(example)) result = result.replaceAll(variable, value);
  return result.replace("<body style=", '<body data-local-preview="example-only" style=');
}

if (process.argv.length !== 2) throw new Error("This generator accepts no arguments and never sends email.");
await mkdir(join(root,"supabase"),{recursive:true});
await mkdir(join(root,"previews"),{recursive:true});
const manifest = {};
for (const [name, template] of Object.entries(templates)) {
  const html = render(template);
  await writeFile(join(root,"supabase",`${name}.html`),html,"utf8");
  await writeFile(join(root,"previews",`${name}.html`),preview(html),"utf8");
  manifest[name] = template.subject;
}
await writeFile(join(root,"subjects.json"),JSON.stringify(manifest,null,2)+"\n","utf8");
console.log(`Generated ${Object.keys(templates).length} local Supabase templates and previews. No Auth settings changed; no emails sent.`);
