/**
 * Build (or --check) all five LeaseProof agentic web sites using the official build_network.mjs.
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const buildScript = path.resolve(rootDir, "../agentic-web-ref/skills/agentify-website/scripts/build_network.mjs");

const SITES = [
  { dir: "sites/harbor-lofts", hocon: "harbor_lofts.hocon" },
  { dir: "sites/attestor-vault", hocon: "attestor_vault.hocon" },
  { dir: "sites/oakwood-commons", hocon: "oakwood_commons.hocon" },
  { dir: "sites/shady-rentals", hocon: "shady_rentals.hocon" },
  { dir: "sites/renter-desk", hocon: "renter_desk.hocon" },
];

const checkFlag = process.argv.includes("--check") ? ["--check"] : [];

for (const site of SITES) {
  const hoconPath = path.join(rootDir, site.dir, site.hocon);
  const manifestPath = path.join(rootDir, site.dir, "agent-manifest.json");
  console.log(`\n=== Building ${site.dir} ===`);
  const res = spawnSync(
    process.execPath,
    [buildScript, hoconPath, "--manifest", manifestPath, ...checkFlag],
    { stdio: "inherit" }
  );
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}
