import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createTrustGate,
  discoverPeer,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  parseAgentManifestLink,
  resolveAgentFactsUrl,
  resolveManifestUrl,
  sha256Hex,
  signPayload,
  verifyManifestIntegrity,
  verifyNetworkIntegrity,
  verifySignedIdentity,
} from "../packages/nanda-trust-gate/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(
  await readFile(path.join(__dirname, "fixtures/generated.json"), "utf8")
);

test("nanda-trust-gate: valid manifest and network digests pass", async () => {
  const { manifestText, networkText, manifestSha256, networkSha256 } = fixtures.peers.harborLofts;
  const m = await verifyManifestIntegrity(manifestText, manifestSha256);
  const n = await verifyNetworkIntegrity(networkText, networkSha256);
  assert.equal(m.ok, true);
  assert.equal(n.ok, true);
});

test("nanda-trust-gate: tampered manifest and network digests are rejected", async () => {
  const { manifestText, networkText, manifestSha256, networkSha256 } = fixtures.peers.harborLofts;
  const m = await verifyManifestIntegrity(`${manifestText} `, manifestSha256);
  const n = await verifyNetworkIntegrity(networkText.replace("Leasing agent", "Tampered"), networkSha256);
  assert.equal(m.ok, false);
  assert.equal(n.ok, false);
});

test("nanda-trust-gate: valid ECDSA P-256 identity signature passes", async () => {
  const { agentFacts, origin } = fixtures.peers.harborLofts;
  const res = await verifySignedIdentity(agentFacts, {
    expectedOrigin: origin,
    now: fixtures.fixedNowMs,
  });
  assert.equal(res.ok, true);
  assert.equal(res.identity.origin, origin);
});

test("nanda-trust-gate: invalid ECDSA signature is rejected", async () => {
  const { agentFacts, origin } = fixtures.peers.harborLofts;
  const tamperedFacts = { ...agentFacts, name: "Fake Harbor Lofts" };
  const res = await verifySignedIdentity(tamperedFacts, {
    expectedOrigin: origin,
    now: fixtures.fixedNowMs,
  });
  assert.equal(res.ok, false);
  assert.match(res.reason, /signature/i);
});

test("nanda-trust-gate: expired identity signature is rejected", async () => {
  const kp = await generateSigningKeyPair();
  const pubJwk = await exportPublicKeyJwk(kp.publicKey);
  const unsigned = {
    id: "did:web:expired.example",
    name: "Expired Peer",
    origin: "https://expired.example",
    publicKey: pubJwk,
    issuedAt: "2025-01-01T00:00:00.000Z",
    expiresAt: "2025-06-01T00:00:00.000Z",
  };
  const expiredFacts = { ...unsigned, signature: await signPayload(unsigned, kp.privateKey) };
  const res = await verifySignedIdentity(expiredFacts, {
    expectedOrigin: "https://expired.example",
    now: fixtures.fixedNowMs,
  });
  assert.equal(res.ok, false);
  assert.match(res.reason, /expired/i);
});

test("nanda-trust-gate: missing identity fields are rejected", async () => {
  const res = await verifySignedIdentity({ id: "only-id" }, { now: fixtures.fixedNowMs });
  assert.equal(res.ok, false);
  assert.match(res.reason, /missing required identity field/i);
});

test("nanda-trust-gate: fail-closed lifecycle hooks block untrusted origins and tampered peers", async () => {
  const harbor = fixtures.peers.harborLofts;
  const shady = fixtures.peers.shadyRentals;

  const gate = createTrustGate({
    allowedOrigins: [harbor.origin, shady.origin],
    expectedDigests: {
      [harbor.origin]: {
        manifestSha256: harbor.manifestSha256,
        networkSha256: harbor.networkSha256,
      },
      [shady.origin]: {
        networkSha256: shady.expectedNetworkSha256,
      },
    },
    now: () => fixtures.fixedNowMs,
  });

  // Untrusted origin blocked at beforePeerFetch
  const unknownFetch = gate.beforePeerFetch("https://evil.example/agent");
  assert.equal(unknownFetch.allowed, false);

  // Trusted Harbor Lofts passes all 3 hooks
  assert.equal(gate.beforePeerFetch(`${harbor.origin}/harbor_lofts`).allowed, true);
  const harborRun = await gate.beforePeerRuns({
    origin: harbor.origin,
    agentFacts: harbor.agentFacts,
    manifestText: harbor.manifestText,
    networkText: harbor.networkText,
  });
  assert.equal(harborRun.allowed, true);
  assert.equal(gate.beforeAction({ origin: harbor.origin, action: "get_listings", peerVerified: true }).allowed, true);

  // Shady Rentals blocked at beforePeerRuns due to tampered network digest
  const shadyRun = await gate.beforePeerRuns({
    origin: shady.origin,
    agentFacts: shady.agentFacts,
    networkText: shady.tamperedNetworkText,
  });
  assert.equal(shadyRun.allowed, false);
  assert.match(shadyRun.reason, /mismatch/i);

  // Action on unverified/blocked peer is blocked fail-closed
  const shadyAction = gate.beforeAction({ origin: shady.origin, action: "get_listings", peerVerified: shadyRun.allowed });
  assert.equal(shadyAction.allowed, false);
  assert.ok(gate.getEvents().some((e) => e.origin === shady.origin && e.ok === false));
});

test("nanda-trust-gate: autodiscovery parses <link rel='agent-manifest'> and handles malformed peers", async () => {
  const html = `<html><head><link rel="agent-manifest" href="/custom/agent-manifest.json"></head></html>`;
  assert.equal(
    parseAgentManifestLink(html, "https://harbor-lofts.example/index.html"),
    "https://harbor-lofts.example/custom/agent-manifest.json"
  );
  assert.equal(resolveManifestUrl("https://harbor-lofts.example", "./agent-manifest.json"), "https://harbor-lofts.example/agent-manifest.json");
  assert.equal(resolveAgentFactsUrl("https://harbor-lofts.example/sub/page"), "https://harbor-lofts.example/.well-known/agent-facts.json");

  const malformedFetch = async () => new Response("{not-json", { status: 200 });
  const discovery = await discoverPeer("https://harbor-lofts.example", { fetchImpl: malformedFetch });
  assert.equal(discovery.ok, false);
  assert.match(discovery.reason, /malformed json/i);
});
