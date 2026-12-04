# `@leaseproof/selective-disclosure-bridge`

Zero-dependency selective disclosure package for issuing and verifying ECDSA P-256 signed eligibility predicates while blocking raw PII/secrets via a fail-closed firewall.

## Supported Predicates

- `income_tier_3x`
- `employment_12m_plus`
- `clean_ledger`

## Public API

- `generateIssuerKeyPair()`, `issuePredicateClaim(...)` (`issuer.js`)
- `verifyPredicateClaim(claim, { trustedIssuers, nowMs })` (`verifier.js`)
- `inspectPayload(payload)` (`pii-firewall.js`)
- `validateSafeDisclosure(payload, { trustedIssuers, nowMs })` (`index.js`)

## Security Boundaries

- **Fail-closed PII Firewall:** Blocks bank account numbers, IBANs, routing numbers, SSNs, Luhn-valid PANs, exact balances/incomes, and API keys/credentials in both field names and values without logging raw secrets.
- **No False-Positive Blanket Blocking:** Normal rental numbers (e.g., `monthlyRent: 2400`, `bedrooms: 2`) are explicitly allowed.
- **Cryptographic Verification:** Claims are signed with WebCrypto ECDSA P-256 over canonical JSON and checked against `trustedIssuers` and `expiresAt`.

## Tests

```bash
node --test "tests/selective-disclosure.test.js"
```
