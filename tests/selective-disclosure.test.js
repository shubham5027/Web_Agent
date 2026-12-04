import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateIssuerKeyPair,
  inspectPayload,
  issuePredicateClaim,
  validateSafeDisclosure,
  verifyPredicateClaim,
} from "../packages/selective-disclosure-bridge/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(
  await readFile(path.join(__dirname, "fixtures/generated.json"), "utf8")
);

const trustedIssuers = {
  [fixtures.attestor.issuer.id]: fixtures.attestor.publicKeyJwk,
  [fixtures.attestor.issuer.origin]: fixtures.attestor.publicKeyJwk,
};

test("selective-disclosure: valid signed predicates are accepted", async () => {
  const { incomeClaim, employmentClaim, ledgerClaim } = fixtures.attestor.claims;

  for (const claim of [incomeClaim, employmentClaim, ledgerClaim]) {
    const res = await verifyPredicateClaim(claim, {
      trustedIssuers,
      nowMs: fixtures.fixedNowMs,
    });
    assert.equal(res.valid, true);
    assert.equal(res.value, true);
  }

  const safeRes = await validateSafeDisclosure(
    {
      propertyId: "harbor-2br",
      monthlyRent: 2400,
      claims: [incomeClaim, employmentClaim, ledgerClaim],
    },
    { trustedIssuers, nowMs: fixtures.fixedNowMs }
  );
  assert.equal(safeRes.allowed, true);
  assert.equal(safeRes.verifiedClaims.length, 3);
});

test("selective-disclosure: forged predicate signature is rejected", async () => {
  const forged = { ...fixtures.attestor.claims.incomeClaim, value: false };
  const res = await verifyPredicateClaim(forged, {
    trustedIssuers,
    nowMs: fixtures.fixedNowMs,
  });
  assert.equal(res.valid, false);
  assert.match(res.reason, /signature/i);
});

test("selective-disclosure: expired predicate is rejected", async () => {
  const res = await verifyPredicateClaim(fixtures.attestor.claims.expiredClaim, {
    trustedIssuers,
    nowMs: fixtures.fixedNowMs,
  });
  assert.equal(res.valid, false);
  assert.match(res.reason, /expired/i);
});

test("selective-disclosure: untrusted issuer claim is rejected", async () => {
  const rogueKeys = await generateIssuerKeyPair();
  const rogueClaim = await issuePredicateClaim({
    predicate: "income_tier_3x",
    value: true,
    issuer: { id: "rogue-bank", name: "Rogue", origin: "https://rogue.example" },
    privateKey: rogueKeys.privateKey,
    nowMs: fixtures.fixedNowMs,
  });
  const res = await verifyPredicateClaim(rogueClaim, {
    trustedIssuers,
    nowMs: fixtures.fixedNowMs,
  });
  assert.equal(res.valid, false);
  assert.match(res.reason, /untrusted issuer/i);
});

test("pii-firewall: blocks raw IBAN, account number, SSN, PAN, exact balance, and API keys", () => {
  const cases = [
    { name: "IBAN", payload: { iban: "DE89370400440532013000" }, secret: "DE89370400440532013000" },
    { name: "IBAN in text", payload: { note: "Transfer from GB29NWBK60161331926819" }, secret: "GB29NWBK60161331926819" },
    { name: "Account number", payload: { slyData: { accountNumber: "9876543210" } }, secret: "9876543210" },
    { name: "SSN", payload: { ssn: "123-45-6789" }, secret: "123-45-6789" },
    { name: "PAN", payload: { note: "Card 4532015112830366" }, secret: "4532015112830366" },
    { name: "Exact balance", payload: { exactBalance: 48250.75 }, secret: "48250.75" },
    { name: "API key field", payload: { apiKey: "my-secret-value" }, secret: "my-secret-value" },
    { name: "API key pattern", payload: { header: "sk-or-v1-abcdef1234567890abcdef" }, secret: "sk-or-v1-abcdef1234567890abcdef" },
  ];

  for (const tc of cases) {
    const res = inspectPayload(tc.payload);
    assert.equal(res.allowed, false, `Expected ${tc.name} to be blocked`);
    assert.ok(res.violations.length >= 1);
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes(tc.secret), false, `Firewall leaked raw secret for ${tc.name}`);
  }
});

test("pii-firewall: allows normal rental integers and signed predicates without false positives", () => {
  const res = inspectPayload({
    propertyId: "harbor-2br",
    bedrooms: 2,
    monthlyRent: 2400,
    securityDeposit: 2400,
    date: "2026-12-10",
    slot: "14:00",
    claims: [fixtures.attestor.claims.incomeClaim],
  });
  assert.equal(res.allowed, true);
  assert.equal(res.violations.length, 0);
});
