// Oakwood Commons — shared header/footer chrome and page helpers.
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
  ["/floor-plans/", "Floor Plans"],
  ["/apartments/", "Apartments"],
  ["/community/", "Community"],
  ["/resident-services/", "Resident Services"],
  ["/neighborhood/", "Neighborhood"],
  ["/contact/", "Contact"],
  ["/tour/", "Book a Tour"],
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
      <a class="brand" href="/">Oakwood Commons<span>Garden Residences</span></a>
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
          <div class="footer-brand">Oakwood Commons</div>
          <p style="margin-top:12px;max-width:300px">A garden-apartment community where neighbors know each other and the rent is the whole bill. All utilities included, pets welcome, events every month.</p>
          <p class="demo-note">Demo website for the LeaseProof agentic-web challenge. Listings and photography are illustrative.</p>
        </div>
        <div>
          <h4>Explore</h4>
          <a href="/floor-plans/">Floor Plans</a>
          <a href="/apartments/">Available Apartments</a>
          <a href="/community/">Community &amp; Amenities</a>
          <a href="/neighborhood/">Neighborhood</a>
        </div>
        <div>
          <h4>Residents</h4>
          <a href="/resident-services/">Resident Services</a>
          <a href="/contact/">Contact</a>
          <a href="/tour/">Book a Tour</a>
        </div>
        <div>
          <h4>Leasing Office</h4>
          <a href="tel:+15550187000">(555) 018-7000</a>
          <a href="mailto:hello@oakwoodcommons.example">hello@oakwoodcommons.example</a>
          <a href="/contact/">118 Oakwood Terrace, Garden Row</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© 2026 Oakwood Commons Residential (demo). All rights reserved.</span>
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
    : `<span class="badge clay avail">${esc(l.availability)}</span>`;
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
      <div class="prop-meta"><span>All utilities included</span></div>
      <div class="prop-foot">
        <span class="muted" style="font-size:.85rem">${l.petPolicy?.allowed ? "Pets welcome" : "No pets"}</span>
        <a class="btn btn-sm moss" href="/property/?id=${encodeURIComponent(l.id)}">Details</a>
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
