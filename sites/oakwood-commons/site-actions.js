import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_listings",
      description:
        "Read Oakwood Commons apartment listings, monthly rent ($2,150), included utilities, deposit, pet policy, and available tour slots.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });

    actions.register({
      name: "check_eligibility",
      description:
        "Check tenant eligibility for Oakwood Commons using boolean predicates only (income_tier_3x, employment_12m_plus, clean_ledger).",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["predicates"],
        properties: {
          propertyId: { type: "string", enum: App.page.catalogIds() },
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
        "Request an apartment tour at Oakwood Commons. Irreversible action requiring explicit user confirmation.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["propertyId", "date", "slot", "visitorName"],
        properties: {
          propertyId: { type: "string", enum: App.page.catalogIds() },
          date: { type: "string" },
          slot: { type: "string", enum: ["09:30", "13:00", "15:30"] },
          visitorName: { type: "string", maxLength: 80 },
        },
      },
      execute: (args) => App.page.requestTour(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
