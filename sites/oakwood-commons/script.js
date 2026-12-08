import { evaluateEligibility } from "./shared/core/eligibility.js";
import { createBookingReceipt, validateTourDate, validateTourSlot } from "./shared/core/booking.js";

import { CATALOG, VERIFIED_LISTINGS } from "./catalog.js";

// Agent-facing inventory is the verified subset only; the full demo
// catalog powers the human-facing website UI.
const LISTINGS = VERIFIED_LISTINGS;
export { LISTINGS, CATALOG };

const lookup = (id, fallback = "oakwood-2br") =>
  CATALOG.find((l) => l.id === (id || fallback)) || null;


class OakwoodCommonsPage {
  constructor() {
    this.bookings = [];
  }

  catalogIds() {
    return LISTINGS.map((l) => l.id);
  }

  getState() {
    return {
      landlord: "Oakwood Commons",
      origin: typeof window !== "undefined" ? window.location.origin : "https://oakwood-commons.vercel.app",
      today: new Date().toISOString().slice(0, 10),
      listings: LISTINGS,
      bookingsCount: this.bookings.length,
      latestBooking: this.bookings[this.bookings.length - 1] || null,
    };
  }

  checkEligibility({ propertyId = "oakwood-2br", predicates = {} } = {}) {
    const listing = lookup(propertyId);
    if (!listing) {
      return { ok: false, reason: `Unknown propertyId: ${propertyId}` };
    }
    const result = evaluateEligibility({
      predicates,
      requiredPredicates: listing.requiredPredicates,
    });
    return {
      ok: true,
      propertyId: listing.id,
      propertyName: listing.name,
      monthlyRent: listing.monthlyRent,
      ...result,
    };
  }

  checkTour({ propertyId = "oakwood-2br", date, slot, visitorName } = {}) {
    const listing = lookup(propertyId);
    if (!listing) {
      return { ok: false, reason: `Unknown propertyId: ${propertyId}` };
    }
    if (!visitorName || String(visitorName).trim().length < 2) {
      return { ok: false, reason: "Visitor name must be at least 2 characters." };
    }
    const dCheck = validateTourDate(date);
    if (!dCheck.ok) return dCheck;
    const sCheck = validateTourSlot(slot, listing.availableSlots);
    if (!sCheck.ok) return sCheck;

    return {
      ok: true,
      propertyId: listing.id,
      propertyName: listing.name,
      date,
      slot,
      visitorName: String(visitorName).trim(),
    };
  }

  requestTour(args = {}) {
    const listing = lookup(args.propertyId);
    if (!listing) {
      return { ok: false, reason: `Unknown propertyId: ${args.propertyId}` };
    }
    const res = createBookingReceipt({
      propertyId: listing.id,
      propertyName: listing.name,
      origin: typeof window !== "undefined" ? window.location.origin : "https://oakwood-commons.vercel.app",
      visitorName: args.visitorName,
      date: args.date,
      slot: args.slot,
      availableSlots: listing.availableSlots,
      existingBookings: this.bookings,
    });
    if (res.ok) {
      this.bookings.push(res.receipt);
      this.renderBookings();
    }
    return res;
  }

  renderBookings() {
    if (typeof document === "undefined") return;
    const el = document.querySelector("#booking-log");
    if (!el) return;
    if (this.bookings.length === 0) {
      el.textContent = "No tours booked yet.";
      return;
    }
    el.innerHTML = this.bookings
      .map(
        (b) =>
          `<div class="booking-item"><strong>${b.confirmationCode}</strong> — ${b.propertyName} on ${b.date} at ${b.slot} (${b.visitorName})</div>`
      )
      .join("");
  }
}

export const App = {
  LISTINGS,
  page: new OakwoodCommonsPage(),
};

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    App.page.renderBookings();
    const form = document.querySelector("#tour-form");
    const status = document.querySelector("#tour-form-status");
    const propertySelect = document.querySelector("#tour-property");
    if (propertySelect) {
      propertySelect.innerHTML = CATALOG.map(
        (l) => `<option value="${l.id}">${l.name} — $${l.monthlyRent.toLocaleString()}/mo</option>`
      ).join("");
      const syncSlots = () => {
        const listing = CATALOG.find((l) => l.id === propertySelect.value);
        const slotSelect = document.querySelector("#tour-slot");
        if (listing && slotSelect) {
          slotSelect.innerHTML = listing.availableSlots
            .map((s) => `<option value="${s}">${s}</option>`)
            .join("");
        }
      };
      propertySelect.addEventListener("change", syncSlots);
      syncSlots();
    }
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const res = App.page.requestTour({
          propertyId: data.get("propertyId") || propertySelect?.value || "oakwood-2br",
          visitorName: data.get("visitorName"),
          date: data.get("date"),
          slot: data.get("slot"),
        });
        status.textContent = res.ok
          ? `Confirmed: ${res.receipt.confirmationCode} (${res.receipt.date} ${res.receipt.slot})`
          : `Refused: ${res.reason}`;
      });
    }
  });
}
