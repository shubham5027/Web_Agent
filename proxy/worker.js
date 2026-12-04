/**
 * LeaseProof Zero-Key Demo LLM Proxy (Cloudflare Worker)
 * Endpoint: /llm/v1/* (OpenAI-compatible publisher_funded router)
 *
 * Durable 24h IP/token rate limiting uses Cloudflare KV (`env.RATE_LIMIT_KV`).
 * If `RATE_LIMIT_KV` is not bound (e.g., local dev), requests are allowed only if
 * `ALLOW_UNBOUND_LOCAL === "true"` or otherwise fail-closed with a clear configuration error.
 */

const DEFAULT_DAILY_REQUEST_CAP = 100;
const DEFAULT_DAILY_TOKEN_CAP = 150_000;
const WINDOW_SECONDS = 86_400; // 24 hours

function corsHeaders(origin, allowedOriginsEnv) {
  const allowed = (allowedOriginsEnv || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin =
    allowed.includes("*") ? "*" : allowed.includes(origin) ? origin : allowed[0] || "null";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store",
  };
}

function jsonResponse(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    },
  });
}

async function checkAndIncrementQuota(env, clientIp) {
  const reqCap = Number(env.DAILY_REQUEST_CAP || DEFAULT_DAILY_REQUEST_CAP);
  const tokCap = Number(env.DAILY_TOKEN_CAP || DEFAULT_DAILY_TOKEN_CAP);

  if (!env.RATE_LIMIT_KV) {
    if (env.ALLOW_UNBOUND_LOCAL === "true") {
      return { ok: true, mode: "local_unbound_warning" };
    }
    return {
      ok: false,
      status: 503,
      error: "Durable rate limiting store (RATE_LIMIT_KV) is not configured.",
    };
  }

  const bucketKey = `rl:24h:${clientIp}`;
  const raw = await env.RATE_LIMIT_KV.get(bucketKey);
  const state = raw ? JSON.parse(raw) : { requests: 0, tokens: 0, resetAt: Date.now() + WINDOW_SECONDS * 1000 };

  if (Date.now() > state.resetAt) {
    state.requests = 0;
    state.tokens = 0;
    state.resetAt = Date.now() + WINDOW_SECONDS * 1000;
  }

  if (state.requests >= reqCap || state.tokens >= tokCap) {
    return {
      ok: false,
      status: 429,
      error: "24-hour demo proxy rate limit reached. Switch to Otari or BYOK in AI model settings.",
    };
  }

  state.requests += 1;
  await env.RATE_LIMIT_KV.put(bucketKey, JSON.stringify(state), { expirationTtl: WINDOW_SECONDS });
  return { ok: true, state, bucketKey, tokCap };
}

async function recordTokenUsage(env, quota, totalTokens) {
  if (!env.RATE_LIMIT_KV || !quota.bucketKey || !Number.isFinite(totalTokens)) return;
  quota.state.tokens += totalTokens;
  await env.RATE_LIMIT_KV.put(quota.bucketKey, JSON.stringify(quota.state), { expirationTtl: WINDOW_SECONDS });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin, env.ALLOWED_ORIGINS);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (!url.pathname.startsWith("/llm/v1")) {
      return jsonResponse({ error: "Not found. Expected /llm/v1/*." }, 404, headers);
    }

    const subPath = url.pathname.slice("/llm/v1".length) || "/";

    if (request.method === "GET" && subPath === "/models") {
      const modelId = env.UPSTREAM_MODEL || "alibaba/qwen3.8-flash";
      return jsonResponse(
        {
          object: "list",
          data: [{ id: modelId, object: "model", owned_by: "leaseproof-demo-proxy" }],
        },
        200,
        headers
      );
    }

    if (request.method !== "POST" || subPath !== "/chat/completions") {
      return jsonResponse({ error: "Unsupported route or method." }, 405, headers);
    }

    if (!env.UPSTREAM_API_KEY || !env.UPSTREAM_BASE_URL) {
      return jsonResponse(
        { error: "Demo proxy upstream credentials are not configured on this worker." },
        503,
        headers
      );
    }

    const clientIp = request.headers.get("CF-Connecting-IP") || "127.0.0.1";
    const quota = await checkAndIncrementQuota(env, clientIp);
    if (!quota.ok) {
      return jsonResponse({ error: quota.error }, quota.status, headers);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request body." }, 400, headers);
    }

    // Enforce publisher_funded model & token bounds; never forward client Authorization.
    const upstreamBody = {
      ...payload,
      model: env.UPSTREAM_MODEL || payload.model || "alibaba/qwen3.8-flash",
      max_tokens: Math.min(Number(payload.max_tokens || 1024), 2048),
    };

    try {
      const upstreamRes = await fetch(`${env.UPSTREAM_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.UPSTREAM_API_KEY}`,
        },
        body: JSON.stringify(upstreamBody),
      });

      if (!upstreamRes.ok) {
        return jsonResponse(
          { error: `Upstream inference returned HTTP ${upstreamRes.status}.` },
          upstreamRes.status >= 500 ? 502 : upstreamRes.status,
          headers
        );
      }

      if (upstreamBody.stream) {
        return new Response(upstreamRes.body, {
          status: 200,
          headers: {
            ...headers,
            "Content-Type": upstreamRes.headers.get("Content-Type") || "text/event-stream",
          },
        });
      }

      const data = await upstreamRes.json();
      if (data?.usage?.total_tokens) {
        await recordTokenUsage(env, quota, data.usage.total_tokens);
      }
      return jsonResponse(data, 200, headers);
    } catch {
      return jsonResponse({ error: "Upstream inference request failed." }, 502, headers);
    }
  },
};
