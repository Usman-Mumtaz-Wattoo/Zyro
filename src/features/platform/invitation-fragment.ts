/** Supabase's hosted invite link may redirect with an implicit session in the URL fragment. */
export function authRedirectTokens(fragment: string) {
  const values = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  const type = values.get("type");
  if (type !== "invite" && type !== "recovery") return null;
  const access_token = values.get("access_token");
  const refresh_token = values.get("refresh_token");
  return access_token && refresh_token ? { type, access_token, refresh_token } : null;
}

export function inviteTokens(fragment: string) {
  const tokens = authRedirectTokens(fragment);
  return tokens?.type === "invite" ? { access_token: tokens.access_token, refresh_token: tokens.refresh_token } : null;
}

export function isExpiredAuthLink(fragment: string) {
  const values = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  return values.get("error") === "access_denied" && values.get("error_code") === "otp_expired";
}
