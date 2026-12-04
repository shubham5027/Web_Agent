import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_listings",
      description: "Read Shady Rentals apartment listings.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
  }
}

export const registerActions = SiteActions.registerActions;
