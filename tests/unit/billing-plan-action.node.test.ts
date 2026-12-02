import test from "node:test";
import assert from "node:assert/strict";
import { bannerState, planAction, yearlySavings } from "../../src/features/subscriptions/billing-model.ts";

const now = Date.parse("2026-12-10T00:00:00Z");
const day = 86400000;
const sub = (over: Record<string, unknown>) => ({ organization_id: "o", status: "ACTIVE", billing_interval: "MONTHLY", trial_start: null, trial_end: null, period_start: null, period_end: new Date(now + 10 * day).toISOString(), renewal_at: null, cancelled_at: null, subscription_plans: { id: "p1" }, ...over }) as never;

test("no subscription or a trial can subscribe to any plan", () => {
  assert.equal(planAction(null, { id: "p1" }, "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "TRIALING", billing_interval: "FREE" }), { id: "p2" }, "YEARLY", now).kind, "subscribe");
});
test("an active paid plan is current only for the same plan and interval; changes go through ZYRO", () => {
  assert.equal(planAction(sub({}), { id: "p1" }, "MONTHLY", now).kind, "current");
  assert.equal(planAction(sub({}), { id: "p1" }, "YEARLY", now).kind, "contact");
  assert.equal(planAction(sub({}), { id: "p2" }, "MONTHLY", now).kind, "contact");
});
test("lapsed, cancelled and past-due subscriptions can subscribe again; suspended ones cannot", () => {
  assert.equal(planAction(sub({ period_end: new Date(now - day).toISOString() }), { id: "p1" }, "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "CANCELLED" }), { id: "p1" }, "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "PAST_DUE" }), { id: "p1" }, "MONTHLY", now).kind, "subscribe");
  assert.equal(planAction(sub({ status: "SUSPENDED" }), { id: "p1" }, "MONTHLY", now).kind, "contact");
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
