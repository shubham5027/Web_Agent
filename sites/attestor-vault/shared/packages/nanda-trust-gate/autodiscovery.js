/**
 * Peer autodiscovery for Open Agentic Web and NANDA agent-facts metadata.
 * Zero-dependency ES module compatible with browsers and Node.js >= 22.
 */

const LINK_TAG_RE = /<link\b([^>]*?)>/gi;
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

/**
 * Parse `<link rel="agent-manifest" href="...">` from an HTML string.
 * @param {string} html
 * @param {string} baseUrl
 * @returns {string | null}
 */
export function parseAgentManifestLink(html, baseUrl) {
  if (typeof html !== "string" || !html.trim()) return null;

  let match;
  LINK_TAG_RE.lastIndex = 0;
  while ((match = LINK_TAG_RE.exec(html)) !== null) {
    const attrs = {};
    const attrStr = match[1];
    let attrMatch;
    ATTR_RE.lastIndex = 0;
    while ((attrMatch = ATTR_RE.exec(attrStr)) !== null) {
      const key = attrMatch[1].toLowerCase();
      const val = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      attrs[key] = val;
    }
    const relTokens = (attrs.rel || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (relTokens.includes("agent-manifest") && attrs.href) {
      return resolveManifestUrl(baseUrl, attrs.href);
    }
  }
  return null;
}

/**
 * Resolve a manifest URL relative to a base URL.
 * @param {string} baseUrl
 * @param {string} [href="./agent-manifest.json"]
 * @returns {string | null}
 */
export function resolveManifestUrl(baseUrl, href = "./agent-manifest.json") {
  try {
    const resolved = new URL(href, baseUrl);
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") {
      return null;
    }
    return resolved.href;
  } catch {
    return null;
  }
}

/**
 * Resolve `/.well-known/agent-facts.json` for a given origin or URL.
 * @param {string} originOrUrl
 * @returns {string | null}
 */
export function resolveAgentFactsUrl(originOrUrl) {
  try {
    const parsed = new URL(originOrUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return `${parsed.origin}/.well-known/agent-facts.json`;
  } catch {
    return null;
  }
}

async function fetchJsonSafe(url, fetchImpl, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, status: res.status, reason: `HTTP ${res.status} fetching ${url}` };
    }
    try {
      const json = JSON.parse(text);
      return { ok: true, status: res.status, text, json };
    } catch {
      return { ok: false, status: res.status, reason: `Malformed JSON at ${url}` };
    }
  } catch (err) {
    return { ok: false, status: 0, reason: `Network error fetching ${url}: ${err?.message || "unknown"}` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Discover peer identity, manifest, and NANDA agent-facts safely.
 * Fails closed on malformed payloads or unreachable endpoints.
 * @param {string} targetUrl
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.html]
 * @param {number} [options.timeoutMs=8000]
 * @returns {Promise<{ ok: boolean, origin?: string, manifestUrl?: string, agentFactsUrl?: string, manifest?: object, manifestText?: string, agentFacts?: object, reason?: string }>}
 */
export async function discoverPeer(targetUrl, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { ok: false, reason: "No fetch implementation available for peer discovery." };
  }

  let parsedTarget;
  try {
    parsedTarget = new URL(targetUrl);
  } catch {
    return { ok: false, reason: "Invalid peer URL." };
  }

  const origin = parsedTarget.origin;
  const manifestUrl =
    (options.html ? parseAgentManifestLink(options.html, parsedTarget.href) : null) ||
    resolveManifestUrl(origin, "/agent-manifest.json");
  const agentFactsUrl = resolveAgentFactsUrl(origin);

  if (!manifestUrl || !agentFactsUrl) {
    return { ok: false, origin, reason: "Could not resolve manifest or agent-facts URL." };
  }

  const [manifestRes, factsRes] = await Promise.all([
    fetchJsonSafe(manifestUrl, fetchImpl, options.timeoutMs),
    fetchJsonSafe(agentFactsUrl, fetchImpl, options.timeoutMs),
  ]);

  if (!manifestRes.ok) {
    return { ok: false, origin, manifestUrl, agentFactsUrl, reason: manifestRes.reason };
  }
  if (!factsRes.ok) {
    return { ok: false, origin, manifestUrl, agentFactsUrl, reason: factsRes.reason };
  }

  return {
    ok: true,
    origin,
    manifestUrl,
    agentFactsUrl,
    manifest: manifestRes.json,
    manifestText: manifestRes.text,
    agentFacts: factsRes.json,
  };
}
