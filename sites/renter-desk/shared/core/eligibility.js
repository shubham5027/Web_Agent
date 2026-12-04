/**
 * Deterministic tenant financial & employment eligibility calculations.
 * Pure ES module — never delegates arithmetic or decisions to an LLM.
 */

const ROUND_CENTS = (value) => Math.round(value * 100) / 100;

/**
 * Convert annual gross income to monthly gross income.
 * @param {number} annualIncome
 * @returns {number}
 */
export function calculateMonthlyIncome(annualIncome) {
  if (typeof annualIncome !== "number" || !Number.isFinite(annualIncome) || annualIncome < 0) {
    throw new RangeError("annualIncome must be a non-negative finite number");
  }
  return ROUND_CENTS(annualIncome / 12);
}

/**
 * Compute income-to-rent ratio (monthlyIncome / monthlyRent) and rent burden share.
 * @param {number} monthlyIncome
 * @param {number} monthlyRent
 * @returns {{ incomeToRentRatio: number, rentToIncomeShare: number }}
 */
export function calculateRentToIncomeRatio(monthlyIncome, monthlyRent) {
  if (typeof monthlyIncome !== "number" || !Number.isFinite(monthlyIncome) || monthlyIncome < 0) {
    throw new RangeError("monthlyIncome must be a non-negative finite number");
  }
  if (typeof monthlyRent !== "number" || !Number.isFinite(monthlyRent) || monthlyRent <= 0) {
    throw new RangeError("monthlyRent must be a positive finite number");
  }
  return {
    incomeToRentRatio: ROUND_CENTS(monthlyIncome / monthlyRent),
    rentToIncomeShare: ROUND_CENTS(monthlyRent / monthlyIncome),
  };
}

/**
 * Check 3x monthly rent eligibility deterministically.
 * @param {number} monthlyIncome
 * @param {number} monthlyRent
 * @param {number} [multiplier=3]
 * @returns {{ eligible: boolean, ratio: number, requiredMonthlyIncome: number, shortfall: number }}
 */
export function checkThreeTimesRent(monthlyIncome, monthlyRent, multiplier = 3) {
  if (typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
    throw new RangeError("multiplier must be a positive finite number");
  }
  const { incomeToRentRatio } = calculateRentToIncomeRatio(monthlyIncome, monthlyRent);
  const requiredMonthlyIncome = ROUND_CENTS(monthlyRent * multiplier);
  const eligible = monthlyIncome >= requiredMonthlyIncome;
  const shortfall = eligible ? 0 : ROUND_CENTS(requiredMonthlyIncome - monthlyIncome);
  return {
    eligible,
    ratio: incomeToRentRatio,
    requiredMonthlyIncome,
    shortfall,
  };
}

/**
 * Check employment tenure against a minimum month threshold.
 * @param {number} monthsEmployed
 * @param {number} [minimumMonths=12]
 * @returns {{ eligible: boolean, monthsEmployed: number, minimumMonths: number }}
 */
export function checkEmploymentTenure(monthsEmployed, minimumMonths = 12) {
  if (typeof monthsEmployed !== "number" || !Number.isFinite(monthsEmployed) || monthsEmployed < 0) {
    throw new RangeError("monthsEmployed must be a non-negative finite number");
  }
  if (typeof minimumMonths !== "number" || !Number.isFinite(minimumMonths) || minimumMonths < 0) {
    throw new RangeError("minimumMonths must be a non-negative finite number");
  }
  return {
    eligible: monthsEmployed >= minimumMonths,
    monthsEmployed,
    minimumMonths,
  };
}

/**
 * Validate a map or array of verified predicate claims against required predicates.
 * @param {Array<{ predicate: string, value: boolean, verified?: boolean }> | Record<string, boolean>} predicates
 * @param {string[]} [requiredPredicates=["income_tier_3x", "employment_12m_plus", "clean_ledger"]]
 * @returns {{ eligible: boolean, satisfied: string[], missing: string[], failed: string[] }}
 */
export function validatePredicates(
  predicates,
  requiredPredicates = ["income_tier_3x", "employment_12m_plus", "clean_ledger"]
) {
  const map = new Map();
  if (Array.isArray(predicates)) {
    for (const item of predicates) {
      if (item && typeof item.predicate === "string") {
        const isVerified = item.verified === undefined ? true : Boolean(item.verified);
        map.set(item.predicate, isVerified && item.value === true);
      }
    }
  } else if (predicates && typeof predicates === "object") {
    for (const [key, val] of Object.entries(predicates)) {
      map.set(key, val === true);
    }
  }

  const satisfied = [];
  const missing = [];
  const failed = [];

  for (const req of requiredPredicates) {
    if (!map.has(req)) {
      missing.push(req);
    } else if (map.get(req) === true) {
      satisfied.push(req);
    } else {
      failed.push(req);
    }
  }

  return {
    eligible: missing.length === 0 && failed.length === 0,
    satisfied,
    missing,
    failed,
  };
}

/**
 * Produce a deterministic overall tenant eligibility decision.
 * Supports either direct numeric inputs (inside attestor-vault) or verified predicates (on landlord origins).
 * @param {object} input
 * @returns {{ eligible: boolean, checks: object, reasons: string[] }}
 */
export function evaluateEligibility(input = {}) {
  const reasons = [];
  const checks = {};

  if (input.predicates !== undefined) {
    const predicateResult = validatePredicates(input.predicates, input.requiredPredicates);
    checks.predicates = predicateResult;
    if (!predicateResult.eligible) {
      if (predicateResult.missing.length) {
        reasons.push(`Missing required predicates: ${predicateResult.missing.join(", ")}`);
      }
      if (predicateResult.failed.length) {
        reasons.push(`Failed required predicates: ${predicateResult.failed.join(", ")}`);
      }
    }
  }

  const monthlyIncome =
    input.monthlyIncome !== undefined
      ? input.monthlyIncome
      : input.annualIncome !== undefined
        ? calculateMonthlyIncome(input.annualIncome)
        : undefined;

  if (monthlyIncome !== undefined && input.monthlyRent !== undefined) {
    const rentCheck = checkThreeTimesRent(monthlyIncome, input.monthlyRent, input.multiplier ?? 3);
    checks.income = rentCheck;
    if (!rentCheck.eligible) {
      reasons.push(
        `Monthly income $${monthlyIncome} is below required $${rentCheck.requiredMonthlyIncome} (${input.multiplier ?? 3}x rent)`
      );
    }
  }

  if (input.monthsEmployed !== undefined) {
    const tenureCheck = checkEmploymentTenure(input.monthsEmployed, input.minimumMonths ?? 12);
    checks.employment = tenureCheck;
    if (!tenureCheck.eligible) {
      reasons.push(`Employment tenure ${input.monthsEmployed}m is below ${tenureCheck.minimumMonths}m`);
    }
  }

  if (input.cleanLedger !== undefined) {
    const clean = input.cleanLedger === true;
    checks.cleanLedger = { eligible: clean };
    if (!clean) {
      reasons.push("Ledger check did not pass");
    }
  }

  const hasAnyCheck = Object.keys(checks).length > 0;
  return {
    eligible: hasAnyCheck && reasons.length === 0,
    checks,
    reasons,
  };
}
