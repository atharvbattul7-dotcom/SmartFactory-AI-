/* Factory Intelligence Hub: renders transparent analysis from Flask endpoints. */
document.addEventListener("DOMContentLoaded", () => {
  const result = document.getElementById("intelResult");
  if (!result) return;
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  document.querySelectorAll("[data-intel]").forEach(button => {
    button.addEventListener("click", async () => {
      const module = button.dataset.intel;
      const original = button.textContent;
      button.disabled = true;
      button.textContent = "Analyzing…";
      result.innerHTML = '<div class="intel-empty"><span>⟳</span><div><strong>Analyzing factory records…</strong><p>Reading the latest saved project data.</p></div></div>';
      try {
        const response = await fetch(`/api/intelligence/${encodeURIComponent(module)}`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Analysis failed.");
        const item = payload.result || {};
        const metrics = (item.metrics || []).map(m =>
          `<div class="intel-metric"><span>${escapeHTML(m.label)}</span><strong>${escapeHTML(m.value)}</strong></div>`
        ).join("");
        const findings = (item.findings || []).map(f => `<li>${escapeHTML(f)}</li>`).join("");
        result.innerHTML = `
          <div class="intel-result-head"><div><h3>${escapeHTML(item.title)}</h3><p>${escapeHTML(item.summary)}</p></div><span class="intel-status">${escapeHTML(item.status)}</span></div>
          <div class="intel-metrics">${metrics}</div>
          <strong style="font-size:12px;color:#effaff">Analysis & next steps</strong>
          <ul class="intel-findings">${findings}</ul>
          <p class="intel-data-note">${escapeHTML(item.data_note)}</p>`;
        result.scrollIntoView({behavior:"smooth", block:"nearest"});
      } catch (error) {
        result.innerHTML = `<div class="intel-empty"><span>⚠</span><div><strong>Could not load this module</strong><p>${escapeHTML(error.message)}</p></div></div>`;
      } finally {
        button.disabled = false;
        button.textContent = original;
      }
    });
  });
});
