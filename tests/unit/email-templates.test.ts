import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "emails");
const required: Record<string, string[]> = {
  confirmation: ["{{ .ConfirmationURL }}"], recovery: ["{{ .ConfirmationURL }}"],
  invite: ["{{ .ConfirmationURL }}"], magic_link: ["{{ .ConfirmationURL }}"],
  email_change: ["{{ .ConfirmationURL }}", "{{ .NewEmail }}"],
  reauthentication: ["{{ .Token }}"],
  password_changed_notification: [],
  email_changed_notification: ["{{ .OldEmail }}", "{{ .Email }}"],
  phone_changed_notification: ["{{ .OldPhone }}", "{{ .Phone }}"],
  mfa_factor_enrolled_notification: ["{{ .FactorType }}"],
  mfa_factor_unenrolled_notification: ["{{ .FactorType }}"],
  identity_linked_notification: ["{{ .Provider }}", "{{ .Email }}"],
  identity_unlinked_notification: ["{{ .Provider }}", "{{ .Email }}"],
};

describe("Supabase Auth email bundle", () => {
  it("includes all 6 authentication and 7 optional security templates", () => {
    expect(readdirSync(join(root,"supabase")).sort()).toEqual(Object.keys(required).map(name=>`${name}.html`).sort());
    expect(Object.keys(JSON.parse(readFileSync(join(root,"subjects.json"),"utf8"))).sort()).toEqual(Object.keys(required).sort());
  });
  it.each(Object.entries(required))("keeps required variables in %s", (name, variables) => {
    const html = readFileSync(join(root,"supabase",`${name}.html`),"utf8");
    const preview = readFileSync(join(root,"previews",`${name}.html`),"utf8");
    for (const variable of variables) expect(html).toContain(variable);
    expect(html).toMatch(/<meta name="viewport"/);
    expect(html).toContain('role="presentation"');
    expect(html).toContain("ZYRO");
    expect(html).not.toMatch(/localhost|smtp|sb_secret_|service_role|https?:\/\/example\.invalid/);
    expect(preview).not.toMatch(/{{\s*\./);
    expect(preview).toContain('data-local-preview="example-only"');
  });
  it("points every call to action to Supabase's exact confirmation URL variable", () => {
    for (const name of ["confirmation","recovery","invite","magic_link","email_change"]) {
      const html = readFileSync(join(root,"supabase",`${name}.html`),"utf8");
      expect(html.match(/href="{{ \.ConfirmationURL }}"/g)).toHaveLength(2);
    }
  });
});
