/**
 * WebCrypto ECDSA P-256 signature verification & SHA-256 integrity checks.
 * Zero-dependency ES module compatible with browsers and Node.js >= 22.
 */

const textEncoder = new TextEncoder();

function getSubtle() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto subtle API is unavailable in this environment.");
  }
  return subtle;
}

/**
 * Deterministic canonical JSON stringification (sorted object keys recursively).
 * @param {unknown} value
 * @returns {string}
 */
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

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof input === "string") return textEncoder.encode(input);
  return textEncoder.encode(canonicalStringify(input));
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(str) {
  if (typeof str !== "string" || !str.length) {
    throw new Error("Invalid base64url string");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Compute SHA-256 hex digest of a string, Uint8Array, or canonical JSON value.
 * @param {string | Uint8Array | unknown} input
 * @returns {Promise<string>}
 */
export async function sha256Hex(input) {
  const subtle = getSubtle();
  const digest = await subtle.digest("SHA-256", toBytes(input));
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Generate an ECDSA P-256 key pair for signing/verifying.
 * @returns {Promise<CryptoKeyPair>}
 */
export async function generateSigningKeyPair() {
  return getSubtle().generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
}

/**
 * Export a CryptoKey public key to JWK.
 * @param {CryptoKey} publicKey
 * @returns {Promise<JsonWebKey>}
 */
export async function exportPublicKeyJwk(publicKey) {
  const jwk = await getSubtle().exportKey("jwk", publicKey);
  const { kty, crv, x, y } = jwk;
  return { kty, crv, x, y, ext: true };
}

/**
 * Import an ECDSA P-256 JWK public key for verification.
 * @param {JsonWebKey} jwk
 * @returns {Promise<CryptoKey>}
 */
export async function importPublicKeyJwk(jwk) {
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.x || !jwk.y) {
    throw new Error("Invalid ECDSA P-256 public key JWK");
  }
  return getSubtle().importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"]
  );
}

/**
 * Sign a payload using ECDSA P-256 + SHA-256.
 * @param {unknown} payload
 * @param {CryptoKey} privateKey
 * @returns {Promise<string>} base64url signature
 */
export async function signPayload(payload, privateKey) {
  const sigBuffer = await getSubtle().sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    privateKey,
    toBytes(payload)
  );
  return bytesToBase64Url(new Uint8Array(sigBuffer));
}

/**
 * Verify an ECDSA P-256 + SHA-256 signature.
 * @param {unknown} payload
 * @param {string} signatureBase64Url
 * @param {CryptoKey | JsonWebKey} publicKeyOrJwk
 * @returns {Promise<boolean>}
 */
export async function verifyEcdsaSignature(payload, signatureBase64Url, publicKeyOrJwk) {
  try {
    if (typeof signatureBase64Url !== "string" || !signatureBase64Url.length) {
      return false;
    }
    const key =
      publicKeyOrJwk && typeof publicKeyOrJwk.type === "string"
        ? publicKeyOrJwk
        : await importPublicKeyJwk(publicKeyOrJwk);
    const sigBytes = base64UrlToBytes(signatureBase64Url);
    return await getSubtle().verify(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      key,
      sigBytes,
      toBytes(payload)
    );
  } catch {
    return false;
  }
}

function normalizeDigest(digest) {
  if (typeof digest !== "string") return "";
  return digest.replace(/^sha256:/i, "").trim().toLowerCase();
}

/**
 * Verify content against an expected SHA-256 hex digest.
 * @param {string | Uint8Array | unknown} content
 * @param {string} expectedDigest
 * @returns {Promise<{ ok: boolean, expected: string, actual: string }>}
 */
export async function verifyDigest(content, expectedDigest) {
  const expected = normalizeDigest(expectedDigest);
  const actual = await sha256Hex(content);
  if (!expected || expected.length !== 64) {
    return { ok: false, expected, actual };
  }
  // Constant-time-style comparison
  let diff = 0;
  for (let i = 0; i < 64; i += 1) {
    diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  }
  return { ok: diff === 0, expected, actual };
}

/**
 * Verify manifest text against expected SHA-256 digest.
 */
export async function verifyManifestIntegrity(manifestText, expectedDigest) {
  return verifyDigest(manifestText, expectedDigest);
}

/**
 * Verify network JSON text against expected SHA-256 digest.
 */
export async function verifyNetworkIntegrity(networkText, expectedDigest) {
  return verifyDigest(networkText, expectedDigest);
}

/**
 * Verify NANDA signed identity metadata (`/.well-known/agent-facts.json`).
 * @param {object} agentFacts
 * @param {object} [options]
 * @param {Record<string, JsonWebKey>} [options.trustedPublicKeys] - Optional map of origin/id -> JWK
 * @param {number} [options.now] - Epoch ms override for deterministic testing
 * @returns {Promise<{ ok: boolean, reason?: string, identity?: object }>}
 */
export async function verifySignedIdentity(agentFacts, options = {}) {
  if (!agentFacts || typeof agentFacts !== "object") {
    return { ok: false, reason: "Missing agent-facts identity metadata." };
  }

  const required = ["id", "name", "origin", "publicKey", "issuedAt", "expiresAt", "signature"];
  for (const field of required) {
    if (!agentFacts[field]) {
      return { ok: false, reason: `Missing required identity field: ${field}` };
    }
  }

  const nowMs = typeof options.now === "number" ? options.now : Date.now();
  const issuedMs = Date.parse(agentFacts.issuedAt);
  const expiresMs = Date.parse(agentFacts.expiresAt);
  if (!Number.isFinite(issuedMs) || !Number.isFinite(expiresMs)) {
    return { ok: false, reason: "Invalid issuedAt or expiresAt timestamp." };
  }
  if (nowMs > expiresMs) {
    return { ok: false, reason: "Peer identity signature has expired." };
  }
  if (issuedMs > nowMs + 60_000) {
    return { ok: false, reason: "Peer identity issuedAt is in the future." };
  }

  if (options.expectedOrigin && agentFacts.origin !== options.expectedOrigin) {
    return { ok: false, reason: `Identity origin mismatch: expected ${options.expectedOrigin}` };
  }

  // If a trusted key registry is supplied, require the key to match it.
  let verificationKey = agentFacts.publicKey;
  if (options.trustedPublicKeys && typeof options.trustedPublicKeys === "object") {
    const pinned = options.trustedPublicKeys[agentFacts.origin] || options.trustedPublicKeys[agentFacts.id];
    if (!pinned) {
      return { ok: false, reason: `No pinned public key for ${agentFacts.origin}` };
    }
    verificationKey = pinned;
  }

  const { signature, ...unsignedPayload } = agentFacts;
  const sigOk = await verifyEcdsaSignature(unsignedPayload, signature, verificationKey);
  if (!sigOk) {
    return { ok: false, reason: "ECDSA P-256 identity signature verification failed." };
  }

  return {
    ok: true,
    identity: {
      id: agentFacts.id,
      name: agentFacts.name,
      origin: agentFacts.origin,
      issuedAt: agentFacts.issuedAt,
      expiresAt: agentFacts.expiresAt,
    },
  };
}
