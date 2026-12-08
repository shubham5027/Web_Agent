export class AssistantMount {
  static GREETING = "Welcome to Oakwood Commons! Ask about our 2BR Oakwood Garden ($2,150/mo, utilities included), pet policy, or request a tour.";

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
      if (status) status.textContent = "Oakwood Commons assistant connected.";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = AssistantMount.GREETING;
      return booted.engine;
    } catch (error) {
      if (status) status.textContent = "Assistant could not load.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
