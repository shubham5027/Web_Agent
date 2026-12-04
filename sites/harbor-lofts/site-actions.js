import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_listings",
      description:
        "Read Harbor Lofts apartment listings, monthly rent, security deposit, utilities, pet policy, required eligibility predicates, and available tour slots.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    });

    actions.register({
      name: "check_eligibility",
      description:
        "Check tenant eligibility for Harbor Lofts using boolean/tiered predicates only (income_tier_3x, employment_12m_plus, clean_ledger). Never pass raw financial numbers, IBANs, SSNs, or balances.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["predicates"],
        properties: {
          propertyId: {
            type: "string",
            enum: App.page.catalogIds(),
            description: "Listing id from website_get_listings.",
          },
          predicates: {
            type: "object",
            additionalProperties: false,
            properties: {
              income_tier_3x: { type: "boolean" },
              employment_12m_plus: { type: "boolean" },
              clean_ledger: { type: "boolean" },
            },
          },
        },
      },
      execute: (args) => App.page.checkEligibility(args),
    });

    actions.register({
      name: "request_tour",
      description:
        "Request an apartment tour at Harbor Lofts. Irreversible action requiring explicit user confirmation.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["propertyId", "date", "slot", "visitorName"],
        properties: {
          propertyId: {
            type: "string",
            enum: App.page.catalogIds(),
          },
          date: {
            type: "string",
            description: "Tour date in YYYY-MM-DD format.",
          },
          slot: {
            type: "string",
            enum: ["10:00", "14:00", "16:30"],
            description: "Available 24-hour HH:MM tour slot.",
          },
          visitorName: {
            type: "string",
            maxLength: 80,
          },
        },
      },
      execute: (args) => App.page.requestTour(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
