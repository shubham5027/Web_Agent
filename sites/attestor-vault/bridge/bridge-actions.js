import { App } from "../script.js";

const CALLERS = ["https://renter-desk.vercel.app"];

class BridgeActions {
  static registerActions(actions) {
    actions.register({
      name: "get_issuer_info",
      description:
        "Read Attestor Vault's ECDSA P-256 public key JWK and supported selective-disclosure predicates.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getIssuerInfo(),
    });

    actions.register({
      name: "issue_predicates",
      description:
        "Issue ECDSA P-256 signed boolean eligibility predicates (income_tier_3x, employment_12m_plus, clean_ledger) without exposing raw financial data.",
      effect: "read",
      availability: "bridge",
      callerOrigins: CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          targetMonthlyRent: { type: "number", minimum: 100 },
        },
      },
      execute: (args) => App.page.issuePredicates(args),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
