import { NextRequest, NextResponse } from "next/server";
import { publishedPricing } from "@/features/subscriptions/public-pricing";

export async function GET(request: NextRequest) {
  const plan = request.nextUrl.searchParams.get("plan");
  const interval = request.nextUrl.searchParams.get("interval");
  const catalog = await publishedPricing();
  if (!plan || !["monthly", "yearly"].includes(interval ?? "") || !catalog.plans.some(item => item.code === plan)) {
    return NextResponse.redirect(new URL("/#pricing", request.url));
  }
  const response = NextResponse.redirect(new URL("/register", request.url));
  response.cookies.set("zyro_pricing_intent", `${plan}:${interval}`, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 7 * 86400 });
  return response;
}
