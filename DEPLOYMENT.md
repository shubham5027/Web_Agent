# LeaseProof Deployment & Demo Guide

## 1. Local 5-Origin Verification

Run each site on a separate origin using the official `serve_site.mjs` (which sets CORS headers on public agent files and CSP on `runtime/sandbox-worker.js`):

```bash
# Terminal 1: Renter Desk (Primary UI)
node ../agentic-web-ref/skills/agentify-website/scripts/serve_site.mjs sites/renter-desk --host localhost --port 8080

# Terminal 2: Harbor Lofts (Verified Landlord A)
node ../agentic-web-ref/skills/agentify-website/scripts/serve_site.mjs sites/harbor-lofts --host 127.0.0.1 --port 8081

# Terminal 3: Attestor Vault (Signed Predicate Authority)
node ../agentic-web-ref/skills/agentify-website/scripts/serve_site.mjs sites/attestor-vault --host 127.0.0.1 --port 8082

# Terminal 4: Oakwood Commons (Verified Landlord B)
node ../agentic-web-ref/skills/agentify-website/scripts/serve_site.mjs sites/oakwood-commons --host 127.0.0.1 --port 8083

# Terminal 5: Shady Rentals (Adversarial Tampered Peer)
node ../agentic-web-ref/skills/agentify-website/scripts/serve_site.mjs sites/shady-rentals --host 127.0.0.1 --port 8084
```

Open `http://localhost:8080/` in your browser.

## 2. Public HTTPS Deployment (5 Separate Origins)

Each directory in `sites/*` includes both `vercel.json` (Vercel) and `_headers` (Cloudflare Pages) configured with:
- `Access-Control-Allow-Origin: *` and `Cache-Control: no-store` on `agent-manifest.json`, `links.json`, `agent-mcp.json`, `*.network.json`, `.well-known/*`, and `bridge/*`.
- `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'` on `/runtime/sandbox-worker.js`.

### Steps for Public HTTPS Hosting
1. Deploy `attestor-vault`, `harbor-lofts`, `oakwood-commons`, and `shady-rentals` as 4 separate HTTPS projects (e.g. `npx wrangler pages deploy sites/<name>` or `vercel --prod sites/<name>`).
2. Update `sites/renter-desk/renter_desk.hocon` (`tools`, `link_labels`), `sites/renter-desk/agent-manifest.json` (`allowed_peers`, `deny_origins`), and `sites/renter-desk/links.json` with the deployed HTTPS URLs.
3. Update `CALLERS` in `harbor-lofts/bridge/bridge-actions.js`, `attestor-vault/bridge/bridge-actions.js`, and `oakwood-commons/bridge/bridge-actions.js` to the deployed `renter-desk` HTTPS origin.
4. Re-run `node scripts/build_all.mjs` and `node scripts/generate_agent_facts.mjs` (with the HTTPS origins), then deploy `sites/renter-desk` as the primary public URL.

## 3. Zero-Key LLM Proxy (`proxy/worker.js`)

Deploy `proxy/` as a Cloudflare Worker:
```bash
cd proxy
npx wrangler kv namespace create RATE_LIMIT_KV
# Add the KV binding ID to proxy/wrangler.toml
npx wrangler secret put UPSTREAM_API_KEY
npx wrangler deploy
```

Route `/llm/v1/*` on your `renter-desk` domain to this Worker.
