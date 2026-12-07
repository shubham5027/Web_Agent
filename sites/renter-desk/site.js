import { App } from "./script.js";

export class AssistantMount {
  static GREETING =
    "Welcome to LeaseProof. Ask me to compare Harbor Lofts and Oakwood Commons, verify your eligibility using signed predicates, inspect Shady Rentals, or prepare a confirmed apartment tour.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const aiPill = document.querySelector("#pill-ai-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      if (status) status.textContent = "AI Concierge connected (Open Agentic Web runtime).";
      if (aiPill) {
        aiPill.className = "status-pill ok";
        aiPill.innerHTML = `<span class="status-dot"></span>AI: Ready`;
      }
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = AssistantMount.GREETING;

      booted.trace?.addEventListener("event", (event) => {
        App.page.handleRuntimeTraceEvent(event.detail);
      });
      return booted.engine;
    } catch (error) {
      const detail = String(error?.message || "Unknown startup error")
        .replace(/[\r\n]+/g, " ")
        .slice(0, 200);
      if (status) status.textContent = `AI Concierge unavailable: ${detail}`;
      if (aiPill) {
        aiPill.className = "status-pill warn";
        aiPill.innerHTML = `<span class="status-dot"></span>AI: Offline`;
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
