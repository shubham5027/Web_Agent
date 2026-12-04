/**
 * @leaseproof/selective-disclosure-bridge
 * Signed eligibility predicate issuance, verification, and fail-closed PII firewall.
 */

import {
  ALLOWED_PREDICATES,
  canonicalStringify,
  exportIssuerKeyPairJwk,
  generateIssuerKeyPair,
  importIssuerPrivateKeyJwk,
  issuePredicateClaim,
} from "./issuer.js";
import { verifyPredicateClaim } from "./verifier.js";
import { inspectPayload } from "./pii-firewall.js";

/**
 * Validate an outbound disclosure payload (action arguments + optional slyData).
 * 1. Runs fail-closed PII firewall over the entire payload.
 * 2. If `claims` are present, cryptographically verifies each signed predicate claim.
 * @param {object} payload
 * @param {object} [options]
 * @param {Record<string, CryptoKey | JsonWebKey>} [options.trustedIssuers]
 * @param {number} [options.nowMs]
 * @returns {Promise<{ allowed: boolean, reason?: string, violations: Array<object>, verifiedClaims: Array<object> }>}
 */
export async function validateSafeDisclosure(payload, options = {}) {
  const firewallResult = inspectPayload(payload);
  if (!firewallResult.allowed) {
    return {
      allowed: false,
      reason: `Blocked by PII firewall: ${firewallResult.violations.map((v) => v.category).join(", ")}`,
      violations: firewallResult.violations,
      verifiedClaims: [],
    };
  }

  const verifiedClaims = [];
  const claims = Array.isArray(payload?.claims)
    ? payload.claims
    : Array.isArray(payload?.slyData?.claims)
      ? payload.slyData.claims
      : [];

  if (claims.length > 0) {
    for (const claim of claims) {
      const res = await verifyPredicateClaim(claim, {
        trustedIssuers: options.trustedIssuers || {},
        nowMs: options.nowMs,
      });
      if (!res.valid) {
        return {
          allowed: false,
          reason: `Invalid predicate claim: ${res.reason}`,
          violations: [{ path: "$.claims", category: "invalid_claim", reason: res.reason }],
          verifiedClaims,
        };
      }
      verifiedClaims.push(res);
    }
  }

  return {
    allowed: true,
    violations: [],
    verifiedClaims,
  };
}

export {
  ALLOWED_PREDICATES,
  canonicalStringify,
  exportIssuerKeyPairJwk,
  generateIssuerKeyPair,
  importIssuerPrivateKeyJwk,
  issuePredicateClaim,
  verifyPredicateClaim,
  inspectPayload,
};
