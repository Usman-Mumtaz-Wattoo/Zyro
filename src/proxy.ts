import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "./lib/supabase/config";

export async function proxy(request: NextRequest) {
  const config = getSupabaseConfig();
  if (!config) return NextResponse.next({ request });
  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values) => {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      }
    }
  });
  const workspace = /^\/workspace(?:\/|$)/.test(request.nextUrl.pathname);
  // Refresh cookies here. Workspace server handlers verify the user before reading data.
  if (workspace) await supabase.auth.getSession();
  else await supabase.auth.getUser();

  if (!workspace || request.headers.get("RSC") !== "1" || response.cookies.getAll().length) {
    response.headers.set("Cache-Control", "private, no-store");
  } else {
    response.headers.set("Cache-Control", "private, no-cache");
  }
  return response;
}
export const config = { matcher: ["/platform-admin/:path*", "/platform-verification", "/platform-invite", "/account/update-password", "/api/platform-admin/:path*", "/workspace/:path*", "/onboarding", "/trial-card", "/api/billing/safepay/trial-return", "/login", "/register", "/invite", "/auth/:path*"] };
