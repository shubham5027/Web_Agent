/**
 * Deterministic apartment cost calculation, comparison, and ranking.
 * Pure ES module — never delegates arithmetic or ranking to an LLM.
 */

const ROUND_CENTS = (value) => Math.round(value * 100) / 100;
const CURRENCY_STRING_RE = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a non-negative finite cost value safely.
 * Returns `{ ok: true, value }` when valid, or `{ ok: false }` when malformed/NaN/Infinity.
 * When `value` is `undefined` or `null`, uses `omittedDefault` (which may itself be `null` to signal unavailable).
 * @param {unknown} value
 * @param {number | null} omittedDefault
 * @returns {{ ok: boolean, value: number | null }}
 */
export function parseSafeCost(value, omittedDefault = null) {
  if (value === undefined || value === null) {
    if (omittedDefault === null) return { ok: false, value: null };
    return { ok: true, value: ROUND_CENTS(omittedDefault) };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return { ok: false, value: null };
    return { ok: true, value: ROUND_CENTS(value) };
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return { ok: false, value: null };
    const match = CURRENCY_STRING_RE.exec(trimmed);
    if (!match) return { ok: false, value: null };
    const num = Number(trimmed.replace(/[$,\s]/g, ""));
    if (!Number.isFinite(num) || num < 0) return { ok: false, value: null };
    return { ok: true, value: ROUND_CENTS(num) };
  }
  return { ok: false, value: null };
}

/**
 * Format a numeric cost safely for UI display; never outputs NaN, undefined, or Infinity.
 * @param {unknown} value
 * @param {string} [unavailableText="Unavailable"]
 * @returns {string}
 */
export function formatSafeCurrency(value, unavailableText = "Unavailable") {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return unavailableText;
  }
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Calculate estimated total monthly cost for a listing.
 * Never returns NaN; sets `available: false` and `totalMonthlyCost: null` if any required/provided cost is invalid.
 * @param {object} listing
 * @param {object} [options]
 * @param {boolean} [options.hasPet=false]
 * @returns {{ available: boolean, missingFields: string[], baseRent: number | null, estimatedUtilities: number | null, petRent: number | null, monthlyFees: number | null, totalMonthlyCost: number | null }}
 */
export function calculateMonthlyCost(listing, options = {}) {
  const rentParsed = parseSafeCost(listing?.monthlyRent ?? listing?.rent, null);
  if (!listing || !rentParsed.ok || rentParsed.value <= 0) {
    throw new RangeError("listing.monthlyRent must be a positive finite number");
  }

  const hasPet = Boolean(options.hasPet);
  const baseRent = rentParsed.value;
  const utilitiesIncluded = Boolean(listing.utilitiesIncluded);
  const missingFields = [];

  const utilParsed = utilitiesIncluded
    ? { ok: true, value: 0 }
    : parseSafeCost(listing.estimatedUtilities, listing.estimatedUtilities === undefined ? 0 : null);
  if (!utilParsed.ok) missingFields.push("estimatedUtilities");

  const petRentParsed = hasPet && listing.petPolicy?.allowed
    ? parseSafeCost(listing.petPolicy.monthlyPetRent, listing.petPolicy.monthlyPetRent === undefined ? 0 : null)
    : { ok: true, value: 0 };
  if (!petRentParsed.ok) missingFields.push("monthlyPetRent");

  const feesParsed = parseSafeCost(listing.monthlyFees, listing.monthlyFees === undefined ? 0 : null);
  if (!feesParsed.ok) missingFields.push("monthlyFees");

  const available = missingFields.length === 0;
  const totalMonthlyCost = available
    ? ROUND_CENTS(baseRent + utilParsed.value + petRentParsed.value + feesParsed.value)
    : null;

  return {
    available,
    missingFields,
    baseRent,
    estimatedUtilities: utilParsed.value,
    petRent: petRentParsed.value,
    monthlyFees: feesParsed.value,
    totalMonthlyCost,
  };
}

/**
 * Calculate total upfront move-in cost (first month + deposits + one-time fees).
 * Never returns NaN; sets `available: false` and `totalMoveInCost: null` if any provided cost is invalid.
 * @param {object} listing
 * @param {object} [options]
 * @param {boolean} [options.hasPet=false]
 * @returns {{ available: boolean, missingFields: string[], firstMonthRent: number | null, securityDeposit: number | null, petDeposit: number | null, applicationFee: number | null, totalMoveInCost: number | null }}
 */
export function calculateMoveInCost(listing, options = {}) {
  const rentParsed = parseSafeCost(listing?.monthlyRent ?? listing?.rent, null);
  if (!listing || !rentParsed.ok || rentParsed.value <= 0) {
    throw new RangeError("listing.monthlyRent must be a positive finite number");
  }

  const hasPet = Boolean(options.hasPet);
  const firstMonthRent = rentParsed.value;
  const missingFields = [];

  const depositParsed = parseSafeCost(
    listing.securityDeposit,
    listing.securityDeposit === undefined ? firstMonthRent : null
  );
  if (!depositParsed.ok) missingFields.push("securityDeposit");

  const petDepositParsed = hasPet && listing.petPolicy?.allowed
    ? parseSafeCost(listing.petPolicy.petDeposit, listing.petPolicy.petDeposit === undefined ? 0 : null)
    : { ok: true, value: 0 };
  if (!petDepositParsed.ok) missingFields.push("petDeposit");

  const appFeeParsed = parseSafeCost(
    listing.applicationFee,
    listing.applicationFee === undefined ? 0 : null
  );
  if (!appFeeParsed.ok) missingFields.push("applicationFee");

  const available = missingFields.length === 0;
  const totalMoveInCost = available
    ? ROUND_CENTS(firstMonthRent + depositParsed.value + petDepositParsed.value + appFeeParsed.value)
    : null;

  return {
    available,
    missingFields,
    firstMonthRent,
    securityDeposit: depositParsed.value,
    petDeposit: petDepositParsed.value,
    applicationFee: appFeeParsed.value,
    totalMoveInCost,
  };
}

/**
 * Compare and rank apartment listings deterministically based on user preferences.
 * Safely handles listings with missing or malformed pricing without ever emitting NaN.
 * @param {Array<object>} listings
 * @param {object} [preferences]
 * @param {boolean} [preferences.hasPet=false]
 * @param {number} [preferences.maxMonthlyBudget]
 * @param {"monthly_cost" | "move_in_cost" | "balanced"} [preferences.prioritize="balanced"]
 * @returns {Array<object>}
 */
export function rankApartments(listings, preferences = {}) {
  if (!Array.isArray(listings)) {
    throw new TypeError("listings must be an array");
  }
  const hasPet = Boolean(preferences.hasPet);
  const maxBudget =
    typeof preferences.maxMonthlyBudget === "number" && Number.isFinite(preferences.maxMonthlyBudget)
      ? preferences.maxMonthlyBudget
      : null;
  const prioritize = preferences.prioritize || "balanced";

  const enriched = listings.map((listing) => {
    let monthly;
    let moveIn;
    let pricingAvailable = true;

    try {
      monthly = calculateMonthlyCost(listing, { hasPet });
      moveIn = calculateMoveInCost(listing, { hasPet });
      pricingAvailable = monthly.available && moveIn.available;
    } catch {
      pricingAvailable = false;
      monthly = {
        available: false,
        missingFields: ["monthlyRent"],
        baseRent: null,
        estimatedUtilities: null,
        petRent: null,
        monthlyFees: null,
        totalMonthlyCost: null,
      };
      moveIn = {
        available: false,
        missingFields: ["monthlyRent"],
        firstMonthRent: null,
        securityDeposit: null,
        petDeposit: null,
        applicationFee: null,
        totalMoveInCost: null,
      };
    }

    const petCompatible = !hasPet || Boolean(listing?.petPolicy?.allowed);
    const withinBudget =
      maxBudget === null ||
      (pricingAvailable && monthly.totalMonthlyCost !== null && monthly.totalMonthlyCost <= maxBudget);

    let costMetric = null;
    if (pricingAvailable && monthly.totalMonthlyCost !== null && moveIn.totalMoveInCost !== null) {
      if (prioritize === "monthly_cost") {
        costMetric = monthly.totalMonthlyCost;
      } else if (prioritize === "move_in_cost") {
        costMetric = moveIn.totalMoveInCost;
      } else {
        costMetric = ROUND_CENTS(
          monthly.totalMonthlyCost * 12 + (moveIn.totalMoveInCost - monthly.baseRent)
        );
      }
    }

    const annualizedCost =
      pricingAvailable && monthly.totalMonthlyCost !== null && moveIn.applicationFee !== null
        ? ROUND_CENTS(monthly.totalMonthlyCost * 12 + moveIn.applicationFee)
        : null;

    return {
      id: listing?.id ?? "unknown",
      name: listing?.name ?? "Unnamed Property",
      origin: listing?.origin || null,
      bedrooms: typeof listing?.bedrooms === "number" && Number.isFinite(listing.bedrooms) ? listing.bedrooms : null,
      bathrooms: typeof listing?.bathrooms === "number" && Number.isFinite(listing.bathrooms) ? listing.bathrooms : null,
      sqft: typeof listing?.sqft === "number" && Number.isFinite(listing.sqft) ? listing.sqft : null,
      petCompatible,
      withinBudget,
      pricingAvailable,
      monthly,
      moveIn,
      annualizedCost,
      rankingMetric: costMetric,
    };
  });

  enriched.sort((a, b) => {
    if (a.pricingAvailable !== b.pricingAvailable) return a.pricingAvailable ? -1 : 1;
    if (a.petCompatible !== b.petCompatible) return a.petCompatible ? -1 : 1;
    if (a.withinBudget !== b.withinBudget) return a.withinBudget ? -1 : 1;
    if (a.rankingMetric !== null && b.rankingMetric !== null && a.rankingMetric !== b.rankingMetric) {
      return a.rankingMetric - b.rankingMetric;
    }
    return String(a.id).localeCompare(String(b.id));
  });

  return enriched.map((item, index) => ({
    rank: index + 1,
    ...item,
  }));
}
