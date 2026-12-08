#!/usr/bin/env node
/**
 * Local static server for one LeaseProof site origin.
 *
 * Local stand-in for the official agentic-web-ref serve_site.mjs (not present
 * in this environment). Replicates its documented behavior:
 *   - static file serving with directory index.html resolution
 *   - Access-Control-Allow-Origin: * + Cache-Control: no-store on public
 *     agent files (agent-manifest.json, links.json, agent-mcp.json,
 *     *.network.json, .well-known/*, bridge/*)
 *   - restrictive CSP on /runtime/sandbox-worker.js
 *
 * Usage: node scripts/serve_site.mjs <site-dir> --host <host> --port <port>
 */
import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const siteDir = path.resolve(rootDir, args.find((a) => !a.startsWith("--")) || "sites/renter-desk");
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const host = opt("host", "localhost");
const port = Number(opt("port", "8080"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const AGENT_FILE = /(^|\/)(agent-manifest\.json|links\.json|agent-mcp\.json|[^/]*\.network\.json)$|^\/\.well-known\/|^\/bridge\//;
const SANDBOX_WORKER = /^\/runtime\/sandbox-worker\.js$/;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${host}:${port}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    let filePath = path.join(siteDir, pathname);
    if (!filePath.startsWith(siteDir)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    let st = await stat(filePath).catch(() => null);
    if (st?.isDirectory()) {
      filePath = path.join(filePath, "index.html");
      st = await stat(filePath).catch(() => null);
    }
    if (!st || !st.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
      return;
    }
    const headers = {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": st.size,
    };
    if (AGENT_FILE.test(pathname)) {
      headers["Access-Control-Allow-Origin"] = "*";
      headers["Cache-Control"] = "no-store";
    }
    if (SANDBOX_WORKER.test(pathname)) {
      headers["Content-Security-Policy"] =
        "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
    }
    res.writeHead(200, headers);
    createReadStream(filePath).pipe(res);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain" }).end(String(err));
  }
});

server.listen(port, host, () => {
  console.log(`Serving ${path.relative(rootDir, siteDir) || "."} at http://${host}:${port}/`);
});
