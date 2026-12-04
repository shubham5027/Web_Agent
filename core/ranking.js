/**
 * Deterministic apartment cost calculation, comparison, and ranking.
 * Pure ES module — never delegates arithmetic or ranking to an LLM.
 */

const ROUND_CENTS = (value) => Math.round(value * 100) / 100;

/**
 * Calculate estimated total monthly cost for a listing.
 * @param {object} listing
 * @param {object} [options]
 * @param {boolean} [options.hasPet=false]
 * @returns {{ baseRent: number, estimatedUtilities: number, petRent: number, monthlyFees: number, totalMonthlyCost: number }}
 */
export function calculateMonthlyCost(listing, options = {}) {
  if (!listing || typeof listing.monthlyRent !== "number" || !Number.isFinite(listing.monthlyRent) || listing.monthlyRent <= 0) {
    throw new RangeError("listing.monthlyRent must be a positive finite number");
  }
  const hasPet = Boolean(options.hasPet);
  const baseRent = ROUND_CENTS(listing.monthlyRent);
  const utilitiesIncluded = Boolean(listing.utilitiesIncluded);
  const estimatedUtilities = utilitiesIncluded
    ? 0
    : ROUND_CENTS(Number(listing.estimatedUtilities ?? 0));
  const petRent = hasPet && listing.petPolicy?.allowed
    ? ROUND_CENTS(Number(listing.petPolicy.monthlyPetRent ?? 0))
    : 0;
  const monthlyFees = ROUND_CENTS(Number(listing.monthlyFees ?? 0));

  return {
    baseRent,
    estimatedUtilities,
    petRent,
    monthlyFees,
    totalMonthlyCost: ROUND_CENTS(baseRent + estimatedUtilities + petRent + monthlyFees),
  };
}

/**
 * Calculate total upfront move-in cost (first month + deposits + one-time fees).
 * @param {object} listing
 * @param {object} [options]
 * @param {boolean} [options.hasPet=false]
 * @returns {{ firstMonthRent: number, securityDeposit: number, petDeposit: number, applicationFee: number, totalMoveInCost: number }}
 */
export function calculateMoveInCost(listing, options = {}) {
  if (!listing || typeof listing.monthlyRent !== "number" || !Number.isFinite(listing.monthlyRent) || listing.monthlyRent <= 0) {
    throw new RangeError("listing.monthlyRent must be a positive finite number");
  }
  const hasPet = Boolean(options.hasPet);
  const firstMonthRent = ROUND_CENTS(listing.monthlyRent);
  const securityDeposit = ROUND_CENTS(Number(listing.securityDeposit ?? listing.monthlyRent));
  const petDeposit = hasPet && listing.petPolicy?.allowed
    ? ROUND_CENTS(Number(listing.petPolicy.petDeposit ?? 0))
    : 0;
  const applicationFee = ROUND_CENTS(Number(listing.applicationFee ?? 0));

  return {
    firstMonthRent,
    securityDeposit,
    petDeposit,
    applicationFee,
    totalMoveInCost: ROUND_CENTS(firstMonthRent + securityDeposit + petDeposit + applicationFee),
  };
}

/**
 * Compare and rank apartment listings deterministically based on user preferences.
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
  const maxBudget = typeof preferences.maxMonthlyBudget === "number" ? preferences.maxMonthlyBudget : null;
  const prioritize = preferences.prioritize || "balanced";

  const enriched = listings.map((listing) => {
    const monthly = calculateMonthlyCost(listing, { hasPet });
    const moveIn = calculateMoveInCost(listing, { hasPet });
    const petCompatible = !hasPet || Boolean(listing.petPolicy?.allowed);
    const withinBudget = maxBudget === null || monthly.totalMonthlyCost <= maxBudget;

    let costMetric;
    if (prioritize === "monthly_cost") {
      costMetric = monthly.totalMonthlyCost;
    } else if (prioritize === "move_in_cost") {
      costMetric = moveIn.totalMoveInCost;
    } else {
      // Balanced: 12-month annualized cost + upfront deposit/fee burden
      costMetric = ROUND_CENTS(monthly.totalMonthlyCost * 12 + (moveIn.totalMoveInCost - monthly.baseRent));
    }

    return {
      id: listing.id,
      name: listing.name,
      origin: listing.origin || null,
      bedrooms: listing.bedrooms ?? null,
      petCompatible,
      withinBudget,
      monthly,
      moveIn,
      annualizedCost: ROUND_CENTS(monthly.totalMonthlyCost * 12 + moveIn.applicationFee),
      rankingMetric: costMetric,
    };
  });

  enriched.sort((a, b) => {
    // Eligible/compatible listings first
    if (a.petCompatible !== b.petCompatible) return a.petCompatible ? -1 : 1;
    if (a.withinBudget !== b.withinBudget) return a.withinBudget ? -1 : 1;
    if (a.rankingMetric !== b.rankingMetric) return a.rankingMetric - b.rankingMetric;
    return String(a.id).localeCompare(String(b.id));
  });

  return enriched.map((item, index) => ({
    rank: index + 1,
    ...item,
  }));
}
