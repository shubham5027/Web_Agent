import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  calculateMonthlyIncome,
  calculateRentToIncomeRatio,
  checkEmploymentTenure,
  checkThreeTimesRent,
  evaluateEligibility,
  validatePredicates,
} from "../core/eligibility.js";
import {
  calculateMonthlyCost,
  calculateMoveInCost,
  formatSafeCurrency,
  rankApartments,
} from "../core/ranking.js";
import {
  createBookingReceipt,
  validateTourDate,
  validateTourSlot,
} from "../core/booking.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(
  await readFile(path.join(__dirname, "fixtures/generated.json"), "utf8")
);

test("core/eligibility: calculates monthly income, 3x rent ratio, and tenure deterministically", () => {
  assert.equal(calculateMonthlyIncome(96000), 8000);
  const ratio = calculateRentToIncomeRatio(8000, 2400);
  assert.equal(ratio.incomeToRentRatio, 3.33);
  assert.equal(ratio.rentToIncomeShare, 0.3);

  const pass3x = checkThreeTimesRent(7200, 2400);
  assert.equal(pass3x.eligible, true);
  assert.equal(pass3x.shortfall, 0);

  const fail3x = checkThreeTimesRent(6000, 2400);
  assert.equal(fail3x.eligible, false);
  assert.equal(fail3x.shortfall, 1200);

  assert.equal(checkEmploymentTenure(18, 12).eligible, true);
  assert.equal(checkEmploymentTenure(6, 12).eligible, false);
});

test("core/eligibility: validates predicates and overall eligibility", () => {
  const predPass = validatePredicates([
    { predicate: "income_tier_3x", value: true, verified: true },
    { predicate: "employment_12m_plus", value: true, verified: true },
    { predicate: "clean_ledger", value: true, verified: true },
  ]);
  assert.equal(predPass.eligible, true);

  const evalPass = evaluateEligibility({
    predicates: {
      income_tier_3x: true,
      employment_12m_plus: true,
      clean_ledger: true,
    },
  });
  assert.equal(evalPass.eligible, true);

  const evalFail = evaluateEligibility({
    predicates: {
      income_tier_3x: false,
      employment_12m_plus: true,
    },
  });
  assert.equal(evalFail.eligible, false);
  assert.equal(evalFail.reasons.length, 2);
});

test("core/ranking: calculates monthly cost, move-in cost, and ranks Harbor Lofts vs Oakwood Commons", () => {
  const [harbor, oakwood] = fixtures.listings;

  const harborMonthly = calculateMonthlyCost(harbor, { hasPet: true });
  assert.equal(harborMonthly.totalMonthlyCost, 2630); // 2400 + 180 + 50

  const oakwoodMonthly = calculateMonthlyCost(oakwood, { hasPet: true });
  assert.equal(oakwoodMonthly.totalMonthlyCost, 2185); // 2150 + 0 + 35

  const harborMoveIn = calculateMoveInCost(harbor, { hasPet: true });
  assert.equal(harborMoveIn.totalMoveInCost, 5150); // 2400 + 2400 + 300 + 50

  const oakwoodMoveIn = calculateMoveInCost(oakwood, { hasPet: true });
  assert.equal(oakwoodMoveIn.totalMoveInCost, 4185); // 2150 + 1800 + 200 + 35

  const ranked = rankApartments(fixtures.listings, {
    hasPet: true,
    maxMonthlyBudget: 2700,
    prioritize: "monthly_cost",
  });
  assert.equal(ranked[0].id, "oakwood-2br");
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[1].id, "harbor-2br");
  assert.equal(ranked[1].rank, 2);
});

test("core/ranking: never returns NaN on malformed or missing pricing fields", () => {
  const brokenListing = {
    id: "broken-unit",
    name: "Incomplete Unit",
    monthlyRent: 2000,
    utilitiesIncluded: false,
    estimatedUtilities: "TBD",
    securityDeposit: NaN,
  };
  const monthly = calculateMonthlyCost(brokenListing);
  assert.equal(monthly.available, false);
  assert.equal(monthly.totalMonthlyCost, null);
  assert.ok(monthly.missingFields.includes("estimatedUtilities"));

  const moveIn = calculateMoveInCost(brokenListing);
  assert.equal(moveIn.available, false);
  assert.equal(moveIn.totalMoveInCost, null);
  assert.ok(moveIn.missingFields.includes("securityDeposit"));

  const ranked = rankApartments([brokenListing, ...fixtures.listings]);
  assert.equal(ranked[0].id, "oakwood-2br");
  const brokenRanked = ranked.find((r) => r.id === "broken-unit");
  assert.equal(brokenRanked.pricingAvailable, false);
  assert.equal(brokenRanked.annualizedCost, null);
  assert.equal(formatSafeCurrency(brokenRanked.monthly.totalMonthlyCost), "Unavailable");
  assert.equal(formatSafeCurrency(NaN), "Unavailable");
  assert.equal(formatSafeCurrency(2400), "$2,400");
});

test("core/booking: validates dates, slots, conflicts, and generates deterministic receipts", () => {
  assert.equal(validateTourDate("2026-12-10", "2026-12-02").ok, true);
  assert.equal(validateTourDate("2026-11-30", "2026-12-02").ok, false);
  assert.equal(validateTourDate("2026-02-30", "2026-12-02").ok, false);

  assert.equal(validateTourSlot("14:00", ["10:00", "14:00"]).ok, true);
  assert.equal(validateTourSlot("16:00", ["10:00", "14:00"]).ok, false);

  const first = createBookingReceipt({
    propertyId: "harbor-2br",
    propertyName: "2BR Harbor View",
    origin: "https://harbor-lofts.example",
    visitorName: "Alex Rivera",
    date: "2026-12-10",
    slot: "14:00",
    availableSlots: ["10:00", "14:00"],
    referenceDate: "2026-12-02",
    createdAt: "2026-12-02T12:00:00.000Z",
  });
  assert.equal(first.ok, true);
  assert.match(first.receipt.bookingId, /^LP-TOUR-[0-9A-F]{8}$/);
  assert.equal(first.receipt.status, "confirmed");

  const conflict = createBookingReceipt({
    propertyId: "harbor-2br",
    visitorName: "Jordan Lee",
    date: "2026-12-10",
    slot: "14:00",
    existingBookings: [first.receipt],
    referenceDate: "2026-12-02",
  });
  assert.equal(conflict.ok, false);
  assert.match(conflict.reason, /already booked/i);
});
