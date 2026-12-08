// Shady Rentals — shared header/footer chrome and page helpers.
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

const NAV = [
  ["/", "Home"],
  ["/rentals/", "Rentals"],
  ["/offers/", "Offers"],
  ["/apply/", "Apply"],
  ["/about/", "About"],
  ["/contact/", "Contact"],
];

export function headerHTML() {
  const path = location.pathname.replace(/index\.html$/, "");
  const links = NAV.map(([href, label]) => {
    const active = href === "/" ? path === "/" : path.startsWith(href);
    const cls = `class="${active ? "active" : ""}${href === "/apply/" ? " nav-cta" : ""}"`;
    return `<a ${cls} href="${href}">${label}</a>`;
  }).join("");
  return `
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="/">Shady Rentals</a>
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
          <div class="footer-brand">Shady Rentals</div>
          <p style="margin-top:12px;max-width:300px">Find your next apartment fast. Verified listings, online applications, and tours seven days a week.</p>
          <p class="demo-note">Demo marketplace for the LeaseProof agentic-web challenge. All listings and content are fictional.</p>
        </div>
        <div>
          <h4>Rentals</h4>
          <a href="/rentals/">Browse Rentals</a>
          <a href="/rentals/?beds=0">Studios</a>
          <a href="/rentals/?beds=1">1 Bedroom</a>
          <a href="/rentals/?beds=2">2 Bedroom</a>
          <a href="/rentals/?beds=3">3 Bedroom</a>
        </div>
        <div>
          <h4>Company</h4>
          <a href="/offers/">Rental Offers</a>
          <a href="/apply/">Apply Now</a>
          <a href="/about/">About Us</a>
          <a href="/contact/">Contact</a>
        </div>
        <div>
          <h4>Support</h4>
          <a href="tel:+15550135000">(555) 013-5000</a>
          <a href="mailto:hello@shadyrentals.example">hello@shadyrentals.example</a>
          <a href="/contact/">Rental District Office</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© 2026 Shady Rentals (demo). All rights reserved.</span>
        <span>Equal Housing Opportunity (fictional demo)</span>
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

export function listingDescription(l) {
  return l.displayDescription || l.description;
}

export function propCard(l) {
  const avail = l.availability === "available_now"
    ? `<span class="badge green avail">Available now</span>`
    : `<span class="badge amber avail">${esc(l.availability)}</span>`;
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
        <span>${esc(l.neighborhood)}</span>
      </div>
      <div class="prop-foot">
        <span class="muted" style="font-size:.85rem">${l.utilitiesIncluded ? "Utilities incl." : `+~${money(l.estimatedUtilities)} utils`}</span>
        <a class="btn btn-sm" href="/property/?id=${encodeURIComponent(l.id)}">View</a>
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
