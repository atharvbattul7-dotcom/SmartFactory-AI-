/* SmartFactory AI appearance preference. Dark remains the default. */
(function () {
  const root = document.documentElement;
  const button = document.getElementById("themeToggle");
  const storageKey = "smartfactory-ai-theme";
  function applyTheme(theme) {
    const isLight = theme === "light";
    root.dataset.theme = isLight ? "light" : "dark";
    if (button) {
      button.setAttribute("aria-pressed", String(isLight));
      button.setAttribute("aria-label", isLight ? "Switch to dark theme" : "Switch to light theme");
      const icon = button.querySelector(".theme-toggle-icon");
      const label = button.querySelector(".theme-toggle-label");
      if (icon) icon.textContent = isLight ? "🌙" : "☀️";
      if (label) label.textContent = isLight ? "Dark mode" : "Light mode";
    }
  }
  let savedTheme = "dark";
  try { savedTheme = localStorage.getItem(storageKey) || "dark"; } catch (_) {}
  applyTheme(savedTheme === "light" ? "light" : "dark");
  if (button) {
    button.addEventListener("click", function () {
      const nextTheme = root.dataset.theme === "light" ? "dark" : "light";
      applyTheme(nextTheme);
      try { localStorage.setItem(storageKey, nextTheme); } catch (_) {}
    });
  }
})();
