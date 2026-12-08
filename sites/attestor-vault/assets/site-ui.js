// Attestor Vault — shared chrome, issuer helpers, and claim rendering.
import { App } from "/script.js";
import { verifyPredicateClaim } from "/shared/packages/selective-disclosure-bridge/index.js";

export { App };

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

export const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "—";

const NAV = [
  ["/", "Home"],
  ["/dashboard/", "Dashboard"],
  ["/income/", "Income"],
  ["/employment/", "Employment"],
  ["/ledger/", "Ledger"],
  ["/history/", "History"],
  ["/security/", "Security"],
  ["/developers/", "Developers"],
];

export function headerHTML() {
  const path = location.pathname.replace(/index\.html$/, "");
  const links = NAV.map(([href, label]) => {
    const active = href === "/" ? path === "/" : path.startsWith(href);
    return `<a class="${active ? "active" : ""}" href="${href}">${label}</a>`;
  }).join("");
  return `
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="/">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2" fill="#2563eb"/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="#0f1e3d" stroke-width="2" fill="none"/><circle cx="12" cy="15" r="1.6" fill="#fff"/></svg>
        Attestor<span>Vault</span>
      </a>
      <button class="nav-toggle" id="nav-toggle" aria-label="Toggle navigation" aria-expanded="false">☰</button>
      <nav class="main-nav" id="main-nav">${links}</nav>
    </div>
  </header>`;
}

export function footerHTML() {
  return `
  <footer class="site-footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <div class="footer-brand">Attestor Vault</div>
          <p style="margin-top:12px;max-width:300px">Selective-disclosure verification for eligibility. Signed predicates, zero raw PII, fail-closed by design.</p>
          <p class="demo-note">Mock issuer for the LeaseProof challenge. No real bank, employer, or credit-bureau connections. All data is deterministic demo fixture.</p>
        </div>
        <div>
          <h4>Product</h4>
          <a href="/dashboard/">Verification Dashboard</a>
          <a href="/income/">Income Verification</a>
          <a href="/employment/">Employment Verification</a>
          <a href="/ledger/">Ledger Verification</a>
        </div>
        <div>
          <h4>Trust</h4>
          <a href="/security/">Security &amp; Privacy</a>
          <a href="/history/">Verification History</a>
          <a href="/developers/">Developer Docs</a>
        </div>
        <div>
          <h4>Contact</h4>
          <a href="mailto:trust@attestorvault.example">trust@attestorvault.example</a>
          <a href="/security/">Security disclosures</a>
          <a href="/dashboard/">Demo dashboard</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© 2026 Attestor Vault (demo issuer). Not a financial institution.</span>
        <span>ECDSA P-256 · SHA-256 · selective disclosure</span>
      </div>
    </div>
  </footer>`;
}

export function mountChrome() {
  const h = document.querySelector("[data-header]");
  const f = document.querySelector("[data-footer]");
  if (h) h.innerHTML = headerHTML();
  if (f) f.innerHTML = footerHTML();
  const toggle = document.getElementById("nav-toggle");
  const nav = document.getElementById("main-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }
}

// Ensure issuer keys exist once, then issue predicates for a rent.
// Records issued claims in sessionStorage for the history page.
export async function issueForRent(rent = 2400) {
  const res = await App.page.issuePredicates({ targetMonthlyRent: rent });
  if (res.ok && Array.isArray(res.claims)) {
    try {
      const key = "av-history";
      const prev = JSON.parse(sessionStorage.getItem(key) || "[]");
      sessionStorage.setItem(key, JSON.stringify([...res.claims, ...prev].slice(0, 50)));
    } catch { /* storage unavailable */ }
    window.dispatchEvent(new CustomEvent("av:claims-issued", { detail: { claims: res.claims } }));
  }
  return res;
}

// Verify a claim against the freshly issued issuer key and render a card.
export async function claimCard(claim, publicKeyJwk, issuerId) {
  const verification = await verifyPredicateClaim(claim, {
    trustedIssuers: { [issuerId]: publicKeyJwk, [claim.issuer.origin]: publicKeyJwk },
  });
  const valid = verification.valid === true && claim.value === true;
  const statusBadge = valid
    ? '<span class="badge green">Verified</span>'
    : '<span class="badge red">Failed</span>';
  return `
  <div class="claim-card">
    <div class="claim-head">
      <span class="pred">${esc(claim.predicate)}</span>
      ${statusBadge}
    </div>
    <div class="claim-body">
      <dl class="claim-grid">
        <div><dt>Result</dt><dd>${claim.value === true ? "PASS" : "FAIL"}${claim.tier ? ` · ${esc(claim.tier)}` : ""}</dd></div>
        <div><dt>Subject</dt><dd class="mono">${esc(claim.subjectId)}</dd></div>
        <div><dt>Issuer</dt><dd>${esc(claim.issuer.name)}</dd></div>
        <div><dt>Issued</dt><dd>${fmtDate(claim.issuedAt)}</dd></div>
        <div><dt>Expires</dt><dd>${fmtDate(claim.expiresAt)}</dd></div>
        <div><dt>Nonce</dt><dd class="mono">${esc(String(claim.nonce).slice(0, 12))}…</dd></div>
      </dl>
      <div class="claim-verdict ${valid ? "ok" : "bad"}">
        ${valid
          ? "ECDSA P-256 signature verified — predicate holds."
          : `Verification failed: ${esc(verification.reason || "invalid signature")}`}
      </div>
      <details class="claim-json">
        <summary>View signed claim JSON</summary>
        <pre>${esc(JSON.stringify(claim, null, 2))}</pre>
      </details>
    </div>
  </div>`;
}

export function toast(msg, isErr = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
