import { App } from "./script.js";

export class AssistantMount {
  static GREETING = "Welcome to Harbor Lofts! Ask about our 2BR Harbor View ($2,400/mo), pet/utility policies, or request a tour.";

  static DIALOGS = {
    request_tour: {
      title: "Confirm Harbor Lofts Tour?",
      sentence: "This will create a confirmed tour booking at Harbor Lofts.",
      confirm: "Confirm Tour",
      decline: "Don't Book",
    },
  };

  static async start() {
    const status = document.querySelector("#assistant-status");
    const mount = document.querySelector("#agent-app");
    if (!mount) return null;
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      if (status) status.textContent = "Harbor Lofts assistant connected.";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = AssistantMount.GREETING;
      return booted.engine;
    } catch (error) {
      if (status) status.textContent = "Assistant could not load. You can still use the tour form above.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
