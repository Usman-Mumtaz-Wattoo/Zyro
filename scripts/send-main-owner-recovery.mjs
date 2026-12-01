/** Send an Auth recovery email to the existing confirmed main-project owner; never expose its link. */
import { createClient } from "@supabase/supabase-js";

const expectedProject = "https://svszulwzqkdcvwhagibt.supabase.co";
const expectedOwner = "usmanmumtazwattoo@gmail.com";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const siteUrl = process.env.SITE_URL;
const owner = process.env.ZYRO_PLATFORM_OWNER_EMAIL?.trim().toLowerCase();

// The original Auth link returned to this exact Site URL. Its current live Auth
// configuration still requires an independent Dashboard check. A browser-only
// fragment handler sends valid recovery sessions to /account/update-password.
if (url !== expectedProject || !key || siteUrl !== "http://localhost:3000" || owner !== expectedOwner) {
  throw new Error("Main-project identity, publishable key, or local recovery origin is not configured as expected.");
}
if (process.argv.length !== 3 || !["--check", "--send"].includes(process.argv[2])) {
  throw new Error("Use --check or --send with the configured local main-project environment.");
}
if (process.argv[2] === "--check") {
  console.log("MAIN_OWNER_RECOVERY_CONFIGURATION_VERIFIED; no email requested.");
} else {
  try {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { error } = await client.auth.resetPasswordForEmail(expectedOwner, { redirectTo: siteUrl + "/" });
    if (error) {
      // Never print provider messages, URLs, tokens or arbitrary error fields.
      const code = typeof error.code === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(error.code) ? error.code : "unknown";
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : "unknown";
      console.error(`MAIN_OWNER_RECOVERY_REQUEST_FAILED; auth_code=${code}; http_status=${status}`);
      process.exitCode = 1;
    } else {
      console.log("MAIN_OWNER_RECOVERY_REQUEST_ACCEPTED; check the existing account mailbox.");
    }
  } catch {
    console.error("MAIN_OWNER_RECOVERY_REQUEST_FAILED; network_or_client_error");
    process.exitCode = 1;
  }
}
