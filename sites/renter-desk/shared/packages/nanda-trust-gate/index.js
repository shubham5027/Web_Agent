/**
 * @leaseproof/nanda-trust-gate
 * Fail-closed peer identity, signature, and integrity verification gate.
 */

import { discoverPeer, parseAgentManifestLink, resolveAgentFactsUrl, resolveManifestUrl } from "./autodiscovery.js";
import {
  canonicalStringify,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  importPublicKeyJwk,
  sha256Hex,
  signPayload,
  verifyDigest,
  verifyEcdsaSignature,
  verifyManifestIntegrity,
  verifyNetworkIntegrity,
  verifySignedIdentity,
} from "./crypto-verify.js";

/**
 * Create a fail-closed Trust Gate enforcing allowlists, signed identity, and SHA-256 digests.
 * @param {object} [policy]
 * @param {string[]} [policy.allowedOrigins=[]]
 * @param {Record<string, JsonWebKey>} [policy.trustedPublicKeys]
 * @param {Record<string, { manifestSha256?: string, networkSha256?: string }>} [policy.expectedDigests={}]
 * @param {() => number} [policy.now]
 */
export function createTrustGate(policy = {}) {
  const allowedOrigins = new Set(Array.isArray(policy.allowedOrigins) ? policy.allowedOrigins : []);
  const expectedDigests = policy.expectedDigests || {};
  const trustedPublicKeys = policy.trustedPublicKeys || null;
  const nowFn = typeof policy.now === "function" ? policy.now : () => Date.now();
  const events = [];

  function record(stage, ok, origin, reason, details = {}) {
    const entry = {
      timestamp: new Date(nowFn()).toISOString(),
      stage,
      ok,
      origin: origin || "unknown",
      reason: reason || (ok ? "verified" : "blocked"),
      ...details,
    };
    events.push(entry);
    return entry;
  }

  function extractOrigin(urlOrOrigin) {
    try {
      return new URL(urlOrOrigin).origin;
    } catch {
      return null;
    }
  }

  /**
   * Lifecycle hook 1: Enforce origin allowlist before any cross-origin fetch.
   * @param {string} targetUrl
   * @returns {{ allowed: boolean, origin: string | null, reason?: string }}
   */
  function beforePeerFetch(targetUrl) {
    const origin = extractOrigin(targetUrl);
    if (!origin) {
      record("beforePeerFetch", false, null, "Invalid peer URL.");
      return { allowed: false, origin: null, reason: "Invalid peer URL." };
    }
    if (!allowedOrigins.has(origin)) {
      const reason = `Origin ${origin} is not in allowedOrigins.`;
      record("beforePeerFetch", false, origin, reason);
      return { allowed: false, origin, reason };
    }
    record("beforePeerFetch", true, origin, "Origin allowlisted.");
    return { allowed: true, origin };
  }

  /**
   * Lifecycle hook 2: Verify signed identity, manifest digest, and network digest before running a peer network.
   * @param {object} peerArtifacts
   * @param {string} peerArtifacts.origin
   * @param {object} peerArtifacts.agentFacts
   * @param {string} peerArtifacts.manifestText
   * @param {string} peerArtifacts.networkText
   * @returns {Promise<{ allowed: boolean, reason?: string, identity?: object, digests?: object }>}
   */
  async function beforePeerRuns(peerArtifacts) {
    const origin = peerArtifacts?.origin;
    if (!origin || !allowedOrigins.has(origin)) {
      const reason = `Origin ${origin || "unknown"} is not allowlisted.`;
      record("beforePeerRuns", false, origin, reason);
      return { allowed: false, reason };
    }

    const idCheck = await verifySignedIdentity(peerArtifacts.agentFacts, {
      expectedOrigin: origin,
      trustedPublicKeys,
      now: nowFn(),
    });
    if (!idCheck.ok) {
      record("beforePeerRuns", false, origin, idCheck.reason);
      return { allowed: false, reason: idCheck.reason };
    }

    const expected = expectedDigests[origin];
    if (!expected) {
      const reason = `No expected digest configured for ${origin} (fail-closed).`;
      record("beforePeerRuns", false, origin, reason);
      return { allowed: false, reason };
    }

    const digests = {};
    if (expected.manifestSha256) {
      if (typeof peerArtifacts.manifestText !== "string") {
        const reason = "Missing manifestText for digest verification.";
        record("beforePeerRuns", false, origin, reason);
        return { allowed: false, reason };
      }
      const mRes = await verifyManifestIntegrity(peerArtifacts.manifestText, expected.manifestSha256);
      digests.manifest = mRes;
      if (!mRes.ok) {
        const reason = `Manifest SHA-256 mismatch for ${origin}: expected ${mRes.expected}, got ${mRes.actual}.`;
        record("beforePeerRuns", false, origin, reason, { expected: mRes.expected, actual: mRes.actual });
        return { allowed: false, reason, digests };
      }
    }

    if (expected.networkSha256) {
      if (typeof peerArtifacts.networkText !== "string") {
        const reason = "Missing networkText for digest verification.";
        record("beforePeerRuns", false, origin, reason);
        return { allowed: false, reason };
      }
      const nRes = await verifyNetworkIntegrity(peerArtifacts.networkText, expected.networkSha256);
      digests.network = nRes;
      if (!nRes.ok) {
        const reason = `Network SHA-256 mismatch for ${origin}: expected ${nRes.expected}, got ${nRes.actual}.`;
        record("beforePeerRuns", false, origin, reason, { expected: nRes.expected, actual: nRes.actual });
        return { allowed: false, reason, digests };
      }
    }

    record("beforePeerRuns", true, origin, "Identity signature and SHA-256 digests verified.", {
      identityId: idCheck.identity.id,
    });
    return { allowed: true, identity: idCheck.identity, digests };
  }

  /**
   * Lifecycle hook 3: Enforce origin & peer verification before dispatching an action.
   * @param {object} actionContext
   * @param {string} actionContext.origin
   * @param {string} actionContext.action
   * @param {boolean} [actionContext.peerVerified]
   * @returns {{ allowed: boolean, reason?: string }}
   */
  function beforeAction(actionContext) {
    const { origin, action, peerVerified } = actionContext || {};
    if (!origin || !allowedOrigins.has(origin)) {
      const reason = `Action "${action || "unknown"}" blocked: origin ${origin || "unknown"} not allowlisted.`;
      record("beforeAction", false, origin, reason, { action });
      return { allowed: false, reason };
    }
    if (peerVerified !== true) {
      const reason = `Action "${action || "unknown"}" blocked: peer ${origin} has not passed trust verification.`;
      record("beforeAction", false, origin, reason, { action });
      return { allowed: false, reason };
    }
    record("beforeAction", true, origin, `Action "${action}" permitted.`, { action });
    return { allowed: true };
  }

  return {
    beforePeerFetch,
    beforePeerRuns,
    beforeAction,
    getEvents: () => [...events],
  };
}

export {
  discoverPeer,
  parseAgentManifestLink,
  resolveAgentFactsUrl,
  resolveManifestUrl,
  canonicalStringify,
  exportPublicKeyJwk,
  generateSigningKeyPair,
  importPublicKeyJwk,
  sha256Hex,
  signPayload,
  verifyDigest,
  verifyEcdsaSignature,
  verifyManifestIntegrity,
  verifyNetworkIntegrity,
  verifySignedIdentity,
};
