/**
 * Generate signed /.well-known/agent-facts.json for all five LeaseProof sites
 * using WebCrypto ECDSA P-256 so nanda-trust-gate verifies real HTTP identity files.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  exportPublicKeyJwk,
  generateSigningKeyPair,
  signPayload,
} from "../packages/nanda-trust-gate/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const SITES = [
  { dir: "renter-desk", id: "did:web:renter-desk.vercel.app", name: "LeaseProof Renter Desk", origin: "https://renter-desk.vercel.app" },
  { dir: "harbor-lofts", id: "did:web:harbor-lofts.vercel.app", name: "Harbor Lofts", origin: "https://harbor-lofts.vercel.app" },
  { dir: "attestor-vault", id: "did:web:attestor-vault.vercel.app", name: "Attestor Vault", origin: "https://attestor-vault.vercel.app" },
  { dir: "oakwood-commons", id: "did:web:oakwood-commons.vercel.app", name: "Oakwood Commons", origin: "https://oakwood-commons.vercel.app" },
  { dir: "shady-rentals", id: "did:web:shady-rentals.vercel.app", name: "Shady Rentals", origin: "https://shady-rentals.vercel.app" },
];

async function main() {
  const issuedAt = "2026-12-01T00:00:00.000Z";
  const expiresAt = "2027-12-01T00:00:00.000Z";

  for (const site of SITES) {
    const kp = await generateSigningKeyPair();
    const publicKey = await exportPublicKeyJwk(kp.publicKey);
    const unsigned = {
      id: site.id,
      name: site.name,
      origin: site.origin,
      publicKey,
      issuedAt,
      expiresAt,
    };
    const signed = {
      ...unsigned,
      signature: await signPayload(unsigned, kp.privateKey),
    };
    const wellKnownDir = path.join(rootDir, "sites", site.dir, ".well-known");
    await mkdir(wellKnownDir, { recursive: true });
    await writeFile(
      path.join(wellKnownDir, "agent-facts.json"),
      `${JSON.stringify(signed, null, 2)}\n`,
      "utf8"
    );
    console.log(`Generated ${site.dir}/.well-known/agent-facts.json`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
