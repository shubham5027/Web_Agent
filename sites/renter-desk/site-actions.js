import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_tenant_profile",
      description:
        "Read the tenant's verified boolean eligibility predicates (income_tier_3x, employment_12m_plus, clean_ledger) and apartment preferences. Never exposes raw bank numbers, IBANs, SSNs, or exact balances.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getTenantProfile(),
    });

    actions.register({
      name: "verify_peer_trust",
      description:
        "Verify a landlord peer's origin allowlist, manifest, and SHA-256 network digest before interacting with it.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["peerUrl"],
        properties: {
          peerUrl: {
            type: "string",
            description: "Full peer network URL, e.g. https://harbor-lofts.vercel.app/harbor_lofts",
          },
        },
      },
      execute: (args) => App.page.verifyPeerTrust(args),
    });

    actions.register({
      name: "compare_listings",
      description:
        "Deterministically compute monthly total cost, move-in cost, and rank apartment listings.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["listings"],
        properties: {
          hasPet: { type: "boolean" },
          maxMonthlyBudget: { type: "number" },
          listings: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "name", "monthlyRent"],
              properties: {
                id: { type: "string", minLength: 1 },
                name: { type: "string", minLength: 1 },
                origin: { type: "string" },
                address: { type: "string" },
                bedrooms: { type: "number", minimum: 0 },
                bathrooms: { type: "number", minimum: 0 },
                sqft: { type: "number", minimum: 0 },
                monthlyRent: { type: "number", minimum: 1 },
                securityDeposit: { type: "number", minimum: 0 },
                utilitiesIncluded: { type: "boolean" },
                estimatedUtilities: { type: "number", minimum: 0 },
                utilityNotes: { type: "string" },
                applicationFee: { type: "number", minimum: 0 },
                monthlyFees: { type: "number", minimum: 0 },
                availableSlots: {
                  type: "array",
                  items: { type: "string" },
                },
                requiredPredicates: {
                  type: "array",
                  items: { type: "string" },
                },
                petPolicy: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    allowed: { type: "boolean" },
                    maxPets: { type: "number", minimum: 0 },
                    monthlyPetRent: { type: "number", minimum: 0 },
                    petDeposit: { type: "number", minimum: 0 },
                    notes: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
      execute: (args) => App.page.compareListings(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
