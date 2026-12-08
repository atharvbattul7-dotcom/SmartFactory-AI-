(() => {
  const $ = (id) => document.getElementById(id);
  const gateway = $("roleGateway");
  const roleButton = $("roleSwitch");
  let activeRole = sessionStorage.getItem("sf_demo_role") || "";

  function applyRole(role) {
    activeRole = role;
    sessionStorage.setItem("sf_demo_role", role);
    gateway?.classList.add("hidden");
    if (roleButton) roleButton.textContent = role === "admin" ? "⬡ ADMIN · Switch role" : "◈ USER · Switch role";
    document.body.dataset.demoRole = role;
    // User permissions requested for the public judge demo: add/delete, view, CSV and copilot.
    // Admin keeps every existing dashboard control.
    document.querySelectorAll(".edit-machine-btn,.sensor-machine-btn,.history-machine-btn,.simulate-machine-btn,#toggleLiveSimulation").forEach(el => {
      el.style.display = role === "admin" ? "" : "none";
    });
    document.querySelectorAll("#showAddMachine,.delete-machine-btn,.view-machine-btn,#csvImportForm,#copilotLauncher").forEach(el => {
      el.style.display = "";
    });
  }
  document.querySelectorAll(".role-option").forEach(btn => btn.addEventListener("click", () => applyRole(btn.dataset.role)));
  roleButton?.addEventListener("click", () => gateway?.classList.remove("hidden"));
  if (activeRole === "user" || activeRole === "admin") applyRole(activeRole);
  else gateway?.classList.remove("hidden");

  const panel = $("factoryCopilot");
  $("copilotLauncher")?.addEventListener("click", () => panel?.classList.toggle("open"));
  $("copilotClose")?.addEventListener("click", () => panel?.classList.remove("open"));

  function addMessage(text, who) {
    const bubble = document.createElement("div");
    bubble.className = `copilot-bubble ${who}`;
    bubble.textContent = text;
    $("copilotMessages")?.appendChild(bubble);
    $("copilotMessages").scrollTop = $("copilotMessages").scrollHeight;
    return bubble;
  }
  async function ask(message) {
    if (!message.trim()) return;
    addMessage(message, "user");
    const waiting = addMessage("Checking current factory records…", "bot");
    try {
      const response = await fetch("/api/assistant", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({message})
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message || "Assistant request failed");
      waiting.textContent = data.answer || "No answer was returned.";
    } catch (error) {
      waiting.textContent = `I couldn't reach the assistant: ${error.message}`;
    }
  }
  $("copilotForm")?.addEventListener("submit", event => {
    event.preventDefault();
    const input = $("copilotInput");
    const value = input.value.trim();
    input.value = "";
    ask(value);
  });
  document.querySelectorAll("[data-prompt]").forEach(btn => btn.addEventListener("click", () => ask(btn.dataset.prompt)));
})();
