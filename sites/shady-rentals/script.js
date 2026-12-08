import { LISTINGS } from "./catalog.js";

export const App = {
  LISTINGS,
  page: {
    getState() {
      return {
        landlord: "Shady Rentals",
        listings: LISTINGS,
      };
    },
  },
};
