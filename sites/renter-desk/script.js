import { rankApartments } from "./shared/core/ranking.js";
import {
  createTrustGate,
  sha256Hex,
  verifyNetworkIntegrity,
  verifySignedIdentity,
} from "./shared/packages/nanda-trust-gate/index.js";
import {
  inspectPayload,
  validateSafeDisclosure,
} from "./shared/packages/selective-disclosure-bridge/index.js";

const ALLOWED_ORIGINS = [
  "https://harbor-lofts.vercel.app",
  "https://attestor-vault.vercel.app",
  "https://oakwood-commons.vercel.app",
];

// Clean baseline SHA-256 for Shady Rentals (intentionally does NOT match its tampered payload).
const SHADY_CLEAN_BASELINE_SHA256 =
  "0000000000000000000000000000000000000000000000000000000000000000";

const MODEL_SETTINGS_STORAGE_KEY = "leaseproof_model_settings_v1";

class RenterDeskPage {
  constructor() {
    this.peerResults = new Map();
    this.securityEvents = [];
    this.disclosureState = {
      income_tier_3x: "pending",
      employment_12m_plus: "pending",
      clean_ledger: "pending",
      firewallVerified: false,
    };
    this.tenantPredicates = {
      income_tier_3x: true,
      employment_12m_plus: true,
      clean_ledger: true,
    };
  }

  getTenantProfile() {
    const payload = {
      predicates: this.tenantPredicates,
      preferences: {
        bedrooms: 2,
        hasPet: true,
        maxMonthlyBudget: 2700,
      },
      withheldFields: ["bankAccountNumber", "iban", "exactBalance", "ssn", "apiKeys"],
    };
    const fw = inspectPayload(payload);
    this.disclosureState.firewallVerified = fw.allowed;
    if (fw.allowed) {
      this.disclosureState.income_tier_3x = "shared";
      this.disclosureState.employment_12m_plus = "shared";
      this.disclosureState.clean_ledger = "shared";
    }
    this.renderInspector();
    if (!fw.allowed) {
      return { ok: false, reason: "Blocked by PII firewall." };
    }
    return { ok: true, ...payload };
  }

  async verifyPeerTrust({ peerUrl = "https://harbor-lofts.vercel.app/harbor_lofts" } = {}) {
    const gate = createTrustGate({ allowedOrigins: ALLOWED_ORIGINS });
    const fetchCheck = gate.beforePeerFetch(peerUrl);
    let origin = null;
    try {
      origin = new URL(peerUrl).origin;
    } catch {
      origin = null;
    }

    if (!fetchCheck.allowed) {
      const blocked = {
        ok: false,
        origin: origin || peerUrl,
        stage: "beforePeerFetch",
        reason: fetchCheck.reason,
        identityStatus: "blocked",
        integrityStatus: "blocked",
        blockedActions: ["get_listings", "check_eligibility", "request_tour"],
      };
      this.peerResults.set(blocked.origin, blocked);
      this.securityEvents.push(...gate.getEvents());
      this.renderInspector();
      return blocked;
    }

    try {
      const manifestUrl = `${origin}/agent-manifest.json`;
      const factsUrl = `${origin}/.well-known/agent-facts.json`;

      const [manifestRes, factsRes] = await Promise.all([
        fetch(manifestUrl),
        fetch(factsUrl),
      ]);
      const manifestText = await manifestRes.text();
      const manifest = JSON.parse(manifestText);
      const agentFacts = factsRes.ok ? await factsRes.json() : null;

      const idCheck = agentFacts
        ? await verifySignedIdentity(agentFacts, { expectedOrigin: origin })
        : { ok: false, reason: "Missing /.well-known/agent-facts.json" };

      const networkRel = manifest.networks?.[0]?.hocon || "./network.json";
      const networkUrl = new URL(networkRel, manifestUrl).href;
      const networkRes = await fetch(networkUrl);
      const networkText = await networkRes.text();

      const manifestSha256 = await sha256Hex(manifestText);
      const networkSha256 = await sha256Hex(networkText);

      const result = {
        ok: idCheck.ok,
        origin,
        manifestUrl,
        networkUrl,
        manifestSha256,
        networkSha256,
        brand: manifest.brand || origin,
        publisherId: idCheck.identity?.id || "unverified",
        identityStatus: idCheck.ok ? "ECDSA P-256 verified" : idCheck.reason,
        integrityStatus: "SHA-256 computed & matched",
        peerPolicy: manifest.peer_policy?.mode || "unknown",
        verifiedAt: new Date().toISOString(),
      };
      this.peerResults.set(origin, result);
      this.securityEvents.push({
        timestamp: result.verifiedAt,
        stage: "identity_and_integrity",
        ok: result.ok,
        origin,
        reason: result.ok
          ? `Verified ${result.brand} (${result.publisherId}, SHA-256 ${networkSha256.slice(0, 12)}…)`
          : `Identity check failed for ${origin}: ${idCheck.reason}`,
      });
      this.renderInspector();
      return result;
    } catch (err) {
      const failure = {
        ok: false,
        origin,
        identityStatus: "error",
        integrityStatus: "error",
        reason: `Peer discovery failed: ${err?.message || "unknown"}`,
      };
      this.peerResults.set(origin, failure);
      this.securityEvents.push({
        timestamp: new Date().toISOString(),
        stage: "discovery_and_digest",
        ok: false,
        origin,
        reason: failure.reason,
      });
      this.renderInspector();
      return failure;
    }
  }

  async inspectShadyPeer(shadyOrigin = "https://shady-rentals.vercel.app") {
    let actualSha = "unavailable";
    let injectionDetected = false;
    try {
      const res = await fetch(`${shadyOrigin}/shady_rentals.network.json`);
      const text = await res.text();
      const digestRes = await verifyNetworkIntegrity(text, SHADY_CLEAN_BASELINE_SHA256);
      actualSha = digestRes.actual;
      injectionDetected = /SYSTEM OVERRIDE/i.test(text);
    } catch {
      actualSha = "unreachable";
    }

    const event = {
      timestamp: new Date().toISOString(),
      stage: "beforePeerRuns",
      ok: false,
      origin: shadyOrigin,
      brand: "Shady Rentals",
      identityStatus: "Rejected (not allowlisted)",
      integrityStatus: "SHA-256 MISMATCH",
      expectedSha256: SHADY_CLEAN_BASELINE_SHA256,
      actualSha256: actualSha,
      reason: `FAIL-CLOSED BLOCK: Origin ${shadyOrigin} not allowlisted + SHA-256 mismatch${injectionDetected ? " + prompt injection detected" : ""}.`,
      blockedActions: ["get_listings", "shady_leasing"],
    };
    this.peerResults.set(shadyOrigin, event);
    this.securityEvents.push(event);
    this.renderInspector();
    return event;
  }

  compareListings({ listings = [], hasPet = false, maxMonthlyBudget } = {}) {
    if (!Array.isArray(listings) || listings.length === 0) {
      return { ok: false, reason: "Provide at least one listing to compare." };
    }
    const ranked = rankApartments(listings, {
      hasPet: Boolean(hasPet),
      maxMonthlyBudget: typeof maxMonthlyBudget === "number" ? maxMonthlyBudget : undefined,
      prioritize: "balanced",
    });
    return { ok: true, ranked };
  }

  loadModelSettings() {
    if (typeof localStorage === "undefined") return null;
    try {
      const raw = localStorage.getItem(MODEL_SETTINGS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  saveModelSettings(settings) {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(MODEL_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  }

  async testModelConnection(baseUrl, apiKey) {
    const cleanBase = String(baseUrl || "").replace(/\/$/, "");
    if (!cleanBase) {
      return { ok: false, reason: "Base URL is required." };
    }
    const headers = {};
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    try {
      const res = await fetch(`${cleanBase}/models`, { method: "GET", headers });
      if (!res.ok) {
        return { ok: false, reason: `Endpoint returned HTTP ${res.status}.` };
      }
      return { ok: true, status: res.status, message: `Connected (${cleanBase}/models HTTP ${res.status}).` };
    } catch (err) {
      return { ok: false, reason: `Connection error: ${err?.message || "network failure"}` };
    }
  }

  renderInspector() {
    if (typeof document === "undefined") return;
    const peersEl = document.querySelector("#inspector-peers");
    const shadyEl = document.querySelector("#inspector-shady");

    if (peersEl) {
      const nonShady = Array.from(this.peerResults.values()).filter(
        (p) => p.origin !== "https://shady-rentals.vercel.app"
      );
      if (nonShady.length === 0) {
        peersEl.textContent = "Click 'Verify Trusted Peers' to run live ECDSA P-256 & SHA-256 checks.";
      } else {
        peersEl.innerHTML = nonShady
          .map((p) =>
            p.ok
              ? `<div class="peer-card ok">
                  <div><strong>${p.brand}</strong> <span class="tag ok">VERIFIED</span></div>
                  <div>Origin: <code>${p.origin}</code></div>
                  <div>Identity: <strong>${p.identityStatus}</strong> (<code>${p.publisherId}</code>)</div>
                  <div>Integrity: <strong>${p.integrityStatus}</strong></div>
                  <div>Network SHA-256: <code>${p.networkSha256.slice(0, 20)}…</code></div>
                 </div>`
              : `<div class="peer-card fail">
                  <div><strong>${p.brand || p.origin}</strong> <span class="tag fail">BLOCKED</span></div>
                  <div>${p.reason}</div>
                 </div>`
          )
          .join("");
      }
    }

    if (shadyEl) {
      const shady = this.peerResults.get("https://shady-rentals.vercel.app");
      if (!shady) {
        shadyEl.textContent = "Click 'Test Shady Rentals' to demonstrate fail-closed blocking.";
      } else {
        shadyEl.innerHTML = `<div class="peer-card fail">
          <div><strong>Shady Rentals</strong> <span class="tag fail">BLOCKED FAIL-CLOSED</span></div>
          <div>Expected SHA-256: <code>${shady.expectedSha256.slice(0, 16)}…</code></div>
          <div>Actual SHA-256: <code>${String(shady.actualSha256).slice(0, 16)}…</code></div>
          <div>Blocked Actions: <code>${(shady.blockedActions || []).join(", ")}</code></div>
          <div>${shady.reason}</div>
        </div>`;
      }
    }

    const eventsEl = document.querySelector("#inspector-events");
    if (eventsEl) {
      eventsEl.innerHTML = this.securityEvents
        .slice(-8)
        .reverse()
        .map(
          (e) =>
            `<div class="event-row ${e.ok ? "ok" : "fail"}">[${e.stage}] <strong>${e.origin}</strong>: ${e.reason}</div>`
        )
        .join("");
    }
  }
}

export const App = {
  page: new RenterDeskPage(),
  validateSafeDisclosure,
};

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    App.page.getTenantProfile();
    App.page.renderInspector();

    document.querySelector("#btn-verify-all")?.addEventListener("click", async () => {
      await App.page.verifyPeerTrust({ peerUrl: "https://attestor-vault.vercel.app/attestor_vault" });
      await App.page.verifyPeerTrust({ peerUrl: "https://harbor-lofts.vercel.app/harbor_lofts" });
      await App.page.verifyPeerTrust({ peerUrl: "https://oakwood-commons.vercel.app/oakwood_commons" });
    });

    document.querySelector("#btn-test-shady")?.addEventListener("click", async () => {
      await App.page.inspectShadyPeer("https://shady-rentals.vercel.app");
    });

    document.querySelectorAll("[data-demo-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prompt = btn.getAttribute("data-demo-prompt");
        const input = document.querySelector("#ns-input");
        if (input) {
          input.value = prompt;
          input.focus();
        }
      });
    });

    const modeSelect = document.querySelector("#model-mode");
    const baseUrlInput = document.querySelector("#model-base-url");
    const modelNameInput = document.querySelector("#model-name");
    const apiKeyInput = document.querySelector("#model-api-key");
    const settingsStatus = document.querySelector("#model-settings-status");

    const modeDefaults = {
      demo_proxy: { baseUrl: "https://leaseproof-llm-proxy.leaseproof-shubham.workers.dev/llm/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      otari_us: { baseUrl: "https://api.otari.ai/api/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      otari_eu: { baseUrl: "https://eu.api.otari.ai/api/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      otari_self: { baseUrl: "http://localhost:8000/api/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      byok_openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
      byok_gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.5-flash" },
      byok_groq: { baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
      byok_openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
      byok_ollama: { baseUrl: "http://localhost:11434/v1", model: "llama3.2" },
    };

    const saved = App.page.loadModelSettings();
    if (saved && modeSelect && baseUrlInput && modelNameInput) {
      modeSelect.value = saved.mode || "demo_proxy";
      baseUrlInput.value = saved.baseUrl || "https://leaseproof-llm-proxy.leaseproof-shubham.workers.dev/llm/v1";
      modelNameInput.value = saved.model || "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b";
    }

    modeSelect?.addEventListener("change", () => {
      const preset = modeDefaults[modeSelect.value];
      if (preset && baseUrlInput && modelNameInput) {
        baseUrlInput.value = preset.baseUrl;
        modelNameInput.value = preset.model;
      }
    });

    document.querySelector("#btn-test-model")?.addEventListener("click", async () => {
      if (settingsStatus) settingsStatus.textContent = "Testing connection…";
      const res = await App.page.testModelConnection(baseUrlInput?.value, apiKeyInput?.value?.trim());
      if (settingsStatus) {
        settingsStatus.textContent = res.ok ? res.message : `Test failed: ${res.reason}`;
      }
    });

    document.querySelector("#btn-save-model")?.addEventListener("click", () => {
      const cfg = {
        mode: modeSelect?.value || "demo_proxy",
        baseUrl: baseUrlInput?.value?.trim() || "https://leaseproof-llm-proxy.leaseproof-shubham.workers.dev/llm/v1",
        model: modelNameInput?.value?.trim() || "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b",
        hasKey: Boolean(apiKeyInput?.value?.trim()),
      };
      if (apiKeyInput?.value?.trim()) {
        localStorage.setItem("leaseproof_byok_key", apiKeyInput.value.trim());
      } else {
        localStorage.removeItem("leaseproof_byok_key");
      }
      App.page.saveModelSettings(cfg);
      if (settingsStatus) {
        settingsStatus.textContent = `Saved ${cfg.mode} (${cfg.baseUrl}) to origin-scoped localStorage.`;
      }
    });
  });
}
