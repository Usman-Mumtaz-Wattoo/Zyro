"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseMoney } from "@/lib/money/calculate";
import { parsePercentBasisPoints } from "@/features/settings/tax";
import { decryptTaxCredential, encryptTaxCredential } from "./credentials";
import { testFbrConnection } from "./integrations/fbr";
import { testPraConnection } from "./integrations/pra";

export type TaxActionState = { error?: string; message?: string; success?: boolean };
const authoritySchema = z.enum(["PRA", "FBR"]);

export async function saveTaxAuthority(_state: TaxActionState, form: FormData): Promise<TaxActionState> {
  const { client, organizationId } = await requireWorkspace("tax.write");
  const parsed = z.object({
    authority: authoritySchema,
    enabled: z.boolean(),
    environment: z.enum(["sandbox", "production"]),
    registration: z.string().trim().max(80),
    posId: z.string().trim().max(120),
    branchId: z.union([z.uuid(), z.literal("")]),
    connectorUrl: z.string().trim().max(500),
    apiToken: z.string().max(2048),
    clearToken: z.boolean(),
    cashRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/),
    cardRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/),
    praRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/),
    invoiceCharge: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/),
  }).safeParse({
    authority: form.get("authority"), enabled: form.get("enabled") === "on",
    environment: form.get("environment"), registration: form.get("registration"), posId: form.get("posId"),
    branchId: form.get("branchId") ?? "", connectorUrl: form.get("connectorUrl") ?? "",
    apiToken: form.get("apiToken") ?? "", clearToken: form.get("clearToken") === "on",
    cashRate: form.get("cashRate") ?? "0", cardRate: form.get("cardRate") ?? "0",
    praRate: form.get("praRate") ?? "0", invoiceCharge: form.get("invoiceCharge") ?? "0",
  });
  if (!parsed.success) return { error: "Check the environment, registration, connection details, and tax rates." };
  const value = parsed.data;
  if (value.apiToken.trim() && value.clearToken) return { error: "Enter a new credential or clear the saved one, not both." };
  if (value.connectorUrl) {
    try {
      const url = new URL(value.connectorUrl);
      const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.search || url.hash) {
        return { error: "Use an HTTPS connector URL (or a local HTTP fiscal component) without embedded credentials." };
      }
    } catch { return { error: "Enter a valid fiscal component URL." }; }
  }

  const cashBasisPoints = parsePercentBasisPoints(value.cashRate);
  const cardBasisPoints = parsePercentBasisPoints(value.cardRate);
  const praBasisPoints = parsePercentBasisPoints(value.praRate);
  if (cashBasisPoints === null || cardBasisPoints === null || praBasisPoints === null) return { error: "Tax rates must be between 0 and 100 percent, with at most two decimals." };
  let invoiceCharge: bigint;
  try { invoiceCharge = parseMoney(value.invoiceCharge); }
  catch { return { error: "Enter a valid FBR POS service fee." }; }

  let secretCiphertext: string | null = null;
  if (value.apiToken.trim()) {
    try { secretCiphertext = encryptTaxCredential(value.apiToken.trim()); }
    catch (error) { return { error: error instanceof Error ? error.message : "Credential encryption is not configured." }; }
  }
  const { error } = await client.rpc("save_tax_authority_configuration", {
    p_organization_id: organizationId, p_authority: value.authority, p_enabled: value.enabled,
    p_environment: value.environment, p_registration_number: value.registration, p_pos_id: value.posId,
    p_branch_id: value.branchId || null, p_connector_url: value.connectorUrl,
    p_secret_ciphertext: secretCiphertext, p_clear_secret: value.clearToken,
    p_fbr_cash_basis_points: value.authority === "PRA" ? cashBasisPoints : 0,
    p_fbr_card_basis_points: value.authority === "PRA" ? cardBasisPoints : 0,
    p_pra_basis_points: value.authority === "FBR" ? praBasisPoints : 0,
    p_invoice_charge_minor: value.authority === "FBR" ? invoiceCharge.toString() : "0",
  });
  if (error) return { error: error.code === "42501" ? "Only an owner or manager can change tax settings." : "Tax settings could not be saved. Check the selected branch and entries." };
  revalidatePath("/workspace/settings/tax-configuration");
  revalidatePath("/workspace/pos");
  return { success: true, message: `${value.authority} settings saved. They apply to future invoices; completed invoices keep their saved tax snapshot.` };
}

export async function testTaxAuthorityConnection(_state: TaxActionState, form: FormData): Promise<TaxActionState> {
  const { client, organizationId } = await requireWorkspace("tax.write");
  const parsed = authoritySchema.safeParse(form.get("authority"));
  if (!parsed.success) return { error: "Choose a valid tax authority." };
  const authority = parsed.data;
  if (authority === "PRA") {
    const result = testPraConnection();
    return { error: result.message, success: false };
  }

  const { data: config, error: configError } = await client.from("tax_authority_configurations")
    .select("credentials_configured,environment").eq("organization_id", organizationId).eq("authority", authority).maybeSingle();
  if (configError || !config) return { error: "Save the FBR configuration before testing its connection." };
  if (!config.credentials_configured) return { error: "Add and save an FBR bearer token before testing the connection." };

  const { data: encrypted, error: secretError } = await client.rpc("get_tax_authority_credential_cipher", {
    p_organization_id: organizationId, p_authority: authority,
  });
  if (secretError || typeof encrypted !== "string" || !encrypted) return { error: "Saved FBR credentials are unavailable. Save the token again." };
  let token: string;
  try { token = decryptTaxCredential(encrypted); }
  catch { return { error: "The saved FBR credential cannot be decrypted. Check the server encryption key and save the token again." }; }

  const result = await testFbrConnection(token);
  token = "";
  const { error: recordError } = await client.rpc("record_tax_connection_test", {
    p_organization_id: organizationId, p_authority: authority,
    p_success: result.ok, p_summary: result.message,
  });
  if (recordError) return { error: result.ok ? "Connection succeeded, but the result could not be recorded." : result.message, success: result.ok };
  revalidatePath("/workspace/settings/tax-configuration");
  return result.ok ? { success: true, message: result.message } : { success: false, error: result.message };
}



