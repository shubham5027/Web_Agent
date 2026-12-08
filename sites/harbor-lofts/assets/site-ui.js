// Harbor Lofts — shared header/footer chrome and page helpers.
import { LISTINGS } from "/catalog.js";

export { LISTINGS };

export const money = (n) =>
  `$${Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

export function findListing(id) {
  return LISTINGS.find((l) => l.id === id) || null;
}

export function listingByParam() {
  return findListing(new URLSearchParams(location.search).get("id"));
}

const NAV = [
  ["/", "Home"],
  ["/apartments/", "Apartments"],
  ["/amenities/", "Amenities"],
  ["/neighborhood/", "Neighborhood"],
  ["/about/", "About"],
  ["/contact/", "Contact"],
  ["/tour/", "Schedule a Tour"],
];

export function headerHTML() {
  const path = location.pathname.replace(/index\.html$/, "");
  const links = NAV.map(([href, label]) => {
    const active = href === "/" ? path === "/" : path.startsWith(href);
    const cls = `class="${active ? "active" : ""}${href === "/tour/" ? " nav-cta" : ""}"`;
    return `<a ${cls} href="${href}">${label}</a>`;
  }).join("");
  return `
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="/">Harbor Lofts<span>Waterfront Residences</span></a>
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
          <div class="footer-brand">Harbor Lofts</div>
          <p style="margin-top:12px;max-width:300px">Premium waterfront apartment living on the harbor. Verified leasing, transparent pricing, and tours seven days a week.</p>
          <p class="demo-note">Demo website for the LeaseProof agentic-web challenge. Listings and photography are illustrative.</p>
        </div>
        <div>
          <h4>Explore</h4>
          <a href="/apartments/">Apartments</a>
          <a href="/amenities/">Amenities</a>
          <a href="/neighborhood/">Neighborhood</a>
          <a href="/about/">About Us</a>
        </div>
        <div>
          <h4>Company</h4>
          <a href="/about/">About Us</a>
          <a href="/contact/">Contact</a>
          <a href="/tour/">Schedule a Tour</a>
        </div>
        <div>
          <h4>Leasing Office</h4>
          <a href="tel:+15550142000">(555) 014-2000</a>
          <a href="mailto:leasing@harborlofts.example">leasing@harborlofts.example</a>
          <a href="/contact/">420 Pierfront Way, Harbor District</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© 2026 Harbor Lofts Property Management (demo). All rights reserved.</span>
        <span>Eligibility verified via signed predicates — never raw financial data.</span>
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

export function propCard(l) {
  const avail = l.availability === "available_now"
    ? `<span class="badge green avail">Available now</span>`
    : `<span class="badge gold avail">${esc(l.availability)}</span>`;
  return `
  <article class="prop-card">
    <a class="prop-media" href="/property/?id=${encodeURIComponent(l.id)}" aria-label="View ${esc(l.name)}">
      <img src="${l.images[0]}" alt="${esc(l.name)} — ${esc(l.neighborhood)}" loading="lazy" />
      ${avail}
      <span class="price-tag">${money(l.monthlyRent)}/mo</span>
    </a>
    <div class="prop-body">
      <a class="prop-title" href="/property/?id=${encodeURIComponent(l.id)}">${esc(l.name)}</a>
      <div class="prop-meta">
        <span>${l.bedrooms === 0 ? "Studio" : `${l.bedrooms} bd`}</span>
        <span>${l.bathrooms} ba</span>
        <span>${l.sqft.toLocaleString()} sq ft</span>
        <span>${esc(l.floor)}</span>
      </div>
      <div class="prop-meta"><span>${esc(l.address)}</span></div>
      <div class="prop-foot">
        <span class="muted" style="font-size:.85rem">${l.utilitiesIncluded ? "Utilities incl." : `+~${money(l.estimatedUtilities)} utils`}</span>
        <a class="btn btn-sm btn-teal" href="/property/?id=${encodeURIComponent(l.id)}">Details</a>
      </div>
    </div>
  </article>`;
}

export function toast(msg, isErr = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
