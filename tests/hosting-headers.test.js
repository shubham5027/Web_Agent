import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifySignedIdentity } from "../packages/nanda-trust-gate/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const SITES = [
  { dir: "renter-desk", origin: "https://renter-desk.vercel.app", network: "renter_desk" },
  { dir: "harbor-lofts", origin: "https://harbor-lofts.vercel.app", network: "harbor_lofts" },
  { dir: "attestor-vault", origin: "https://attestor-vault.vercel.app", network: "attestor_vault" },
  { dir: "oakwood-commons", origin: "https://oakwood-commons.vercel.app", network: "oakwood_commons" },
  { dir: "shady-rentals", origin: "https://shady-rentals.vercel.app", network: "shady_rentals" },
];

test("hosting-configs: all 5 sites have valid vercel.json, _headers, and signed agent-facts.json", async () => {
  for (const site of SITES) {
    const siteDir = path.join(rootDir, "sites", site.dir);

    const vercelRaw = await readFile(path.join(siteDir, "vercel.json"), "utf8");
    const vercel = JSON.parse(vercelRaw);
    assert.ok(Array.isArray(vercel.headers) && vercel.headers.length >= 3, `${site.dir} vercel.json headers`);

    const cfHeaders = await readFile(path.join(siteDir, "_headers"), "utf8");
    assert.match(cfHeaders, /Access-Control-Allow-Origin: \*/);
    assert.match(cfHeaders, /\/runtime\/sandbox-worker\.js/);
    assert.match(cfHeaders, /Content-Security-Policy:/);

    const factsRaw = await readFile(path.join(siteDir, ".well-known/agent-facts.json"), "utf8");
    const facts = JSON.parse(factsRaw);
    const verified = await verifySignedIdentity(facts, { expectedOrigin: site.origin });
    assert.equal(verified.ok, true, `${site.dir} agent-facts.json failed signature check: ${verified.reason}`);

    const manifestRaw = await readFile(path.join(siteDir, "agent-manifest.json"), "utf8");
    const manifest = JSON.parse(manifestRaw);
    assert.equal(manifest.networks[0].name, site.network);
    assert.equal(manifest.peer_policy.mode, "closed");
  }
});
