export class AssistantMount {
  static GREETING = "Attestor Vault ready. I can issue signed ECDSA P-256 eligibility predicates without exposing your raw financial records.";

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
      if (status) status.textContent = "Attestor Vault assistant connected.";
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
