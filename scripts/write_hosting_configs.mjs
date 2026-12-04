/**
 * Write Vercel (vercel.json) and Cloudflare Pages (_headers) configurations
 * for all five independent LeaseProof origins.
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const SITES = [
  "renter-desk",
  "harbor-lofts",
  "attestor-vault",
  "oakwood-commons",
  "shady-rentals",
];

const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

const VERCEL_CONFIG = {
  headers: [
    {
      source: "/(agent-manifest\\.json|links\\.json|agent-mcp\\.json|.*\\.network\\.json)",
      headers: [
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Cache-Control", value: "no-store" },
      ],
    },
    {
      source: "/(\\.well-known|bridge)/(.*)",
      headers: [
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Cache-Control", value: "no-store" },
      ],
    },
    {
      source: "/runtime/sandbox-worker\\.js",
      headers: [
        { key: "Content-Security-Policy", value: WORKER_CSP },
      ],
    },
  ],
};

const CLOUDFLARE_HEADERS = `/agent-manifest.json
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/links.json
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/agent-mcp.json
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/*.network.json
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/.well-known/*
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/bridge/*
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/runtime/sandbox-worker.js
  Content-Security-Policy: ${WORKER_CSP}
`;

async function main() {
  for (const site of SITES) {
    const dir = path.join(rootDir, "sites", site);
    await writeFile(path.join(dir, "vercel.json"), `${JSON.stringify(VERCEL_CONFIG, null, 2)}\n`, "utf8");
    await writeFile(path.join(dir, "_headers"), CLOUDFLARE_HEADERS, "utf8");
    console.log(`Wrote vercel.json and _headers -> sites/${site}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
