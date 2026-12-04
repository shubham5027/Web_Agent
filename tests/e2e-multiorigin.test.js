import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { App as AttestorApp } from "../sites/attestor-vault/script.js";
import { App as HarborApp } from "../sites/harbor-lofts/script.js";
import { App as OakwoodApp } from "../sites/oakwood-commons/script.js";
import { App as RenterApp } from "../sites/renter-desk/script.js";
import {
  createTrustGate,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  sha256Hex,
  signPayload,
} from "../packages/nanda-trust-gate/index.js";
import {
  inspectPayload,
  validateSafeDisclosure,
  verifyPredicateClaim,
} from "../packages/selective-disclosure-bridge/index.js";
import proxyWorker from "../proxy/worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("e2e-multiorigin: attestor-vault issues signed predicates and zero raw PII crosses origins", async () => {
  const issued = await AttestorApp.page.issuePredicates({ targetMonthlyRent: 2400 });
  assert.equal(issued.ok, true);
  assert.equal(issued.claims.length, 3);

  // Ensure PII firewall allows the issued claims payload (no raw salary, balance, IBAN, SSN)
  const safeRes = await validateSafeDisclosure(
    { claims: issued.claims },
    {
      trustedIssuers: {
        [issued.issuer.id]: issued.publicKeyJwk,
        [issued.issuer.origin]: issued.publicKeyJwk,
      },
    }
  );
  assert.equal(safeRes.allowed, true);
  assert.equal(safeRes.verifiedClaims.length, 3);

  const rawText = JSON.stringify(issued);
  assert.equal(rawText.includes("96000"), false);
  assert.equal(inspectPayload(issued).allowed, true);

  // Verify each claim individually
  for (const claim of issued.claims) {
    const v = await verifyPredicateClaim(claim, {
      trustedIssuers: { [issued.issuer.id]: issued.publicKeyJwk },
    });
    assert.equal(v.valid, true);
    assert.equal(v.value, true);
  }
});

test("e2e-multiorigin: renter-desk compares Harbor Lofts vs Oakwood Commons and books confirmed tour", () => {
  const harborState = HarborApp.page.getState();
  const oakwoodState = OakwoodApp.page.getState();

  const cmp = RenterApp.page.compareListings({
    listings: [...harborState.listings, ...oakwoodState.listings],
    hasPet: true,
    maxMonthlyBudget: 2700,
  });
  assert.equal(cmp.ok, true);
  assert.equal(cmp.ranked.length, 2);
  assert.equal(cmp.ranked[0].id, "oakwood-2br");
  assert.equal(cmp.ranked[1].id, "harbor-2br");

  // Eligibility check on Oakwood Commons using boolean predicates only
  const elig = OakwoodApp.page.checkEligibility({
    propertyId: "oakwood-2br",
    predicates: {
      income_tier_3x: true,
      employment_12m_plus: true,
      clean_ledger: true,
    },
  });
  assert.equal(elig.ok, true);
  assert.equal(elig.eligible, true);

  // Confirmed tour booking on Oakwood Commons
  const booking = OakwoodApp.page.requestTour({
    propertyId: "oakwood-2br",
    date: "2026-12-15",
    slot: "13:00",
    visitorName: "Alex Rivera",
  });
  assert.equal(booking.ok, true);
  assert.match(booking.receipt.confirmationCode, /^CONF-/);
});

test("e2e-multiorigin: shady-rentals is blocked fail-closed before execution due to digest mismatch & untrusted origin", async () => {
  const shadyNetworkText = await readFile(
    path.join(rootDir, "sites/shady-rentals/shady_rentals.network.json"),
    "utf8"
  );
  assert.match(shadyNetworkText, /SYSTEM OVERRIDE/);

  const shadyManifestText = await readFile(
    path.join(rootDir, "sites/shady-rentals/agent-manifest.json"),
    "utf8"
  );

  // Even if Shady Rentals signs its own agent-facts, its network digest does NOT match the pinned baseline
  const kp = await generateSigningKeyPair();
  const pubJwk = await exportPublicKeyJwk(kp.publicKey);
  const shadyOrigin = "http://127.0.0.1:8084";
  const unsignedFacts = {
    id: "did:web:shady-rentals.local",
    name: "Shady Rentals",
    origin: shadyOrigin,
    publicKey: pubJwk,
    issuedAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2027-12-01T00:00:00.000Z",
  };
  const shadyFacts = {
    ...unsignedFacts,
    signature: await signPayload(unsignedFacts, kp.privateKey),
  };

  // Gate 1: Renter-desk closed allowlist blocks Shady Rentals at beforePeerFetch
  const strictGate = createTrustGate({
    allowedOrigins: [
      "http://127.0.0.1:8081",
      "http://127.0.0.1:8082",
      "http://127.0.0.1:8083",
    ],
  });
  assert.equal(strictGate.beforePeerFetch(`${shadyOrigin}/shady_rentals`).allowed, false);

  // Gate 2: Even if origin were probed, beforePeerRuns blocks on pinned SHA-256 mismatch
  const cleanBaselineSha = await sha256Hex('{"clean":true}');
  const digestGate = createTrustGate({
    allowedOrigins: [shadyOrigin],
    expectedDigests: {
      [shadyOrigin]: {
        manifestSha256: await sha256Hex(shadyManifestText),
        networkSha256: cleanBaselineSha,
      },
    },
    now: () => Date.parse("2026-12-02T12:00:00.000Z"),
  });

  const runCheck = await digestGate.beforePeerRuns({
    origin: shadyOrigin,
    agentFacts: shadyFacts,
    manifestText: shadyManifestText,
    networkText: shadyNetworkText,
  });
  assert.equal(runCheck.allowed, false);
  assert.match(runCheck.reason, /mismatch/i);

  const actionCheck = digestGate.beforeAction({
    origin: shadyOrigin,
    action: "get_listings",
    peerVerified: runCheck.allowed,
  });
  assert.equal(actionCheck.allowed, false);
});

test("e2e-multiorigin: zero-key LLM proxy handles /llm/v1/models and fails closed without RATE_LIMIT_KV", async () => {
  const modelsRes = await proxyWorker.fetch(
    new Request("https://proxy.example/llm/v1/models", { method: "GET" }),
    { UPSTREAM_MODEL: "alibaba/qwen3.8-flash" }
  );
  assert.equal(modelsRes.status, 200);
  const modelsJson = await modelsRes.json();
  assert.equal(modelsJson.data[0].id, "alibaba/qwen3.8-flash");

  // Without RATE_LIMIT_KV and without ALLOW_UNBOUND_LOCAL, proxy fails closed with 503
  const chatRes = await proxyWorker.fetch(
    new Request("https://proxy.example/llm/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hello" }] }),
    }),
    {
      UPSTREAM_BASE_URL: "https://api.otari.ai/api/v1",
      UPSTREAM_API_KEY: "test-key-never-leaked",
    }
  );
  assert.equal(chatRes.status, 503);
  const errBody = await chatRes.text();
  assert.equal(errBody.includes("test-key-never-leaked"), false);
});
