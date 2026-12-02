import Link from "next/link";
import { bannerState, type BannerRow } from "./billing-model";
import styles from "./billing-ui.module.css";

const date = (v: string) => new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(v));

/** Owner-only status strip. */
export function SubscriptionBanner({ subscription }: { subscription: BannerRow }) {
  const state = bannerState(subscription);
  if (!state) return null;
  const text = state.kind === "trial" ? `Free trial: ${state.trialDays} days left, ends ${date(state.trialEnd!)}. No charge unless you subscribe.` : state.text;
  return <div role="status" className={`${styles.callout} ${state.tone === "bad" ? styles.bad : styles.warn}`} style={{ margin: "0 0 16px" }}>
    <p>{text}</p><Link className="button secondary" href="/workspace/billing">{state.kind === "trial" ? "Choose a plan" : "Open Billing"}</Link></div>;
}
