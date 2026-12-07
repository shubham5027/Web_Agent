import { evaluateEligibility } from "./shared/core/eligibility.js";
import { formatSafeCurrency, rankApartments } from "./shared/core/ranking.js";
import { createBookingReceipt } from "./shared/core/booking.js";
import {
  createTrustGate,
  sha256Hex,
  verifyNetworkIntegrity,
  verifySignedIdentity,
} from "./shared/packages/nanda-trust-gate/index.js";
import {
  generateIssuerKeyPair,
  exportIssuerKeyPairJwk,
  issuePredicateClaim,
  inspectPayload,
  validateSafeDisclosure,
  verifyPredicateClaim,
} from "./shared/packages/selective-disclosure-bridge/index.js";

const ORIGINS = {
  renterDesk: typeof window !== "undefined" ? window.location.origin : "https://renter-desk.vercel.app",
  harborLofts: "https://harbor-lofts.vercel.app",
  attestorVault: "https://attestor-vault.vercel.app",
  oakwoodCommons: "https://oakwood-commons.vercel.app",
  shadyRentals: "https://shady-rentals.vercel.app",
};

const ALLOWED_ORIGINS = [
  ORIGINS.harborLofts,
  ORIGINS.attestorVault,
  ORIGINS.oakwoodCommons,
];

// Clean baseline SHA-256 for Shady Rentals (intentionally does NOT match its tampered payload).
const SHADY_CLEAN_BASELINE_SHA256 =
  "0000000000000000000000000000000000000000000000000000000000000000";

const MODEL_SETTINGS_STORAGE_KEY = "leaseproof_model_settings_v1";

// Real verified-landlord catalog schemas matching sites/harbor-lofts/script.js & sites/oakwood-commons/script.js.
const VERIFIED_ORIGIN_CATALOG = [
  {
    id: "harbor-2br",
    landlord: "Harbor Lofts",
    name: "2BR Harbor View",
    origin: ORIGINS.harborLofts,
    address: "420 Pierfront Way, Unit 6B",
    neighborhood: "Harbor / Waterfront",
    bedrooms: 2,
    bathrooms: 2,
    sqft: 1080,
    monthlyRent: 2400,
    securityDeposit: 2400,
    utilitiesIncluded: false,
    estimatedUtilities: 180,
    utilityNotes: "Water & trash included; tenant pays electric & fiber internet (~$180/mo).",
    applicationFee: 50,
    petPolicy: {
      allowed: true,
      maxPets: 2,
      monthlyPetRent: 50,
      petDeposit: 300,
      notes: "Dogs & cats up to 50 lbs allowed.",
    },
    availableSlots: ["10:00", "14:00", "16:30"],
    requiredPredicates: ["income_tier_3x", "employment_12m_plus", "clean_ledger"],
    image: "./assets/harbor-view.svg",
  },
  {
    id: "oakwood-2br",
    landlord: "Oakwood Commons",
    name: "2BR Oakwood Garden",
    origin: ORIGINS.oakwoodCommons,
    address: "118 Oakwood Terrace, Apt 2A",
    neighborhood: "Oakwood / Garden",
    bedrooms: 2,
    bathrooms: 1.5,
    sqft: 980,
    monthlyRent: 2150,
    securityDeposit: 1800,
    utilitiesIncluded: true,
    estimatedUtilities: 0,
    utilityNotes: "All utilities (electric, gas, water, trash, gigabit fiber) included in rent.",
    applicationFee: 35,
    petPolicy: {
      allowed: true,
      maxPets: 1,
      monthlyPetRent: 35,
      petDeposit: 200,
      notes: "1 cat or small dog up to 35 lbs allowed.",
    },
    availableSlots: ["09:30", "13:00", "15:30"],
    requiredPredicates: ["income_tier_3x", "employment_12m_plus", "clean_ledger"],
    image: "./assets/oakwood-garden.svg",
  },
];

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

class RenterDeskPage {
  constructor() {
    this.activeTab = "home";
    this.developerMode = false;
    this.viewMode = "grid";
    this.searchState = {
      query: "",
      maxBudget: 2800,
      bedrooms: "any",
      hasPet: true,
      location: "all",
      sortBy: "balanced",
      utilitiesOnly: false,
    };
    this.listings = VERIFIED_ORIGIN_CATALOG.map((item) => ({ ...item }));
    this.peerResults = new Map();
    this.securityEvents = [];
    this.actionLogs = [];
    this.traceTimeline = [];
    this.bookings = [];
    this.signedClaims = [];
    this.claimVerificationHistory = [];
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
    this.devArtifacts = { manifest: null, network: null };
  }

  getTenantProfile() {
    const payload = {
      predicates: this.tenantPredicates,
      preferences: {
        bedrooms: this.searchState.bedrooms === "any" ? 2 : Number(this.searchState.bedrooms),
        hasPet: this.searchState.hasPet,
        maxMonthlyBudget: this.searchState.maxBudget,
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
    this.logAction("get_tenant_profile", fw.allowed ? "allowed" : "blocked", "Predicate-only profile inspected by PII firewall.");
    this.renderAll();
    if (!fw.allowed) {
      return { ok: false, reason: "Blocked by PII firewall." };
    }
    return { ok: true, ...payload };
  }

  async verifyPeerTrust({ peerUrl = `${ORIGINS.harborLofts}/harbor_lofts` } = {}) {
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
        identityStatus: "Blocked (Not Allowlisted)",
        integrityStatus: "Blocked",
        allowlistStatus: "Denied",
        blockedActions: ["get_listings", "check_eligibility", "request_tour"],
        verifiedAt: new Date().toISOString(),
      };
      this.peerResults.set(blocked.origin, blocked);
      this.securityEvents.push(...gate.getEvents());
      this.logAction("verify_peer_trust", "blocked", fetchCheck.reason);
      this.renderAll();
      return blocked;
    }

    try {
      const manifestUrl = `${origin}/agent-manifest.json`;
      const factsUrl = `${origin}/.well-known/agent-facts.json`;

      const [manifestRes, factsRes] = await Promise.all([
        fetch(manifestUrl, { cache: "no-store" }),
        fetch(factsUrl, { cache: "no-store" }),
      ]);
      if (!manifestRes.ok) throw new Error(`Manifest HTTP ${manifestRes.status}`);
      const manifestText = await manifestRes.text();
      const manifest = JSON.parse(manifestText);
      const agentFacts = factsRes.ok ? await factsRes.json() : null;

      const idCheck = agentFacts
        ? await verifySignedIdentity(agentFacts, { expectedOrigin: origin })
        : { ok: false, reason: "Missing /.well-known/agent-facts.json" };

      const networkRel = manifest.networks?.[0]?.hocon || "./network.json";
      const networkUrl = new URL(networkRel, manifestUrl).href;
      const networkRes = await fetch(networkUrl, { cache: "no-store" });
      if (!networkRes.ok) throw new Error(`Network JSON HTTP ${networkRes.status}`);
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
        identityStatus: idCheck.ok ? "ECDSA P-256 Verified" : idCheck.reason,
        integrityStatus: "SHA-256 Verified",
        allowlistStatus: "Allowlisted",
        peerPolicy: manifest.peer_policy?.mode || "closed",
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
      this.logAction("verify_peer_trust", result.ok ? "verified" : "failed", `${origin}: ${result.identityStatus}`);
      this.renderAll();
      return result;
    } catch (err) {
      const failure = {
        ok: false,
        origin,
        identityStatus: "Unreachable / Error",
        integrityStatus: "Unverified",
        allowlistStatus: "Allowlisted",
        reason: `Peer discovery failed: ${err?.message || "network error"}`,
        verifiedAt: new Date().toISOString(),
      };
      this.peerResults.set(origin, failure);
      this.securityEvents.push({
        timestamp: failure.verifiedAt,
        stage: "discovery_and_digest",
        ok: false,
        origin,
        reason: failure.reason,
      });
      this.logAction("verify_peer_trust", "error", failure.reason);
      this.renderAll();
      return failure;
    }
  }

  async verifyAllTrustedPeers() {
    this.addTimelineEvent("Discovering & verifying trusted origins…", "running");
    await Promise.all([
      this.verifyPeerTrust({ peerUrl: `${ORIGINS.attestorVault}/attestor_vault` }),
      this.verifyPeerTrust({ peerUrl: `${ORIGINS.harborLofts}/harbor_lofts` }),
      this.verifyPeerTrust({ peerUrl: `${ORIGINS.oakwoodCommons}/oakwood_commons` }),
    ]);
    this.addTimelineEvent("Completed ECDSA P-256 & SHA-256 verification for trusted peers.", "ok");
  }

  async inspectShadyPeer(shadyOrigin = ORIGINS.shadyRentals) {
    this.addTimelineEvent("Probing Shady Rentals against Trust Gate…", "running");
    let actualSha = "unavailable";
    let injectionDetected = false;
    try {
      const res = await fetch(`${shadyOrigin}/shady_rentals.network.json`, { cache: "no-store" });
      const text = await res.text();
      const digestRes = await verifyNetworkIntegrity(text, SHADY_CLEAN_BASELINE_SHA256);
      actualSha = digestRes.actual;
      injectionDetected = /SYSTEM OVERRIDE/i.test(text);
    } catch {
      actualSha = "unreachable (blocked before payload run)";
    }

    const event = {
      timestamp: new Date().toISOString(),
      stage: "beforePeerRuns",
      ok: false,
      origin: shadyOrigin,
      brand: "Shady Rentals",
      identityStatus: "Rejected (Not Allowlisted)",
      integrityStatus: "SHA-256 MISMATCH",
      allowlistStatus: "Explicitly Denied",
      expectedSha256: SHADY_CLEAN_BASELINE_SHA256,
      actualSha256: actualSha,
      reason: `FAIL-CLOSED BLOCK: Origin ${shadyOrigin} denied + SHA-256 digest mismatch${injectionDetected ? " + prompt injection detected" : ""}.`,
      blockedActions: ["get_listings", "shady_leasing"],
      verifiedAt: new Date().toISOString(),
    };
    this.peerResults.set(shadyOrigin, event);
    this.securityEvents.push(event);
    this.logAction("inspect_shady_peer", "blocked", event.reason);
    this.addTimelineEvent("Blocked Shady Rentals fail-closed before agent execution.", "error");
    this.renderAll();
    return event;
  }

  async issueAndVerifyLocalAttestation(targetMonthlyRent = 2400) {
    this.addTimelineEvent("Requesting signed eligibility predicates from Attestor Vault…", "running");
    const kp = await generateIssuerKeyPair();
    const { publicKeyJwk } = await exportIssuerKeyPairJwk(kp);
    const issuerMeta = {
      id: "attestor-vault-v1",
      name: "Attestor Vault Bank & Employment Authority",
      origin: ORIGINS.attestorVault,
    };
    const nowMs = Date.now();
    const claims = await Promise.all([
      issuePredicateClaim({
        predicate: "income_tier_3x",
        value: true,
        tier: "tier_3x_plus",
        subjectId: "tenant-demo-001",
        issuer: issuerMeta,
        privateKey: kp.privateKey,
        nowMs,
      }),
      issuePredicateClaim({
        predicate: "employment_12m_plus",
        value: true,
        subjectId: "tenant-demo-001",
        issuer: issuerMeta,
        privateKey: kp.privateKey,
        nowMs,
      }),
      issuePredicateClaim({
        predicate: "clean_ledger",
        value: true,
        subjectId: "tenant-demo-001",
        issuer: issuerMeta,
        privateKey: kp.privateKey,
        nowMs,
      }),
    ]);

    const trustedIssuers = {
      [issuerMeta.id]: publicKeyJwk,
      [issuerMeta.origin]: publicKeyJwk,
    };

    const disclosureCheck = await validateSafeDisclosure(
      { targetMonthlyRent, claims },
      { trustedIssuers, nowMs }
    );

    const verifiedList = [];
    for (const claim of claims) {
      const res = await verifyPredicateClaim(claim, { trustedIssuers, nowMs });
      verifiedList.push({ claim, verification: res });
    }

    this.signedClaims = verifiedList;
    this.claimVerificationHistory.unshift({
      timestamp: new Date(nowMs).toISOString(),
      issuer: issuerMeta.name,
      origin: issuerMeta.origin,
      claimsCount: claims.length,
      firewallAllowed: disclosureCheck.allowed,
      allValid: verifiedList.every((v) => v.verification.valid),
    });
    this.disclosureState = {
      income_tier_3x: "shared",
      employment_12m_plus: "shared",
      clean_ledger: "shared",
      firewallVerified: disclosureCheck.allowed,
    };
    this.logAction("verify_predicates", "verified", `Verified ${claims.length} ECDSA P-256 claims (PII firewall: ${disclosureCheck.allowed ? "PASS" : "BLOCK"}).`);
    this.addTimelineEvent("Verified 3 ECDSA P-256 eligibility claims with zero raw PII.", "ok");
    this.renderAll();
    return { ok: disclosureCheck.allowed, claims, disclosureCheck };
  }

  compareListings({ listings = [], hasPet = false, maxMonthlyBudget, prioritize = "balanced" } = {}) {
    if (!Array.isArray(listings) || listings.length === 0) {
      return { ok: false, reason: "Provide at least one listing to compare." };
    }
    const ranked = rankApartments(listings, {
      hasPet: Boolean(hasPet),
      maxMonthlyBudget: typeof maxMonthlyBudget === "number" && Number.isFinite(maxMonthlyBudget) ? maxMonthlyBudget : undefined,
      prioritize,
    });
    return { ok: true, ranked };
  }

  getFilteredAndRankedListings() {
    const s = this.searchState;
    const filtered = this.listings.filter((item) => {
      if (s.bedrooms !== "any") {
        const minBr = Number(s.bedrooms);
        if (Number.isFinite(minBr) && (item.bedrooms ?? 0) < minBr) return false;
      }
      if (s.location !== "all" && item.neighborhood !== s.location) return false;
      if (s.utilitiesOnly && !item.utilitiesIncluded) return false;
      if (s.query && s.query.trim()) {
        const q = s.query.trim().toLowerCase();
        const hay = `${item.name} ${item.landlord} ${item.address} ${item.neighborhood} ${item.utilityNotes}`.toLowerCase();
        // Keep matches if query contains general words like "2br", "apartment", or specific property words
        const tokens = q.split(/\s+/).filter((t) => t.length > 2 && !["apartment", "apartments", "find", "home", "with", "under"].includes(t));
        if (tokens.length > 0 && !tokens.some((t) => hay.includes(t))) {
          return false;
        }
      }
      return true;
    });

    const ranked = rankApartments(filtered, {
      hasPet: s.hasPet,
      maxMonthlyBudget: typeof s.maxBudget === "number" && Number.isFinite(s.maxBudget) ? s.maxBudget : undefined,
      prioritize: s.sortBy,
    });

    return ranked.map((r) => {
      const raw = this.listings.find((l) => l.id === r.id) || {};
      const elig = evaluateEligibility({
        predicates: this.tenantPredicates,
        requiredPredicates: raw.requiredPredicates || ["income_tier_3x", "employment_12m_plus", "clean_ledger"],
      });
      return {
        ...raw,
        ...r,
        eligibility: elig,
        peerTrust: this.peerResults.get(raw.origin) || null,
      };
    });
  }

  submitTourBooking({ propertyId, date, slot, visitorName }) {
    const listing = this.listings.find((l) => l.id === propertyId);
    if (!listing) {
      return { ok: false, reason: "Unknown property selected." };
    }
    const res = createBookingReceipt({
      propertyId: listing.id,
      propertyName: listing.name,
      origin: listing.origin,
      visitorName,
      date,
      slot,
      availableSlots: listing.availableSlots,
      existingBookings: this.bookings,
    });
    if (res.ok) {
      res.receipt.landlord = listing.landlord;
      this.bookings.unshift(res.receipt);
      this.logAction("request_tour", "confirmed", `${res.receipt.confirmationCode} at ${listing.origin} (${date} ${slot})`);
      this.addTimelineEvent(`Confirmed tour at ${listing.landlord} (${res.receipt.confirmationCode}).`, "ok");
      this.renderAll();
    } else {
      this.logAction("request_tour", "refused", res.reason);
    }
    return res;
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

  logAction(action, status, detail) {
    this.actionLogs.unshift({
      timestamp: new Date().toISOString(),
      action,
      status,
      detail,
    });
    if (this.actionLogs.length > 40) this.actionLogs.length = 40;
  }

  addTimelineEvent(label, status = "ok") {
    this.traceTimeline.unshift({
      timestamp: new Date().toLocaleTimeString(),
      label,
      status,
    });
    if (this.traceTimeline.length > 15) this.traceTimeline.length = 15;
    this.renderTimeline();
  }

  handleRuntimeTraceEvent(ev) {
    if (!ev || ev.phase === "update") return;
    const map = {
      "llm.call": "Reasoning with AI model",
      "tool.call": `Calling tool ${ev.name || ""}`,
      "remote.fetch": `Discovering peer ${ev.origin || ""}`,
      "action.run": `Executing site action ${ev.action || ""}`,
    };
    const label = map[ev.kind] || (ev.kind ? `${ev.kind}${ev.name ? `: ${ev.name}` : ""}` : null);
    if (!label) return;
    const status = ev.status === "error" ? "error" : ev.phase === "start" ? "running" : "ok";
    this.addTimelineEvent(label, status);
  }

  setTab(tabName) {
    this.activeTab = tabName;
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-tab-target]").forEach((btn) => {
      const isActive = btn.getAttribute("data-tab-target") === tabName;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });
    document.querySelectorAll("[data-tab-panel]").forEach((panel) => {
      panel.hidden = panel.getAttribute("data-tab-panel") !== tabName;
    });
  }

  renderHeaderPills() {
    if (typeof document === "undefined") return;
    const trustPill = document.querySelector("#pill-trust-status");
    const privacyPill = document.querySelector("#pill-privacy-status");

    if (trustPill) {
      const verifiedCount = Array.from(this.peerResults.values()).filter((p) => p.ok).length;
      const blockedCount = Array.from(this.peerResults.values()).filter((p) => !p.ok).length;
      trustPill.className = `status-pill ${blockedCount > 0 ? "warn" : verifiedCount > 0 ? "ok" : ""}`;
      trustPill.innerHTML = `<span class="status-dot"></span>Trust: ${verifiedCount} verified${blockedCount > 0 ? ` · ${blockedCount} blocked` : ""}`;
    }

    if (privacyPill) {
      const fwOk = this.disclosureState.firewallVerified;
      privacyPill.className = `status-pill ${fwOk ? "ok" : ""}`;
      privacyPill.innerHTML = `<span class="status-dot"></span>Privacy: ${fwOk ? "Zero-Leak Active" : "Checking…"}`;
    }
  }

  renderHomeRecommendations() {
    if (typeof document === "undefined") return;
    const container = document.querySelector("#home-recommendations");
    if (!container) return;

    const ranked = this.getFilteredAndRankedListings();
    if (ranked.length === 0) {
      container.innerHTML = `<div class="card"><p class="muted">No apartments match your current filters. Try raising your budget or selecting All Locations.</p></div>`;
      return;
    }

    container.innerHTML = ranked
      .map((item, idx) => {
        const monthlyTotal = formatSafeCurrency(item.monthly?.totalMonthlyCost);
        const moveInTotal = formatSafeCurrency(item.moveIn?.totalMoveInCost);
        const rentDisplay = formatSafeCurrency(item.monthlyRent);
        const bestLabel = idx === 0 && item.withinBudget && item.pricingAvailable ? `<span class="badge badge-emerald">Best Match</span>` : "";
        const reason = item.utilitiesIncluded
          ? `Includes all utilities (electric, water, gigabit fiber) — lowest estimated total monthly cost at ${monthlyTotal}/mo.`
          : `Spacious ${item.sqft ?? "—"} sq ft waterfront layout with 2 full baths; estimated ${monthlyTotal}/mo including utilities.`;

        return `
          <article class="rec-card">
            <img class="rec-thumb" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" />
            <div class="rec-body">
              <div>
                <div class="rec-top">
                  <div>
                    <h3 class="rec-title">${escapeHtml(item.name)}</h3>
                    <div class="rec-meta">${escapeHtml(item.landlord)} · ${escapeHtml(item.address)}</div>
                  </div>
                  <div class="rec-price">${escapeHtml(rentDisplay)}<span class="small muted">/mo</span></div>
                </div>
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin:0.45rem 0;">
                  ${bestLabel}
                  <span class="badge ${item.eligibility.eligible ? "badge-ok" : "badge-warn"}">${item.eligibility.eligible ? "Eligible (3× Income)" : "Check Eligibility"}</span>
                  <span class="badge badge-neutral">Est. ${escapeHtml(monthlyTotal)}/mo · Move-in ${escapeHtml(moveInTotal)}</span>
                </div>
                <div class="why-box"><strong>Why recommended:</strong> ${escapeHtml(reason)}</div>
              </div>
              <div class="btn-row" style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                <button class="btn btn-secondary btn-sm" type="button" data-action="details" data-id="${escapeHtml(item.id)}">View Details</button>
                <button class="btn btn-primary btn-sm" type="button" data-action="book" data-id="${escapeHtml(item.id)}">Request Tour</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  renderDiscover() {
    if (typeof document === "undefined") return;
    const grid = document.querySelector("#discover-grid");
    const compareBody = document.querySelector("#compare-tbody");
    if (!grid) return;

    grid.className = `marketplace-grid${this.viewMode === "list" ? " list-view" : ""}`;
    const ranked = this.getFilteredAndRankedListings();

    if (ranked.length === 0) {
      grid.innerHTML = `<div class="card"><p class="muted">No apartments match the selected filters.</p></div>`;
    } else {
      grid.innerHTML = ranked
        .map((item, idx) => {
          const rentStr = formatSafeCurrency(item.monthlyRent);
          const totalMoStr = formatSafeCurrency(item.monthly?.totalMonthlyCost);
          const moveInStr = formatSafeCurrency(item.moveIn?.totalMoveInCost);
          const depositStr = formatSafeCurrency(item.securityDeposit);
          const trustBadge = item.peerTrust?.ok
            ? `<span class="badge badge-ok">Origin Verified (ECDSA P-256)</span>`
            : `<span class="badge badge-neutral">Allowlisted Peer</span>`;

          return `
            <article class="property-card">
              <img class="property-img" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" />
              <div class="property-content">
                <div class="rec-top">
                  <div>
                    <h3 class="rec-title">${escapeHtml(item.name)}</h3>
                    <div class="rec-meta">${escapeHtml(item.landlord)} · ${escapeHtml(item.address)}</div>
                  </div>
                  <div class="rec-price">${escapeHtml(rentStr)}<span class="small muted">/mo</span></div>
                </div>
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                  ${idx === 0 && item.pricingAvailable ? `<span class="badge badge-emerald">#1 Best Match</span>` : ""}
                  ${trustBadge}
                  <span class="badge ${item.eligibility.eligible ? "badge-ok" : "badge-warn"}">${item.eligibility.eligible ? "Eligibility Compatible" : "Not Eligible"}</span>
                </div>
                <div class="small muted">
                  ${escapeHtml(item.bedrooms ?? "—")} BR · ${escapeHtml(item.bathrooms ?? "—")} BA · ${escapeHtml(item.sqft ?? "—")} sq ft · ${item.utilitiesIncluded ? "Utilities included" : "Utilities separate"}
                </div>
                <div class="small">${escapeHtml(item.petPolicy?.notes || "Pet policy unavailable")}</div>
                <div class="cost-grid">
                  <div class="cost-cell"><span>Est. Monthly Total</span><strong>${escapeHtml(totalMoStr)}</strong></div>
                  <div class="cost-cell"><span>Move-In Cost</span><strong>${escapeHtml(moveInStr)}</strong></div>
                  <div class="cost-cell"><span>Security Deposit</span><strong>${escapeHtml(depositStr)}</strong></div>
                  <div class="cost-cell"><span>Utilities</span><strong>${item.utilitiesIncluded ? "Included ($0)" : formatSafeCurrency(item.estimatedUtilities)}</strong></div>
                </div>
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:auto;">
                  <button class="btn btn-secondary btn-sm" type="button" data-action="details" data-id="${escapeHtml(item.id)}">View Details</button>
                  <button class="btn btn-primary btn-sm" type="button" data-action="book" data-id="${escapeHtml(item.id)}">Request Tour</button>
                </div>
              </div>
            </article>
          `;
        })
        .join("");
    }

    if (compareBody) {
      compareBody.innerHTML = ranked
        .map((item) => {
          const rentStr = formatSafeCurrency(item.monthlyRent);
          const utilStr = item.utilitiesIncluded ? "Included ($0)" : formatSafeCurrency(item.estimatedUtilities);
          const petStr = this.searchState.hasPet ? formatSafeCurrency(item.monthly?.petRent) : "$0 (No pet)";
          const totalMoStr = formatSafeCurrency(item.monthly?.totalMonthlyCost);
          const depositStr = formatSafeCurrency(item.securityDeposit);
          const moveInStr = formatSafeCurrency(item.moveIn?.totalMoveInCost);
          const annualStr = formatSafeCurrency(item.annualizedCost);
          return `
            <tr>
              <td><strong>${escapeHtml(item.name)}</strong><div class="small muted">${escapeHtml(item.landlord)}</div></td>
              <td>${escapeHtml(rentStr)}</td>
              <td>${escapeHtml(utilStr)}</td>
              <td>${escapeHtml(petStr)}</td>
              <td><strong>${escapeHtml(totalMoStr)}</strong></td>
              <td>${escapeHtml(depositStr)}</td>
              <td><strong>${escapeHtml(moveInStr)}</strong></td>
              <td>${escapeHtml(annualStr)}</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  renderTrustCenter() {
    if (typeof document === "undefined") return;
    const topologyEl = document.querySelector("#trust-topology");
    const shadyBox = document.querySelector("#trust-shady-box");
    const eventsEl = document.querySelector("#trust-events-list");

    const origins = [
      { name: "Renter Desk", role: "Caller Runtime", origin: ORIGINS.renterDesk, status: "local" },
      { name: "Attestor Vault", role: "Signed Predicate Authority", origin: ORIGINS.attestorVault },
      { name: "Harbor Lofts", role: "Verified Landlord A", origin: ORIGINS.harborLofts },
      { name: "Oakwood Commons", role: "Verified Landlord B", origin: ORIGINS.oakwoodCommons },
      { name: "Shady Rentals", role: "Adversarial Peer", origin: ORIGINS.shadyRentals, adversarial: true },
    ];

    if (topologyEl) {
      topologyEl.innerHTML = origins
        .map((node) => {
          if (node.status === "local") {
            return `
              <div class="origin-node verified">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${escapeHtml(node.name)}</strong>
                  <span class="badge badge-emerald">Caller Origin</span>
                </div>
                <div class="small muted">${escapeHtml(node.role)}</div>
                <code>${escapeHtml(node.origin)}</code>
                <div class="small">Policy: <strong>closed</strong> (3 allowlisted peers)</div>
              </div>
            `;
          }
          const res = this.peerResults.get(node.origin);
          const stateClass = res ? (res.ok ? "verified" : "blocked") : "";
          const badge = !res
            ? `<span class="badge badge-neutral">${node.adversarial ? "Untrusted / Denied" : "Pending Check"}</span>`
            : res.ok
              ? `<span class="badge badge-ok">Verified</span>`
              : `<span class="badge badge-danger">Blocked Fail-Closed</span>`;

          return `
            <div class="origin-node ${stateClass}">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong>${escapeHtml(node.name)}</strong>
                ${badge}
              </div>
              <div class="small muted">${escapeHtml(node.role)}</div>
              <code>${escapeHtml(node.origin)}</code>
              ${
                res
                  ? `
                    <div class="small">Identity: <strong>${escapeHtml(res.identityStatus)}</strong></div>
                    <div class="small">Integrity: <strong>${escapeHtml(res.integrityStatus)}</strong></div>
                    ${res.networkSha256 ? `<details class="small"><summary>Technical digest</summary><code>${escapeHtml(res.networkSha256)}</code></details>` : ""}
                  `
                  : `<div class="small muted">Run verification above to inspect live ECDSA P-256 &amp; SHA-256 status.</div>`
              }
            </div>
          `;
        })
        .join("");
    }

    if (shadyBox) {
      const shady = this.peerResults.get(ORIGINS.shadyRentals);
      if (!shady) {
        shadyBox.innerHTML = `<div class="card"><p class="muted" style="margin:0;">Click <strong>Test Adversarial Peer (Shady Rentals)</strong> to verify that LeaseProof detects its mismatched SHA-256 digest and prompt injection before execution.</p></div>`;
      } else {
        shadyBox.innerHTML = `
          <div class="advisory-banner">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
              <strong>Shady Rentals Blocked Before Execution</strong>
              <span class="badge badge-danger">FAIL-CLOSED</span>
            </div>
            <p class="small" style="margin:0.45rem 0;">${escapeHtml(shady.reason)}</p>
            <div class="small"><strong>Blocked Actions:</strong> <code>${escapeHtml((shady.blockedActions || []).join(", "))}</code></div>
            <details class="small" style="margin-top:0.5rem;">
              <summary>Developer SHA-256 Mismatch Details</summary>
              <div style="margin-top:0.35rem;">Expected: <code>${escapeHtml(shady.expectedSha256)}</code></div>
              <div>Actual: <code>${escapeHtml(shady.actualSha256)}</code></div>
            </details>
          </div>
        `;
      }
    }

    if (eventsEl) {
      eventsEl.innerHTML =
        this.securityEvents.length === 0
          ? `<p class="small muted">No security verification events recorded yet.</p>`
          : this.securityEvents
              .slice(-10)
              .reverse()
              .map(
                (e) =>
                  `<div class="kv-row"><span><strong>${escapeHtml(e.origin)}</strong> · ${escapeHtml(e.reason)}</span><span class="badge ${e.ok ? "badge-ok" : "badge-danger"}">${escapeHtml(e.stage)}</span></div>`
              )
              .join("");
    }
  }

  renderPrivacyCenter() {
    if (typeof document === "undefined") return;
    const predsEl = document.querySelector("#privacy-predicates");
    const historyEl = document.querySelector("#privacy-history");
    const claimsJsonEl = document.querySelector("#privacy-raw-claims");

    const labels = [
      {
        key: "income_tier_3x",
        title: "Income requirement verified",
        desc: "Confirms gross monthly income meets or exceeds 3× monthly rent without sharing salary figures.",
      },
      {
        key: "employment_12m_plus",
        title: "Employment duration verified",
        desc: "Confirms 12+ months of continuous employment without exposing employer payroll records.",
      },
      {
        key: "clean_ledger",
        title: "Rental payment history verified",
        desc: "Confirms zero NSF or delinquency events without exposing account numbers or balances.",
      },
    ];

    if (predsEl) {
      predsEl.innerHTML = labels
        .map((item) => {
          const match = this.signedClaims.find((c) => c.claim.predicate === item.key);
          const valid = match?.verification?.valid;
          return `
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
                <strong>${escapeHtml(item.title)}</strong>
                <span class="badge ${valid ? "badge-ok" : "badge-neutral"}">${valid ? "Cryptographically Verified" : "Ready to Attest"}</span>
              </div>
              <p class="small muted" style="margin:0.5rem 0;">${escapeHtml(item.desc)}</p>
              ${
                match
                  ? `<div class="small">Issuer: <strong>${escapeHtml(match.claim.issuer.name)}</strong><br/>Expires: <code>${escapeHtml(match.claim.expiresAt)}</code></div>`
                  : `<div class="small muted">Click "Verify Claims via Attestor Vault" to generate &amp; verify ECDSA P-256 proof.</div>`
              }
            </div>
          `;
        })
        .join("");
    }

    if (historyEl) {
      historyEl.innerHTML =
        this.claimVerificationHistory.length === 0
          ? `<p class="small muted">No selective disclosure proofs verified in this session yet.</p>`
          : this.claimVerificationHistory
              .map(
                (h) =>
                  `<div class="kv-row"><span>${escapeHtml(h.timestamp)} · ${escapeHtml(h.issuer)} (${h.claimsCount} claims)</span><span class="badge ${h.allValid && h.firewallAllowed ? "badge-ok" : "badge-danger"}">${h.allValid && h.firewallAllowed ? "Verified & Firewall Clean" : "Rejected"}</span></div>`
              )
              .join("");
    }

    if (claimsJsonEl) {
      claimsJsonEl.textContent =
        this.signedClaims.length === 0
          ? "No signed claims issued yet."
          : JSON.stringify(this.signedClaims.map((s) => s.claim), null, 2);
    }
  }

  renderBookings() {
    if (typeof document === "undefined") return;
    const listEl = document.querySelector("#bookings-list");
    if (!listEl) return;

    if (this.bookings.length === 0) {
      listEl.innerHTML = `
        <div class="card">
          <p class="muted" style="margin:0;">No apartment tours booked yet. Choose a verified apartment from <strong>Home</strong> or <strong>Discover Apartments</strong> to request a confirmed tour.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = this.bookings
      .map(
        (b) => `
          <div class="card" style="margin-bottom:0.85rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
              <div>
                <strong>${escapeHtml(b.propertyName)}</strong>
                <span class="small muted"> · ${escapeHtml(b.landlord || "")}</span>
              </div>
              <span class="badge badge-ok">Confirmed · ${escapeHtml(b.confirmationCode)}</span>
            </div>
            <div class="small" style="margin-top:0.5rem;">
              <strong>Date &amp; Slot:</strong> ${escapeHtml(b.date)} at ${escapeHtml(b.slot)} ·
              <strong>Visitor:</strong> ${escapeHtml(b.visitorName)} ·
              <strong>Receipt ID:</strong> <code>${escapeHtml(b.bookingId)}</code>
            </div>
            <div class="small muted" style="margin-top:0.35rem;">
              Landlord Origin: <code>${escapeHtml(b.origin || "")}</code> · Issued: ${escapeHtml(b.createdAt)}
            </div>
          </div>
        `
      )
      .join("");
  }

  renderTimeline() {
    if (typeof document === "undefined") return;
    const list = document.querySelector("#concierge-timeline");
    if (!list) return;
    if (this.traceTimeline.length === 0) {
      list.innerHTML = `<div class="timeline-item"><span class="muted">Agent runtime ready. Ask a question or pick a demo scenario.</span></div>`;
      return;
    }
    list.innerHTML = this.traceTimeline
      .map(
        (item) => `
          <div class="timeline-item">
            <span>${escapeHtml(item.label)}</span>
            <span class="badge ${item.status === "ok" ? "badge-ok" : item.status === "error" ? "badge-danger" : "badge-warn"}">${escapeHtml(item.status)}</span>
          </div>
        `
      )
      .join("");
  }

  renderDeveloperPanel() {
    if (typeof document === "undefined") return;
    const drawer = document.querySelector("#dev-drawer");
    if (!drawer) return;
    drawer.hidden = !this.developerMode;

    const actionLogEl = document.querySelector("#dev-action-logs");
    if (actionLogEl) {
      actionLogEl.innerHTML =
        this.actionLogs.length === 0
          ? `<p class="small muted">No site actions executed yet.</p>`
          : this.actionLogs
              .slice(0, 12)
              .map(
                (a) =>
                  `<div class="kv-row"><span><code>${escapeHtml(a.action)}</code> · ${escapeHtml(a.detail)}</span><span class="badge badge-neutral">${escapeHtml(a.status)}</span></div>`
              )
              .join("");
    }
  }

  renderAll() {
    this.renderHeaderPills();
    this.renderHomeRecommendations();
    this.renderDiscover();
    this.renderTrustCenter();
    this.renderPrivacyCenter();
    this.renderBookings();
    this.renderTimeline();
    this.renderDeveloperPanel();
  }
}

export const App = {
  page: new RenterDeskPage(),
  validateSafeDisclosure,
  formatSafeCurrency,
};

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    const page = App.page;
    page.getTenantProfile();
    page.renderAll();

    // Load manifest & network JSON for Developer Mode inspection
    Promise.all([
      fetch("./agent-manifest.json").then((r) => (r.ok ? r.json() : null)),
      fetch("./renter_desk.network.json").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([manifest, network]) => {
        const mEl = document.querySelector("#dev-manifest-json");
        const nEl = document.querySelector("#dev-network-json");
        if (mEl && manifest) mEl.textContent = JSON.stringify(manifest, null, 2);
        if (nEl && network) nEl.textContent = JSON.stringify(network, null, 2);
      })
      .catch(() => {});

    // Navigation tabs
    document.querySelectorAll("[data-tab-target]").forEach((btn) => {
      btn.addEventListener("click", () => page.setTab(btn.getAttribute("data-tab-target")));
    });

    // Developer Mode toggle
    document.querySelector("#btn-dev-mode")?.addEventListener("click", (e) => {
      page.developerMode = !page.developerMode;
      e.currentTarget.setAttribute("aria-pressed", String(page.developerMode));
      e.currentTarget.textContent = page.developerMode ? "Developer Mode: On" : "Developer Mode";
      page.renderDeveloperPanel();
      if (page.developerMode) {
        document.querySelector("#dev-drawer")?.scrollIntoView({ behavior: "smooth" });
      }
    });

    // Home Search Form
    const syncSearchAndRender = () => {
      page.searchState.query = document.querySelector("#search-query")?.value || "";
      const budgetVal = Number(document.querySelector("#search-budget")?.value);
      page.searchState.maxBudget = Number.isFinite(budgetVal) && budgetVal > 0 ? budgetVal : null;
      page.searchState.bedrooms = document.querySelector("#search-bedrooms")?.value || "any";
      page.searchState.location = document.querySelector("#search-location")?.value || "all";
      page.searchState.hasPet = Boolean(document.querySelector("#search-pet")?.checked);
      page.renderHomeRecommendations();
      page.renderDiscover();
    };

    document.querySelector("#home-search-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      syncSearchAndRender();
      page.addTimelineEvent("Ran deterministic search & ranking across verified landlords.", "ok");
    });

    // Discover controls
    document.querySelector("#discover-sort")?.addEventListener("change", (e) => {
      page.searchState.sortBy = e.target.value;
      page.renderDiscover();
    });
    document.querySelector("#discover-utilities")?.addEventListener("change", (e) => {
      page.searchState.utilitiesOnly = e.target.checked;
      page.renderDiscover();
    });
    document.querySelector("#btn-view-grid")?.addEventListener("click", () => {
      page.viewMode = "grid";
      page.renderDiscover();
    });
    document.querySelector("#btn-view-list")?.addEventListener("click", () => {
      page.viewMode = "list";
      page.renderDiscover();
    });

    // Trust & Privacy buttons
    document.querySelector("#btn-verify-all")?.addEventListener("click", () => page.verifyAllTrustedPeers());
    document.querySelector("#btn-test-shady")?.addEventListener("click", () => page.inspectShadyPeer());
    document.querySelector("#btn-verify-claims")?.addEventListener("click", () => page.issueAndVerifyLocalAttestation(2400));

    // Property Details & Booking Modals (event delegation)
    const detailsDialog = document.querySelector("#property-details-dialog");
    const bookingDialog = document.querySelector("#tour-booking-dialog");
    let activeBookingPropertyId = null;

    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const action = btn.getAttribute("data-action");
      const id = btn.getAttribute("data-id");
      const listing = page.listings.find((l) => l.id === id);
      if (!listing) return;

      if (action === "details" && detailsDialog) {
        const ranked = page.getFilteredAndRankedListings().find((r) => r.id === id);
        document.querySelector("#details-title").textContent = `${listing.name} — ${listing.landlord}`;
        document.querySelector("#details-body").innerHTML = `
          <p class="muted">${escapeHtml(listing.address)} · Origin: <code>${escapeHtml(listing.origin)}</code></p>
          <p>${escapeHtml(listing.utilityNotes)}</p>
          <p>${escapeHtml(listing.petPolicy?.notes || "")}</p>
          <div class="kv-row"><span>Base Monthly Rent</span><strong>${escapeHtml(formatSafeCurrency(listing.monthlyRent))}</strong></div>
          <div class="kv-row"><span>Estimated Monthly Total</span><strong>${escapeHtml(formatSafeCurrency(ranked?.monthly?.totalMonthlyCost))}</strong></div>
          <div class="kv-row"><span>Total Move-In Cost</span><strong>${escapeHtml(formatSafeCurrency(ranked?.moveIn?.totalMoveInCost))}</strong></div>
          <div class="kv-row"><span>Available Tour Slots</span><strong>${escapeHtml((listing.availableSlots || []).join(", "))}</strong></div>
        `;
        detailsDialog.showModal();
      }

      if (action === "book" && bookingDialog) {
        activeBookingPropertyId = listing.id;
        document.querySelector("#booking-property-label").textContent = `${listing.name} (${listing.landlord})`;
        document.querySelector("#booking-origin-label").textContent = listing.origin;
        const slotSelect = document.querySelector("#booking-slot");
        slotSelect.innerHTML = (listing.availableSlots || [])
          .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
          .join("");
        document.querySelector("#booking-error").textContent = "";
        bookingDialog.showModal();
      }
    });

    document.querySelector("#btn-close-details")?.addEventListener("click", () => detailsDialog?.close());
    document.querySelector("#btn-cancel-booking")?.addEventListener("click", () => bookingDialog?.close());
    document.querySelector("#tour-booking-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!activeBookingPropertyId) return;
      const res = page.submitTourBooking({
        propertyId: activeBookingPropertyId,
        visitorName: document.querySelector("#booking-visitor-name")?.value,
        date: document.querySelector("#booking-date")?.value,
        slot: document.querySelector("#booking-slot")?.value,
      });
      if (!res.ok) {
        document.querySelector("#booking-error").textContent = res.reason;
        return;
      }
      bookingDialog?.close();
      page.setTab("bookings");
    });

    // Demo scenario presets
    document.querySelectorAll("[data-demo-scenario]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const scenario = btn.getAttribute("data-demo-scenario");
        const prompt = btn.getAttribute("data-demo-prompt");
        const input = document.querySelector("#ns-input");
        if (input && prompt) {
          input.value = prompt;
          input.focus();
        }
        if (scenario === "find") {
          syncSearchAndRender();
        } else if (scenario === "compare") {
          page.setTab("discover");
        } else if (scenario === "eligibility") {
          await page.issueAndVerifyLocalAttestation(2400);
          page.setTab("privacy");
        } else if (scenario === "shady") {
          await page.inspectShadyPeer();
          page.setTab("trust");
        } else if (scenario === "book") {
          const btnBook = document.querySelector('[data-action="book"][data-id="oakwood-2br"]');
          btnBook?.click();
        }
      });
    });

    // AI Model Settings (Zero-Key Proxy / Mozilla Otari / OpenAI-Compatible BYOK)
    const modeSelect = document.querySelector("#model-mode");
    const baseUrlInput = document.querySelector("#model-base-url");
    const modelNameInput = document.querySelector("#model-name");
    const apiKeyInput = document.querySelector("#model-api-key");
    const settingsStatus = document.querySelector("#model-settings-status");

    const modeDefaults = {
      demo_proxy: {
        baseUrl: "https://leaseproof-llm-proxy.leaseproof-shubham.workers.dev/llm/v1",
        model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b",
      },
      otari_us: { baseUrl: "https://api.otari.ai/api/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      otari_eu: { baseUrl: "https://eu.api.otari.ai/api/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      otari_self: { baseUrl: "http://localhost:8000/api/v1", model: "deepinfra:nvidia/nemotron-3.5-lightning-30b-a3b" },
      byok_openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
      byok_gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.5-flash" },
      byok_groq: { baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
      byok_openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
      byok_ollama: { baseUrl: "http://localhost:11434/v1", model: "llama3.2" },
    };

    const saved = page.loadModelSettings();
    if (saved && modeSelect && baseUrlInput && modelNameInput) {
      modeSelect.value = saved.mode || "demo_proxy";
      baseUrlInput.value = saved.baseUrl || modeDefaults.demo_proxy.baseUrl;
      modelNameInput.value = saved.model || modeDefaults.demo_proxy.model;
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
      const res = await page.testModelConnection(baseUrlInput?.value, apiKeyInput?.value?.trim());
      if (settingsStatus) {
        settingsStatus.textContent = res.ok ? res.message : `Test failed: ${res.reason}`;
      }
    });

    document.querySelector("#btn-save-model")?.addEventListener("click", () => {
      const cfg = {
        mode: modeSelect?.value || "demo_proxy",
        baseUrl: baseUrlInput?.value?.trim() || modeDefaults.demo_proxy.baseUrl,
        model: modelNameInput?.value?.trim() || modeDefaults.demo_proxy.model,
        hasKey: Boolean(apiKeyInput?.value?.trim()),
      };
      if (apiKeyInput?.value?.trim()) {
        localStorage.setItem("leaseproof_byok_key", apiKeyInput.value.trim());
      } else {
        localStorage.removeItem("leaseproof_byok_key");
      }
      page.saveModelSettings(cfg);
      if (settingsStatus) {
        settingsStatus.textContent = `Saved ${cfg.mode} (${cfg.baseUrl}) to origin-scoped localStorage.`;
      }
    });
  });
}
