# `@leaseproof/nanda-trust-gate`

Zero-dependency, fail-closed peer identity and integrity verification package for Open Agentic Web sites using WebCrypto ECDSA P-256 and SHA-256.

## Installation

Copy `packages/nanda-trust-gate` or import directly as an ES module (Node.js >= 22 or modern browsers):

```js
import { createTrustGate } from "./packages/nanda-trust-gate/index.js";
```

## Trust Verification Lifecycle

1. **`beforePeerFetch(targetUrl)`** — Enforces the exact origin allowlist before any cross-origin request is made.
2. **`beforePeerRuns({ origin, agentFacts, manifestText, networkText })`** — Verifies:
   - Required NANDA identity fields (`id`, `name`, `origin`, `publicKey`, `issuedAt`, `expiresAt`, `signature`)
   - Signature expiration (`expiresAt`) and `issuedAt`
   - WebCrypto ECDSA P-256 signature over canonical JSON identity payload
   - SHA-256 digest of `agent-manifest.json` and `<network>.network.json`
3. **`beforeAction({ origin, action, peerVerified })`** — Blocks any action if the origin is not allowlisted or the peer has not passed `beforePeerRuns`.

## Configuration & Usage

```js
const gate = createTrustGate({
  allowedOrigins: ["https://harbor-lofts.example"],
  expectedDigests: {
    "https://harbor-lofts.example": {
      manifestSha256: "...",
      networkSha256: "...",
    },
  },
});

const fetchCheck = gate.beforePeerFetch("https://harbor-lofts.example/harbor_lofts");
if (!fetchCheck.allowed) throw new Error(fetchCheck.reason);

const runCheck = await gate.beforePeerRuns({
  origin: "https://harbor-lofts.example",
  agentFacts,
  manifestText,
  networkText,
});
if (!runCheck.allowed) throw new Error(runCheck.reason);
```

## Security Limitations

- Relies on pinned `expectedDigests` and/or `trustedPublicKeys` configured by the caller origin; self-signed `agent-facts.json` without a pinned digest or pinned issuer key only proves key possession, not real-world domain ownership.
- Browser CORS still governs network transport.

## Tests

```bash
node --test "tests/trust-gate.test.js"
```
