import { App } from "./script.js";

export class AssistantMount {
  static GREETING = "I am your LeaseProof Renter Desk assistant. I can verify Harbor Lofts, check your apartment eligibility using signed predicates without leaking raw PII, and help request a confirmed tour.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      status.textContent = "Renter Desk assistant connected.";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = AssistantMount.GREETING;
      return booted.engine;
    } catch (error) {
      const detail = String(error?.message || "Unknown startup error")
        .replace(/[\r\n]+/g, " ")
        .slice(0, 240);
      status.textContent = `Assistant startup failed: ${detail}`;
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
