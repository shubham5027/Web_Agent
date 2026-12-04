/**
 * Signed eligibility predicate issuer using WebCrypto ECDSA P-256.
 * Zero-dependency ES module compatible with browsers and Node.js >= 22.
 */

const textEncoder = new TextEncoder();

export const ALLOWED_PREDICATES = Object.freeze([
  "income_tier_3x",
  "employment_12m_plus",
  "clean_ledger",
]);

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto subtle API is unavailable.");
  }
  return subtle;
}

export function canonicalStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`);
  return `{${entries.join(",")}}`;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Generate a fresh ECDSA P-256 issuer key pair.
 * @returns {Promise<CryptoKeyPair>}
 */
export async function generateIssuerKeyPair() {
  return getSubtle().generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
}

/**
 * Export key pair to JWK for deterministic demo fixtures.
 * @param {CryptoKeyPair} keyPair
 * @returns {Promise<{ publicKeyJwk: JsonWebKey, privateKeyJwk: JsonWebKey }>}
 */
export async function exportIssuerKeyPairJwk(keyPair) {
  const subtle = getSubtle();
  const pub = await subtle.exportKey("jwk", keyPair.publicKey);
  const priv = await subtle.exportKey("jwk", keyPair.privateKey);
  return {
    publicKeyJwk: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y, ext: true },
    privateKeyJwk: { kty: priv.kty, crv: priv.crv, x: priv.x, y: priv.y, d: priv.d, ext: true },
  };
}

/**
 * Import an ECDSA P-256 private key JWK for signing.
 * @param {JsonWebKey} privateKeyJwk
 * @returns {Promise<CryptoKey>}
 */
export async function importIssuerPrivateKeyJwk(privateKeyJwk) {
  return getSubtle().importKey(
    "jwk",
    privateKeyJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign"]
  );
}

/**
 * Issue a signed eligibility predicate claim.
 * @param {object} params
 * @param {string} params.predicate - One of ALLOWED_PREDICATES
 * @param {boolean} params.value - Boolean predicate outcome
 * @param {{ id: string, name: string, origin: string }} params.issuer
 * @param {CryptoKey} params.privateKey
 * @param {string} [params.subjectId="tenant-anonymous"]
 * @param {string} [params.tier] - Optional safe tier label (never raw numbers)
 * @param {number} [params.ttlSeconds=3600]
 * @param {number} [params.nowMs]
 * @param {string} [params.nonce]
 * @returns {Promise<object>}
 */
export async function issuePredicateClaim({
  predicate,
  value,
  issuer,
  privateKey,
  subjectId = "tenant-anonymous",
  tier,
  ttlSeconds = 3600,
  nowMs = Date.now(),
  nonce,
}) {
  if (!ALLOWED_PREDICATES.includes(predicate)) {
    throw new RangeError(`Unsupported predicate "${predicate}". Allowed: ${ALLOWED_PREDICATES.join(", ")}`);
  }
  if (typeof value !== "boolean") {
    throw new TypeError("Predicate value must be a boolean.");
  }
  if (!issuer || !issuer.id || !issuer.origin) {
    throw new TypeError("issuer.id and issuer.origin are required.");
  }

  const claimBody = {
    version: 1,
    predicate,
    value,
    ...(tier ? { tier: String(tier) } : {}),
    subjectId: String(subjectId),
    issuer: {
      id: String(issuer.id),
      name: String(issuer.name || issuer.id),
      origin: String(issuer.origin),
    },
    issuedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ttlSeconds * 1000).toISOString(),
    nonce: nonce || bytesToBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(12))),
  };

  const sigBuf = await getSubtle().sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    privateKey,
    textEncoder.encode(canonicalStringify(claimBody))
  );

  return {
    ...claimBody,
    signature: bytesToBase64Url(new Uint8Array(sigBuf)),
  };
}
