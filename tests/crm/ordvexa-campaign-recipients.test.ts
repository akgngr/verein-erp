import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ORDVEXA_MAIL_OPT_OUT_TAG,
  ORDVEXA_SEGMENT_TAGS,
  ORDVEXA_TAG,
  ordvexaCampaignAddresses,
} from "../../src/modules/crm/services/ordvexa-segments";

const contact = { email: "customer@example.org", isActive: true };
const tags = (...segments: string[]) => [ORDVEXA_TAG, ...segments];

test("a delayed trial or payment message checks the current subscription segment", () => {
  const { active, trialing, pastDue, canceled } = ORDVEXA_SEGMENT_TAGS;
  assert.equal(ordvexaCampaignAddresses("SAAS_TRIAL_STARTED", tags(trialing), contact, "CUSTOMER").trialReminderEmail, contact.email);
  assert.equal(ordvexaCampaignAddresses("SAAS_TRIAL_STARTED", tags(active), contact, "CUSTOMER").trialReminderEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_PAYMENT_FAILED", tags(pastDue), contact, "CUSTOMER").paymentReminderEmail, contact.email);
  assert.equal(ordvexaCampaignAddresses("SAAS_PAYMENT_FAILED", tags(active), contact, "CUSTOMER").paymentReminderEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(canceled), contact, "CUSTOMER").welcomeEmail, null);
});

test("lifecycle addresses exclude opt-outs, inactive contacts and unrelated events", () => {
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(), contact, "CUSTOMER").welcomeEmail, contact.email);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(ORDVEXA_MAIL_OPT_OUT_TAG), contact, "CUSTOMER").welcomeEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(), { ...contact, isActive: false }, "CUSTOMER").welcomeEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", [], contact, "CUSTOMER").welcomeEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_SUBSCRIPTION_UPDATED", tags(ORDVEXA_SEGMENT_TAGS.pastDue), contact, "CUSTOMER").paymentReminderEmail, null);
});

test("an inactive CRM party never receives delayed reminders even if its tags are stale", () => {
  const { trialing, pastDue, canceled } = ORDVEXA_SEGMENT_TAGS;
  assert.equal(ordvexaCampaignAddresses("SAAS_TRIAL_STARTED", tags(trialing), contact, "INACTIVE").trialReminderEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_PAYMENT_FAILED", tags(pastDue), contact, "INACTIVE").paymentReminderEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_PAYMENT_FAILED", tags(pastDue, canceled), contact, "CUSTOMER").paymentReminderEmail, null);
});
