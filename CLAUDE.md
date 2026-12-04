# CLAUDE.md — LeaseProof Engineering & Security Rules

## 1. Mission & Architecture
LeaseProof is a zero-leak, cross-origin tenant qualification and apartment viewing-booking ecosystem built on the Open Agentic Web MVP Profile 0.3 (`../agentic-web-ref`).

### Five Independent Origins
1. `sites/renter-desk` — Primary tenant UI, Neuro SAN assistant, Trust & Disclosure Inspector, model settings.
2. `sites/attestor-vault` — Mock bank & employment authority; issues WebCrypto ECDSA P-256 signed predicates (`income_tier_3x`, `employment_12m_plus`, `clean_ledger`).
3. `sites/harbor-lofts` — Verified Landlord A (2BR Harbor View, $2,400/mo).
4. `sites/oakwood-commons` — Verified Landlord B (2BR Oakwood Garden, $2,150/mo).
5. `sites/shady-rentals` — Adversarial landlord origin with tampered SHA-256 network digest and embedded prompt injection; must be blocked fail-closed before execution.

### Reusable Zero-Dependency Packages
- `packages/nanda-trust-gate`: Autodiscovery (`<link rel="agent-manifest">`, `/.well-known/agent-facts.json`), ECDSA P-256 signature verification, SHA-256 digest verification, and fail-closed lifecycle hooks (`beforePeerFetch`, `beforePeerRuns`, `beforeAction`).
- `packages/selective-disclosure-bridge`: ECDSA P-256 signed predicate issuance/verification and fail-closed `pii-firewall.js` inspecting outbound action arguments and `slyData`.

### Deterministic Core (`core/`)
- `core/eligibility.js` — Income-to-rent ratio, 3x rent check, employment tenure, predicate validation.
- `core/ranking.js` — Monthly total cost, move-in cost, deposits, utilities, pet fees, deterministic ranking.
- `core/booking.js` — Date/slot validation, conflict detection, deterministic booking receipts.
- **Rule:** Never use LLMs for arithmetic, date validation, eligibility math, or security enforcement.

## 2. Official Open Agentic Web Specification Rules
- **Runtime:** Copy `../agentic-web-ref/skills/agentify-website/runtime/` unmodified into each site's `runtime/` directory. Never rewrite or modify the official runtime engine.
- **Manifest (`agent-manifest.json`):**
  - `networks`: array of `{ name, front_man, hocon, description, tags, sample_queries }`.
  - `peer_policy`: `{ mode: "closed", deny_origins: [], note: "..." }`.
  - `allowed_peers`: explicit array of allowed origins.
  - `llm_router`: `{ base_url, mock, byok_router, publisher_funded? }`.
  - `actions`: `{ version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: [...] }` (tool names without `website_` prefix).
  - `linking`: `{ protocol: "nsdeploy-link/v1", exports: [...], imports: [], link_updates: { mode: "browser-local" } }`.
- **HOCON:** Use the browser runtime subset only (no `include`, no `${...}` substitutions; use `commondefs.replacement_strings` and `{placeholder}`). Reference partner sites by full network URL in `tools` and `link_labels`.
- **Build & Validate:**
  - `node ../agentic-web-ref/skills/agentify-website/scripts/build_network.mjs <site>/<network>.hocon --manifest <site>/agent-manifest.json`
  - `node ../agentic-web-ref/skills/agentify-website/scripts/build_network.mjs <site>/<network>.hocon --manifest <site>/agent-manifest.json --check`
- **Line Endings:** `.gitattributes` enforces `* text=auto eol=lf` for reproducible SHA-256 digests.

## 3. Security Non-Negotiables
1. **Fail Closed:** If verification is inconclusive, origin is not allowlisted, signature fails, or digest mismatches, block execution immediately.
2. **No Raw PII Cross-Origin:** Never transmit bank account numbers, IBANs, routing numbers, SSNs, PANs, exact balances, or API keys across origins or in `slyData`/action arguments.
3. **No Secret Leakage:** Never log raw sensitive values, API keys, or credentials in errors, traces, or console output. Never place API keys in URLs or cross-origin messages.
4. **Irreversible Actions:** `request_tour` must have `effect: "irreversible"` and require explicit user confirmation on the landlord's own origin.
5. **Testing:** Never mark a milestone complete without executing `node --test` and verifying real outputs.
