import test from "node:test";
import assert from "node:assert/strict";
import { bannerState, planAction, yearlySavings } from "../../src/features/subscriptions/billing-model.ts";

const now = Date.parse("2026-12-10T00:00:00Z");
const day = 86400000;
const sub = (over: Record<string, unknown>) => ({ organization_id: "o", status: "ACTIVE", billing_interval: "MONTHLY", trial_start: null, trial_end: null, period_start: null, period_end: new Date(now + 10 * day).toISOString(), renewal_at: null, cancelled_at: null, price_minor: 599900, subscription_plans: { id: "p1", monthly_price_minor: 599900, yearly_price_minor: 5999000 }, ...over }) as never;
const P = (id: string, monthly: number, yearly: number) => ({ id, monthly_price_minor: monthly, yearly_price_minor: yearly });

test("no subscription or a trial can subscribe to any plan", () => {
  assert.equal(planAction(null, P("p1", 1, 1), "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "TRIALING", billing_interval: "FREE" }), P("p2", 1, 1), "YEARLY", now).kind, "subscribe");
});
test("an active paid plan offers upgrade now, downgrade or switch at renewal, and marks the current plan", () => {
  assert.equal(planAction(sub({}), P("p1", 599900, 5999000), "MONTHLY", now).kind, "current");
  const up = planAction(sub({}), P("p3", 1299900, 12999000), "MONTHLY", now);
  assert.equal(up.kind, "change"); assert.equal(up.label, "Upgrade now");
  const down = planAction(sub({}), P("p0", 249900, 2499000), "MONTHLY", now);
  assert.equal(down.kind, "change"); assert.equal(down.label, "Downgrade at renewal"); assert.match(down.note, /No refund/);
  const swap = planAction(sub({}), P("p1", 599900, 5999000), "YEARLY", now);
  assert.equal(swap.kind, "change"); assert.match(swap.label, /yearly billing/);
  assert.equal(planAction(sub({}), P("p3", 1299900, 12999000), "YEARLY", now).label, "Change at renewal");
});
test("a scheduled change is shown as scheduled, not offered again", () => {
  assert.equal(planAction(sub({ pending_plan_id: "p0", pending_interval: "MONTHLY" }), P("p0", 249900, 2499000), "MONTHLY", now).kind, "scheduled");
});
test("lapsed, cancelled and past-due subscriptions can subscribe again; suspended ones cannot", () => {
  assert.equal(planAction(sub({ period_end: new Date(now - day).toISOString() }), P("p1", 1, 1), "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "CANCELLED" }), P("p1", 1, 1), "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "PAST_DUE" }), P("p1", 1, 1), "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "SUSPENDED" }), P("p1", 1, 1), "MONTHLY", now).kind, "contact");
});
test("yearly savings are computed from stored prices only", () => {
  assert.equal(yearlySavings(249900, 2499000), 499800);
  assert.equal(yearlySavings(100, 1200), 0);
  assert.equal(yearlySavings(null, 1200), 0);
});
test("banner reports trials, endings and stays quiet for healthy subscriptions", () => {
  const trial = bannerState({ status: "TRIALING", billing_interval: "MONTHLY", trial_end: new Date(now + 3 * day).toISOString(), period_end: null }, now);
  assert.equal(trial?.kind, "trial"); assert.equal(trial?.trialDays, 3);
  assert.equal(bannerState({ status: "TRIALING", billing_interval: "MONTHLY", trial_end: new Date(now - day).toISOString(), period_end: null }, now)?.tone, "bad");
  assert.equal(bannerState({ status: "ACTIVE", billing_interval: "YEARLY", trial_end: null, period_end: new Date(now + day).toISOString() }, now), null);
  assert.equal(bannerState(null, now), null);
});
