/**
 * Signed eligibility predicate verifier using WebCrypto ECDSA P-256.
 * Zero-dependency ES module compatible with browsers and Node.js >= 22.
 */

import { ALLOWED_PREDICATES, canonicalStringify } from "./issuer.js";

const textEncoder = new TextEncoder();

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto subtle API is unavailable.");
  }
  return subtle;
}

function base64UrlToBytes(str) {
  if (typeof str !== "string" || !str.length) {
    throw new Error("Invalid signature encoding");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importPublicKey(keyOrJwk) {
  if (keyOrJwk && typeof keyOrJwk.type === "string") {
    return keyOrJwk;
  }
  if (!keyOrJwk || keyOrJwk.kty !== "EC" || keyOrJwk.crv !== "P-256") {
    throw new Error("Invalid ECDSA P-256 public key");
  }
  return getSubtle().importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: keyOrJwk.x, y: keyOrJwk.y, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"]
  );
}

/**
 * Verify a signed eligibility predicate claim.
 * Fails closed on untrusted issuers, unknown predicates, expired claims, or invalid signatures.
 * @param {object} claim
 * @param {object} options
 * @param {Record<string, CryptoKey | JsonWebKey>} options.trustedIssuers - Map of issuer.id or issuer.origin -> public key
 * @param {number} [options.nowMs]
 * @returns {Promise<{ valid: boolean, reason?: string, predicate?: string, value?: boolean, issuer?: object }>}
 */
export async function verifyPredicateClaim(claim, options = {}) {
  if (!claim || typeof claim !== "object") {
    return { valid: false, reason: "Claim must be an object." };
  }

  const { signature, ...claimBody } = claim;
  if (!signature || typeof signature !== "string") {
    return { valid: false, reason: "Missing claim signature." };
  }

  if (!ALLOWED_PREDICATES.includes(claimBody.predicate)) {
    return { valid: false, reason: `Invalid or unsupported predicate: ${String(claimBody.predicate)}` };
  }

  if (typeof claimBody.value !== "boolean") {
    return { valid: false, reason: "Claim value must be boolean." };
  }

  const issuerId = claimBody.issuer?.id;
  const issuerOrigin = claimBody.issuer?.origin;
  if (!issuerId || !issuerOrigin) {
    return { valid: false, reason: "Missing issuer identity." };
  }

  const trustedIssuers = options.trustedIssuers || {};
  const trustedKey = trustedIssuers[issuerId] || trustedIssuers[issuerOrigin];
  if (!trustedKey) {
    return { valid: false, reason: `Untrusted issuer: ${issuerId} (${issuerOrigin})` };
  }

  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const issuedMs = Date.parse(claimBody.issuedAt);
  const expiresMs = Date.parse(claimBody.expiresAt);
  if (!Number.isFinite(issuedMs) || !Number.isFinite(expiresMs)) {
    return { valid: false, reason: "Invalid issuedAt or expiresAt timestamp." };
  }
  if (nowMs > expiresMs) {
    return { valid: false, reason: `Predicate claim ${claimBody.predicate} has expired.` };
  }
  if (issuedMs > nowMs + 60_000) {
    return { valid: false, reason: "Predicate claim issuedAt is in the future." };
  }

  try {
    const cryptoKey = await importPublicKey(trustedKey);
    const sigBytes = base64UrlToBytes(signature);
    const ok = await getSubtle().verify(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      cryptoKey,
      sigBytes,
      textEncoder.encode(canonicalStringify(claimBody))
    );
    if (!ok) {
      return { valid: false, reason: "ECDSA P-256 signature verification failed." };
    }
  } catch {
    return { valid: false, reason: "Signature verification error." };
  }

  return {
    valid: true,
    predicate: claimBody.predicate,
    value: claimBody.value,
    tier: claimBody.tier,
    issuer: claimBody.issuer,
  };
}
