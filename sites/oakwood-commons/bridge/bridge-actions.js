import { App } from "../script.js";

const CALLERS = ["https://renter-desk.vercel.app"];

class BridgeActions {
  static registerActions(actions) {
    actions.register({
      name: "get_listings",
      description:
        "Read Oakwood Commons apartment listings, monthly rent ($2,150), included utilities, deposit, pet policy, and available tour slots.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });

    actions.register({
      name: "check_eligibility",
      description:
        "Check tenant eligibility for Oakwood Commons using boolean predicates only.",
      effect: "read",
      availability: "bridge",
      callerOrigins: CALLERS,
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
        "Request an apartment tour on Oakwood Commons' own origin with explicit visitor confirmation.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["propertyId", "date", "slot"],
        properties: {
          propertyId: { type: "string", enum: App.page.catalogIds() },
          date: { type: "string" },
          slot: { type: "string", enum: ["09:30", "13:00", "15:30"] },
        },
      },
      execute: (args) => {
        const check = App.page.checkTour({
          propertyId: args.propertyId,
          date: args.date,
          slot: args.slot,
          visitorName: "Verified Tenant",
        });
        if (!check.ok) return check;
        return new Promise((resolve) => {
          const dialog = document.createElement("dialog");
          dialog.innerHTML = `
            <h2>Confirm Tour at Oakwood Commons</h2>
            <p>Origin: <strong>${window.location.origin}</strong></p>
            <p>Property: ${check.propertyName}</p>
            <p>Date &amp; Slot: ${check.date} at ${check.slot}</p>
            <label>Your Name: <input id="lp-visitor-name" type="text" required value="Alex Rivera" /></label>
            <div style="margin-top:12px;display:flex;gap:8px;">
              <button id="lp-confirm" type="button">Confirm Tour</button>
              <button id="lp-cancel" type="button">Cancel</button>
            </div>
          `;
          document.body.append(dialog);
          dialog.querySelector("#lp-confirm").addEventListener("click", () => {
            const visitorName = dialog.querySelector("#lp-visitor-name").value;
            dialog.close();
            dialog.remove();
            resolve(App.page.requestTour({ ...args, visitorName }));
          });
          dialog.querySelector("#lp-cancel").addEventListener("click", () => {
            dialog.close();
            dialog.remove();
            resolve({ ok: false, reason: "Visitor cancelled tour confirmation on Oakwood Commons." });
          });
          dialog.showModal();
        });
      },
    });
  }
}

export const registerActions = BridgeActions.registerActions;
