import { calculateMonthlyIncome, checkEmploymentTenure, checkThreeTimesRent } from "./shared/core/eligibility.js";
import {
  ALLOWED_PREDICATES,
  exportIssuerKeyPairJwk,
  generateIssuerKeyPair,
  importIssuerPrivateKeyJwk,
  issuePredicateClaim,
} from "./shared/packages/selective-disclosure-bridge/index.js";

// Private internal bank/employment fixture — NEVER exposed cross-origin or to landlords.
const PRIVATE_TENANT_LEDGER = Object.freeze({
  subjectId: "tenant-demo-001",
  annualIncome: 96000,
  monthsEmployed: 18,
  cleanLedger: true,
  internalIbanMasked: "****3000",
  internalBalanceWithheld: true,
});

class AttestorVaultPage {
  constructor() {
    this.keyPairPromise = null;
    this.issuerMeta = {
      id: "attestor-vault-v1",
      name: "Attestor Vault Bank & Employment Authority",
      origin: typeof window !== "undefined" ? window.location.origin : "https://attestor-vault.vercel.app",
    };
  }

  async ensureKeys() {
    if (!this.keyPairPromise) {
      this.keyPairPromise = (async () => {
        // Reuse the session-scoped demo key when available so claims issued
        // on one page still verify on another within the same browser session.
        const store = typeof sessionStorage !== "undefined" ? sessionStorage : null;
        try {
          const stored = store ? JSON.parse(store.getItem("av-issuer-key") || "null") : null;
          if (stored?.privateKeyJwk && stored?.publicKeyJwk) {
            const privateKey = await importIssuerPrivateKeyJwk(stored.privateKeyJwk);
            return { kp: { privateKey }, publicKeyJwk: stored.publicKeyJwk };
          }
        } catch { /* fall through to fresh key */ }
        const kp = await generateIssuerKeyPair();
        const jwk = await exportIssuerKeyPairJwk(kp);
        try { store?.setItem("av-issuer-key", JSON.stringify(jwk)); } catch { /* ignore */ }
        return { kp, publicKeyJwk: jwk.publicKeyJwk };
      })();
    }
    return this.keyPairPromise;
  }

  async getIssuerInfo() {
    const { publicKeyJwk } = await this.ensureKeys();
    return {
      ok: true,
      issuer: this.issuerMeta,
      supportedPredicates: ALLOWED_PREDICATES,
      publicKeyJwk,
      policy: "Zero-leak: raw balances, IBANs, SSNs, and salaries never leave Attestor Vault.",
    };
  }

  async issuePredicates({ targetMonthlyRent = 2400 } = {}) {
    const rent = Number(targetMonthlyRent);
    if (!Number.isFinite(rent) || rent <= 0) {
      return { ok: false, reason: "targetMonthlyRent must be a positive number." };
    }

    const { kp, publicKeyJwk } = await this.ensureKeys();
    const monthlyIncome = calculateMonthlyIncome(PRIVATE_TENANT_LEDGER.annualIncome);
    const incomeCheck = checkThreeTimesRent(monthlyIncome, rent, 3);
    const tenureCheck = checkEmploymentTenure(PRIVATE_TENANT_LEDGER.monthsEmployed, 12);

    const claims = await Promise.all([
      issuePredicateClaim({
        predicate: "income_tier_3x",
        value: incomeCheck.eligible,
        tier: incomeCheck.eligible ? "tier_3x_plus" : "below_3x",
        subjectId: PRIVATE_TENANT_LEDGER.subjectId,
        issuer: this.issuerMeta,
        privateKey: kp.privateKey,
      }),
      issuePredicateClaim({
        predicate: "employment_12m_plus",
        value: tenureCheck.eligible,
        subjectId: PRIVATE_TENANT_LEDGER.subjectId,
        issuer: this.issuerMeta,
        privateKey: kp.privateKey,
      }),
      issuePredicateClaim({
        predicate: "clean_ledger",
        value: PRIVATE_TENANT_LEDGER.cleanLedger,
        subjectId: PRIVATE_TENANT_LEDGER.subjectId,
        issuer: this.issuerMeta,
        privateKey: kp.privateKey,
      }),
    ]);

    return {
      ok: true,
      issuer: this.issuerMeta,
      publicKeyJwk,
      claims,
      withheld: ["annualIncome", "monthlyIncome", "exactBalance", "iban", "accountNumber", "ssn"],
    };
  }
}

export const App = {
  page: new AttestorVaultPage(),
};

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    const btn = document.querySelector("#btn-preview-claims");
    const out = document.querySelector("#claims-preview");
    if (btn && out) {
      btn.addEventListener("click", async () => {
        const rentInput = document.querySelector("#demo-rent");
        const rent = rentInput ? Number(rentInput.value) : 2400;
        const res = await App.page.issuePredicates({ targetMonthlyRent: Number.isFinite(rent) && rent > 0 ? rent : 2400 });
        out.textContent = JSON.stringify(res, null, 2);
      });
    }
  });
}
