/**
 * Fail-closed PII & Secret Firewall for outbound action arguments and slyData.
 * Combines structured field-name inspection, value-pattern checks, Luhn validation,
 * and explicit safe-key allowlists. Never logs raw sensitive values.
 */

const SENSITIVE_FIELD_RULES = [
  { category: "iban", keys: ["iban", "iban_number", "international_bank_account"] },
  { category: "bank_account", keys: ["accountnumber", "account_number", "bankaccount", "bank_account", "acct_num"] },
  { category: "routing_number", keys: ["routingnumber", "routing_number", "abarouting", "aba_routing", "swift_bic"] },
  { category: "ssn", keys: ["ssn", "socialsecurity", "social_security", "social_security_number", "tin"] },
  { category: "pan", keys: ["pan", "cardnumber", "card_number", "creditcard", "credit_card", "debitcard", "cvv", "cvc"] },
  {
    category: "exact_balance",
    keys: [
      "balance",
      "exactbalance",
      "exact_balance",
      "accountbalance",
      "account_balance",
      "checkingbalance",
      "savingsbalance",
      "annualincome",
      "annual_income",
      "monthlyincome",
      "monthly_income",
      "salary",
      "networth",
    ],
  },
  {
    category: "api_key_or_credential",
    keys: [
      "apikey",
      "api_key",
      "secret",
      "secretkey",
      "secret_key",
      "privatekey",
      "private_key",
      "accesstoken",
      "access_token",
      "authtoken",
      "auth_token",
      "password",
      "passwd",
      "authorization",
      "bearer",
      "byokkey",
      "byok_key",
    ],
  },
];

// Explicit allowlist of field names that are safe domain concepts (not raw PII)
const SAFE_ALLOWLIST_KEYS = new Set([
  "monthlyrent",
  "monthly_rent",
  "securitydeposit",
  "security_deposit",
  "applicationfee",
  "application_fee",
  "bedrooms",
  "propertyid",
  "property_id",
  "date",
  "slot",
  "visitorname",
  "visitor_name",
  "predicate",
  "predicates",
  "claims",
  "value",
  "tier",
  "issuer",
  "issuedat",
  "expiresat",
  "nonce",
  "signature",
  "subjectid",
  "version",
]);

const IBAN_VALUE_RE = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}\b/;
const SSN_VALUE_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const API_KEY_VALUE_RE = /\b(sk-(?:or-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}|otk_(?:v1_)?[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/;
const CARD_CANDIDATE_RE = /\b(?:\d[ -]*?){13,19}\b/g;

function normalizeKey(key) {
  return String(key).toLowerCase().replace(/[^a-z0-9_]/g, "");
}

function luhnCheck(digits) {
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (doubleDigit) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

function detectSensitiveField(key) {
  const norm = normalizeKey(key);
  if (SAFE_ALLOWLIST_KEYS.has(norm)) return null;
  for (const rule of SENSITIVE_FIELD_RULES) {
    if (rule.keys.includes(norm)) {
      return rule.category;
    }
  }
  return null;
}

function detectSensitiveValue(str, currentKey) {
  if (typeof str !== "string" || !str.length) return null;
  const normKey = currentKey ? normalizeKey(currentKey) : "";

  if (API_KEY_VALUE_RE.test(str)) {
    return "api_key_or_credential";
  }
  if (SSN_VALUE_RE.test(str)) {
    return "ssn";
  }
  if (IBAN_VALUE_RE.test(str)) {
    // Avoid false positives on signed base64url signatures/nonces
    if (normKey !== "signature" && normKey !== "nonce") {
      return "iban";
    }
  }
  if (normKey !== "signature" && normKey !== "nonce" && normKey !== "issuedat" && normKey !== "expiresat") {
    CARD_CANDIDATE_RE.lastIndex = 0;
    let match;
    while ((match = CARD_CANDIDATE_RE.exec(str)) !== null) {
      const digits = match[0].replace(/[^\d]/g, "");
      if (digits.length >= 13 && digits.length <= 19 && luhnCheck(digits)) {
        return "pan";
      }
    }
  }
  return null;
}

/**
 * Inspect an outbound payload (action arguments or slyData) for raw PII or secrets.
 * Never includes raw sensitive values in the returned violations.
 * @param {unknown} payload
 * @returns {{ allowed: boolean, violations: Array<{ path: string, category: string, reason: string }> }}
 */
export function inspectPayload(payload) {
  const violations = [];
  const seen = new WeakSet();

  function walk(node, path, currentKey) {
    if (node === null || node === undefined) return;

    if (typeof node === "string") {
      const cat = detectSensitiveValue(node, currentKey);
      if (cat) {
        violations.push({
          path,
          category: cat,
          reason: `Sensitive ${cat} pattern detected at "${path}" (value redacted).`,
        });
      }
      return;
    }

    if (typeof node === "number" || typeof node === "boolean") {
      return;
    }

    if (typeof node !== "object") {
      violations.push({
        path,
        category: "unsupported_type",
        reason: `Unsupported payload type "${typeof node}" at "${path}" (fail-closed).`,
      });
      return;
    }

    if (seen.has(node)) {
      violations.push({
        path,
        category: "circular_reference",
        reason: `Circular reference detected at "${path}" (fail-closed).`,
      });
      return;
    }
    seen.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        walk(node[i], `${path}[${i}]`, currentKey);
      }
      return;
    }

    for (const [key, value] of Object.entries(node)) {
      const childPath = path === "$" ? `$.${key}` : `${path}.${key}`;
      const fieldCat = detectSensitiveField(key);
      if (fieldCat && value !== undefined && value !== null) {
        violations.push({
          path: childPath,
          category: fieldCat,
          reason: `Prohibited sensitive field "${key}" (${fieldCat}) at "${childPath}" (value redacted).`,
        });
        continue;
      }
      walk(value, childPath, key);
    }
  }

  walk(payload, "$", "");

  return {
    allowed: violations.length === 0,
    violations,
  };
}
