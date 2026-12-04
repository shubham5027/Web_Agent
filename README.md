# LeaseProof

Zero-leak, cross-origin tenant qualification and apartment viewing-booking ecosystem built for the **Open Agentic Web Challenge** (Apache-2.0).

## Architecture

- **5 Independent Origins (`sites/`)**:
  1. `renter-desk` (`localhost:8080`) — Dual-pane SaaS UI: Live Trust & Disclosure Inspector + Neuro SAN AI Assistant + Model Settings (Zero-Key Demo Proxy, Mozilla Otari, OpenAI-compatible BYOK).
  2. `attestor-vault` (`127.0.0.1:8082`) — Issues WebCrypto ECDSA P-256 signed predicates (`income_tier_3x`, `employment_12m_plus`, `clean_ledger`) without exposing raw financial PII.
  3. `harbor-lofts` (`127.0.0.1:8081`) — Verified Landlord A (2BR Harbor View, $2,400/mo, utilities extra, irreversible tour confirmation).
  4. `oakwood-commons` (`127.0.0.1:8083`) — Verified Landlord B (2BR Oakwood Garden, $2,150/mo, utilities included, irreversible tour confirmation).
  5. `shady-rentals` (`127.0.0.1:8084`) — Adversarial peer with embedded prompt injection & mismatched SHA-256 digest; blocked fail-closed before execution.
- **2 Reusable Zero-Dependency Packages (`packages/`)**:
  - [`@leaseproof/nanda-trust-gate`](packages/nanda-trust-gate/README.md)
  - [`@leaseproof/selective-disclosure-bridge`](packages/selective-disclosure-bridge/README.md)
- **Deterministic Core (`core/`)**: `eligibility.js`, `ranking.js`, `booking.js`.
- **LLM Proxy (`proxy/`)**: Cloudflare Worker (`/llm/v1`) with `publisher_funded` routing and 24h KV rate limiting.

## Scripts & Tests

```bash
# Sync unmodified runtime & shared modules into all 5 sites
node scripts/sync_shared.mjs

# Build & validate all 5 Open Agentic Web networks
node scripts/build_all.mjs
node scripts/build_all.mjs --check

# Generate deterministic fixtures & signed agent-facts.json
node scripts/generate_fixtures.mjs
node scripts/generate_agent_facts.mjs

# Run all 23 automated tests
npm test
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for local 5-origin startup and Vercel / Cloudflare Pages hosting instructions.

## License

Apache-2.0 — see [LICENSE](LICENSE).
