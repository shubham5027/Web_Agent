/**
 * Synchronize the unmodified official Open Agentic Web runtime, deterministic core,
 * and zero-dependency security packages into each site directory so every site
 * is a self-contained static origin.
 */

import { cp, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const refRuntimeDir = path.resolve(rootDir, "../agentic-web-ref/skills/agentify-website/runtime");
const sitesDir = path.join(rootDir, "sites");

async function syncSite(sitePath) {
  // 1. Copy unmodified official runtime
  const targetRuntime = path.join(sitePath, "runtime");
  await rm(targetRuntime, { recursive: true, force: true });
  await cp(refRuntimeDir, targetRuntime, { recursive: true });

  // 2. Copy shared core/ and packages/ into site's shared/ folder for browser ES imports
  const targetShared = path.join(sitePath, "shared");
  await rm(targetShared, { recursive: true, force: true });
  await mkdir(targetShared, { recursive: true });
  await cp(path.join(rootDir, "core"), path.join(targetShared, "core"), { recursive: true });
  await cp(path.join(rootDir, "packages"), path.join(targetShared, "packages"), { recursive: true });
}

async function main() {
  const args = process.argv.slice(2);
  let targets = args;
  if (targets.length === 0) {
    const entries = await readdir(sitesDir, { withFileTypes: true });
    targets = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  }

  for (const siteName of targets) {
    const sitePath = path.join(sitesDir, siteName);
    await mkdir(sitePath, { recursive: true });
    await syncSite(sitePath);
    console.log(`Synced runtime & shared modules -> sites/${siteName}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
