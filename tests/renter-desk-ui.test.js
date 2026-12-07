import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { App as RenterApp } from "../sites/renter-desk/script.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("renter-desk UI: index.html includes all 5 sections, hero copy, and runtime slots", async () => {
  const html = await readFile(path.join(rootDir, "sites/renter-desk/index.html"), "utf8");
  assert.match(html, /Find your next home\. Let AI handle the rest\./);
  assert.match(html, /Your personal rental concierge, powered by trusted AI agents\./);
  for (const label of ["Home", "Discover Apartments", "Trust Center", "Privacy Center", "My Bookings", "Developer Mode"]) {
    assert.ok(html.includes(label), `Missing UI section or control: ${label}`);
  }
  for (const slot of ['data-ns-slot="header"', 'data-ns-slot="chat"', 'data-ns-slot="agents"', 'data-ns-slot="settings"']) {
    assert.ok(html.includes(slot), `Missing official runtime slot: ${slot}`);
  }
});

test("renter-desk UI: deterministic filtering, safe currency formatting, and no NaN values", () => {
  const ranked = RenterApp.page.getFilteredAndRankedListings();
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, "oakwood-2br");
  assert.equal(RenterApp.formatSafeCurrency(ranked[0].monthly.totalMonthlyCost), "$2,185");
  assert.equal(RenterApp.formatSafeCurrency(NaN), "Unavailable");
  assert.equal(RenterApp.formatSafeCurrency(undefined), "Unavailable");
  assert.equal(RenterApp.formatSafeCurrency(Infinity), "Unavailable");
});

test("renter-desk UI: local Attestor attestation and tour booking state work end-to-end", async () => {
  const att = await RenterApp.page.issueAndVerifyLocalAttestation(2400);
  assert.equal(att.ok, true);
  assert.equal(att.claims.length, 3);
  assert.equal(RenterApp.page.signedClaims.every((s) => s.verification.valid), true);

  const booked = RenterApp.page.submitTourBooking({
    propertyId: "harbor-2br",
    date: "2026-12-20",
    slot: "14:00",
    visitorName: "Alex Rivera",
  });
  assert.equal(booked.ok, true);
  assert.match(booked.receipt.confirmationCode, /^CONF-/);
});
