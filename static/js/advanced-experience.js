/* Interactive SmartFactory visual twin, voice, anomaly lab and report tools. */
(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let machines = [];
  let selectedImage = null;
  let recognizedText = "";

  async function loadTwin() {
    const host = $("twinMachineNodes");
    try {
      const response = await fetch("/api/data");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load machine data");
      const riskById = new Map((data.maintenance_report || []).map(item => [String(item.id), item]));
      machines = (data.machines || []).map(machine => ({...machine, ...(riskById.get(String(machine.id)) || {})}));
      host.innerHTML = "";
      const select = $("anomalyMachineSelect");
      select.innerHTML = machines.map(m => `<option value="${Number(m.id)}">${esc(m.name)}</option>`).join("") || '<option value="">No machines available</option>';
      machines.forEach((machine, index) => {
        const node = document.createElement("button");
        node.type = "button";
        node.className = "twin-machine-node";
        node.dataset.status = machine.status;
        node.innerHTML = `<span class="node-light"></span><span class="machine-emoji">${["⚙️","🦾","🏗️","🔩","🛞"][index % 5]}</span><small>${esc(machine.name)}</small>`;
        node.addEventListener("click", () => showMachine(machine, node));
        host.appendChild(node);
      });
      if (machines.length) showMachine(machines[0], host.firstElementChild);
      else host.innerHTML = '<div class="twin-loading">No machines are registered yet.</div>';
    } catch (error) {
      host.innerHTML = `<div class="twin-loading">${esc(error.message)}</div>`;
    }
  }

  function showMachine(machine, node) {
    document.querySelectorAll(".twin-machine-node").forEach(el => el.classList.remove("selected"));
    node?.classList.add("selected");
    const detail = $("twinMachineDetail");
    const temp = machine.temperature ?? "N/A";
    const vibration = machine.vibration ?? "N/A";
    const risk = Number(machine.risk_score ?? 0);
    const riskName = machine.risk || "Unknown";
    const riskClass = riskName.toLowerCase();
    detail.innerHTML = `
      <span class="experience-eyebrow">MACHINE INSPECTOR</span>
      <h3>${esc(machine.name)}</h3><p>Current registered state: <strong>${esc(machine.status)}</strong></p>
      <div class="twin-detail-grid">
        <div class="twin-detail-stat"><small>Efficiency</small><strong>${esc(machine.efficiency)}%</strong></div>
        <div class="twin-detail-stat"><small>Temperature</small><strong>${esc(temp)}${temp === "N/A" ? "" : "°C"}</strong></div>
        <div class="twin-detail-stat"><small>Vibration</small><strong>${esc(vibration)}</strong></div>
        <div class="twin-detail-stat"><small>Risk score</small><strong>${esc(risk)}%</strong></div>
      </div>
      <span class="twin-risk ${riskClass}">${esc(riskName)} risk indicator</span>
      <p style="margin-top:12px">These values come from the latest saved machine record and existing rule-based assessment.</p>`;
  }

  $("visionImageInput")?.addEventListener("change", event => {
    selectedImage = event.target.files?.[0] || null;
    const preview = $("visionPreview");
    if (selectedImage) {
      preview.src = URL.createObjectURL(selectedImage);
      preview.classList.remove("hidden");
    } else {
      preview.removeAttribute("src");
      preview.classList.add("hidden");
    }
    $("runVisionInspection").disabled = !selectedImage;
    $("visionResult").textContent = selectedImage ? "Image ready. Select Analyze image with AI to inspect it." : "Choose an image to begin.";
  });

  $("runVisionInspection")?.addEventListener("click", async () => {
    if (!selectedImage) return;
    const button = $("runVisionInspection");
    button.disabled = true; button.textContent = "Analyzing image…";
    $("visionResult").textContent = "Sending image for visual analysis. Please wait…";
    try {
      const form = new FormData();
      form.append("image", selectedImage);
      const response = await fetch("/api/vision-inspect", {method:"POST", body:form});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Image analysis failed.");
      $("visionResult").textContent = `${data.analysis}\n\n${data.note}`;
    } catch (error) {
      $("visionResult").textContent = error.message;
    } finally {
      button.disabled = !selectedImage;
      button.textContent = "Analyze image with AI";
    }
  });

  $("runAnomalyLab")?.addEventListener("click", async () => {
    const machineId = $("anomalyMachineSelect").value;
    const output = $("anomalyResult");
    if (!machineId) { output.textContent = "No machine is available."; return; }
    output.textContent = "Loading saved sensor history…";
    try {
      const response = await fetch(`/api/analytics?machine_id=${encodeURIComponent(machineId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not read sensor history.");
      const readings = data.sensors || [];
      if (!readings.length) { output.textContent = "No sensor history is stored for this machine yet. Add readings or start the demo simulation first."; return; }
      const temps = readings.map(r => Number(r.temperature)).filter(Number.isFinite);
      const vibes = readings.map(r => Number(r.vibration)).filter(Number.isFinite);
      const avg = arr => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0;
      const latest = readings[readings.length-1];
      const flags = [];
      if (Number(latest.temperature) >= 85) flags.push("Latest temperature is at or above the 85°C demonstration threshold.");
      if (Number(latest.vibration) >= 7) flags.push("Latest vibration is at or above the 7 demonstration threshold.");
      if (!flags.length) flags.push("No latest reading crossed the configured demonstration thresholds.");
      output.textContent = `${data.selected_machine?.name || "Selected machine"} · ${readings.length} stored readings\nAverage temperature: ${avg(temps).toFixed(1)}°C\nAverage vibration: ${avg(vibes).toFixed(2)}\nLatest: ${latest.temperature}°C / vibration ${latest.vibration}\n\nFindings:\n• ${flags.join("\n• ")}\n\nThis is transparent threshold screening, not a trained anomaly-detection model.`;
    } catch (error) { output.textContent = error.message; }
  });

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceStatus = $("voiceSupport");
  if (!SpeechRecognition) {
    if (voiceStatus) voiceStatus.textContent = "Speech recognition is not supported in this browser. Try a supported Chromium browser.";
    $("startVoiceRecognition")?.setAttribute("disabled", "disabled");
  } else if (voiceStatus) voiceStatus.textContent = "Speech recognition ready. Microphone permission may be requested.";
  $("startVoiceRecognition")?.addEventListener("click", () => {
    if (!SpeechRecognition) return;
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN"; recognition.interimResults = false; recognition.maxAlternatives = 1;
    $("voiceTranscript").textContent = "Listening…";
    recognition.onresult = event => {
      recognizedText = event.results[0][0].transcript;
      $("voiceTranscript").textContent = recognizedText;
      $("sendVoiceQuestion").disabled = !recognizedText;
    };
    recognition.onerror = event => { $("voiceTranscript").textContent = `Speech recognition error: ${event.error}`; };
    recognition.onend = () => { if (!recognizedText) $("voiceTranscript").textContent += " Try speaking again if no words were recognized."; };
    recognition.start();
  });
  function sendToCopilot(question) {
    const input = $("copilotInput");
    const form = $("copilotForm");
    if (input && form) {
      input.value = question;
      form.requestSubmit();
      $("factoryCopilot")?.classList.add("open");
    } else {
      alert("Factory Copilot panel is not available on this page.");
    }
  }
  $("sendVoiceQuestion")?.addEventListener("click", () => { if (recognizedText) sendToCopilot(recognizedText); });
  $("voiceAssistantLaunch")?.addEventListener("click", () => {
    $("factoryCopilot")?.classList.add("open");
    $("startVoiceRecognition")?.click();
    $("ai-lab")?.scrollIntoView({behavior:"smooth", block:"start"});
  });

  $("generateFactoryReport")?.addEventListener("click", async () => {
    const button = $("generateFactoryReport");
    button.disabled = true; button.textContent = "Preparing report…";
    try {
      const [dataResponse, analyticsResponse] = await Promise.all([fetch("/api/data"), fetch("/api/analytics")]);
      const [data, analytics] = await Promise.all([dataResponse.json(), analyticsResponse.json()]);
      if (!dataResponse.ok || !analyticsResponse.ok) throw new Error("Could not retrieve all factory records.");
      const f = data.factory || {};
      const reportMachines = (data.maintenance_report || []).map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.status)}</td><td>${esc(m.efficiency)}%</td><td>${esc(m.risk)} (${esc(m.risk_score)}%)</td><td>${esc(m.reason)}</td></tr>`).join("");
      const now = new Date().toLocaleString();
      const doc = `<!doctype html><html><head><meta charset="utf-8"><title>SmartFactory AI Factory Report</title><style>body{font:14px Arial,sans-serif;color:#182532;margin:36px}h1{color:#123d50}h2{margin-top:28px;color:#1a5660}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{padding:9px;border:1px solid #d7e0e5;text-align:left;font-size:11px}th{background:#eaf2f4}.metrics{display:flex;gap:24px;flex-wrap:wrap}.metric{padding:14px;background:#edf5f6;border-radius:8px}small{color:#526675}.note{margin-top:25px;color:#637582;font-size:11px}@media print{button{display:none}}</style></head><body><h1>SmartFactory AI</h1><h2>Factory Operations Report</h2><p>Generated: ${esc(now)}</p><div class="metrics"><div class="metric"><b>${esc(f.production ?? 0)}</b><br><small>Latest production output</small></div><div class="metric"><b>${esc(f.running ?? 0)} / ${esc(f.machines ?? 0)}</b><br><small>Running machines</small></div><div class="metric"><b>${esc(f.defects ?? 0)}</b><br><small>Latest recorded defects</small></div><div class="metric"><b>${esc(f.energy ?? 0)}</b><br><small>Recorded energy (kWh)</small></div></div><h2>Machine condition overview</h2><table><thead><tr><th>Machine</th><th>Status</th><th>Efficiency</th><th>Rule-based risk</th><th>Contributing indicators</th></tr></thead><tbody>${reportMachines || "<tr><td colspan=5>No machine records available</td></tr>"}</tbody></table><h2>Data coverage</h2><p>Production history records available: ${(analytics.production || []).length}. Energy history records available: ${(analytics.energy || []).length}.</p><p class="note">This report is based on records currently stored in the project database. Risk labels are threshold-based demonstration indicators, not certified safety or failure predictions. Confirm findings with qualified personnel.</p><script>window.onload=()=>window.print();</script></body></html>`;
      const win = window.open("", "_blank");
      if (!win) throw new Error("Pop-up blocked. Allow pop-ups for this site and try again.");
      win.document.open(); win.document.write(doc); win.document.close();
      $("reportResult").textContent = "Report opened in a new tab. In the print dialog, choose Save as PDF.";
    } catch (error) { $("reportResult").textContent = error.message; }
    finally { button.disabled = false; button.textContent = "Generate factory report ↗"; }
  });

  document.addEventListener("DOMContentLoaded", loadTwin);
  if (document.readyState !== "loading") loadTwin();
})();
