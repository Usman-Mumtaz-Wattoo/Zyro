"use client";

import { useEffect, useState } from "react";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { authRedirectTokens, isExpiredAuthLink } from "./invitation-fragment";

export function InvitationBridge({ fromHome = false }: { fromHome?: boolean }) {
  const [failed, setFailed] = useState(false);
  const config = getSupabaseConfig();
  useEffect(() => {
    if (fromHome && isExpiredAuthLink(window.location.hash)) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      window.location.replace("/platform-invite?expired=1");
      return;
    }
    const tokens = authRedirectTokens(window.location.hash);
    if (!tokens) return;
    // Remove bearer tokens from the visible URL before making any network requests.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const destination = tokens.type === "recovery" ? "/account/update-password" : "/platform-invite";
    if (fromHome) {
      // Only the dedicated route handles session creation and account setup.
      window.location.replace(destination + "#" + new URLSearchParams(tokens).toString());
      return;
    }
    if (tokens.type === "recovery" && window.location.pathname !== "/account/update-password") return;
    if (tokens.type === "invite" && window.location.pathname !== "/platform-invite") return;
    if (!config) return;
    void import("@supabase/ssr").then(({ createBrowserClient }) => {
      const client = createBrowserClient(config.url, config.key, { auth: { detectSessionInUrl: false } });
      return client.auth.setSession({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
    }).then(({ error }) => {
      if (error) setFailed(true);
      else window.location.replace(destination);
    }).catch(() => setFailed(true));
  }, [fromHome, config]);
  return failed || !config ? <p role="alert">This invitation could not be accepted. Request a fresh link or recover your existing account password.</p> : null;
}
