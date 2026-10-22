import test from "node:test";
import assert from "node:assert/strict";
import {
  getVerifiedInvitationEmails,
  hasVerifiedInvitationEmail,
  normalizeInvitationEmail,
} from "../src/lib/pipeyardInvitations.ts";

test("invitation email matching requires an exact verified address", () => {
  const addresses = [
    { emailAddress: "Coworker@Example.com", verification: { status: "verified" } },
    { emailAddress: "pending@example.com", verification: { status: "unverified" } },
    { emailAddress: "other@example.com", verification: { status: "transferable" } },
  ];

  assert.equal(hasVerifiedInvitationEmail(addresses, " coworker@example.COM "), true);
  assert.equal(hasVerifiedInvitationEmail(addresses, "pending@example.com"), false);
  assert.equal(hasVerifiedInvitationEmail(addresses, "not-coworker@example.com"), false);
  assert.deepEqual(getVerifiedInvitationEmails(addresses), ["coworker@example.com"]);
});

test("invitation email normalization trims whitespace and ignores case", () => {
  assert.equal(normalizeInvitationEmail("  Shop.Team@Example.COM "), "shop.team@example.com");
});
