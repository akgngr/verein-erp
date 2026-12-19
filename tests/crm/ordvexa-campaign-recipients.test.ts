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
  assert.equal(ordvexaCampaignAddresses("SAAS_TRIAL_STARTED", tags(trialing), contact).trialReminderEmail, contact.email);
  assert.equal(ordvexaCampaignAddresses("SAAS_TRIAL_STARTED", tags(active), contact).trialReminderEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_PAYMENT_FAILED", tags(pastDue), contact).paymentReminderEmail, contact.email);
  assert.equal(ordvexaCampaignAddresses("SAAS_PAYMENT_FAILED", tags(active), contact).paymentReminderEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(canceled), contact).welcomeEmail, null);
});

test("lifecycle addresses exclude opt-outs, inactive contacts and unrelated events", () => {
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(), contact).welcomeEmail, contact.email);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(ORDVEXA_MAIL_OPT_OUT_TAG), contact).welcomeEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", tags(), { ...contact, isActive: false }).welcomeEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_USER_SIGNUP", [], contact).welcomeEmail, null);
  assert.equal(ordvexaCampaignAddresses("SAAS_SUBSCRIPTION_UPDATED", tags(ORDVEXA_SEGMENT_TAGS.pastDue), contact).paymentReminderEmail, null);
});
