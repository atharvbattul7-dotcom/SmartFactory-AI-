
// ===== Database-backed analytics and live dashboard refresh =====
document.addEventListener("DOMContentLoaded", function () {
    const chartOptions = {
        responsive: true,
        maintainAspectRatio: true,
        animation: { duration: 250 },
        plugins: { legend: { labels: { color: "#cbd5e1" } } },
        scales: {
            x: { ticks: { color: "#91a1b8" }, grid: { color: "rgba(145,161,184,0.08)" } },
            y: { beginAtZero: true, ticks: { color: "#91a1b8" }, grid: { color: "rgba(145,161,184,0.08)" } }
        }
    };
    const productionChart = document.getElementById("productionChart") ? new Chart(document.getElementById("productionChart"), {
        type: "line", data: { labels: [], datasets: [{ label: "Production Units", data: [], borderColor: "#20d6b2", backgroundColor: "rgba(32,214,178,.12)", borderWidth: 3, fill: true, tension: .35 }] }, options: chartOptions
    }) : null;
    const energyChart = document.getElementById("energyChart") ? new Chart(document.getElementById("energyChart"), {
        type: "bar", data: { labels: [], datasets: [{ label: "Energy (kWh)", data: [], backgroundColor: "#20bfa5", borderRadius: 6 }] }, options: chartOptions
    }) : null;
    const sensorChart = document.getElementById("sensorChart") ? new Chart(document.getElementById("sensorChart"), {
        type: "line", data: { labels: [], datasets: [
            { label: "Temperature (°C)", data: [], borderColor: "#f59e0b", tension: .3, yAxisID: "y" },
            { label: "Vibration", data: [], borderColor: "#38bdf8", tension: .3, yAxisID: "y1" }
        ] }, options: { ...chartOptions, scales: { ...chartOptions.scales, y: { ...chartOptions.scales.y, title: { display: true, text: "Temperature (°C)", color: "#f59e0b" } }, y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { color: "#38bdf8" }, title: { display: true, text: "Vibration", color: "#38bdf8" } } } }
    }) : null;

    const machineSelect = document.getElementById("sensorMachineSelect");
    const statusEl = document.getElementById("liveDataStatus");
    const simulationButton = document.getElementById("toggleLiveSimulation");
    let simulationTimer = null;
    let refreshing = false;

    function timeLabel(value) {
        if (!value) return "—";
        const date = new Date(value.replace(" ", "T") + (value.endsWith("Z") ? "" : "Z"));
        return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    function updateChart(chart, rows, field, label) {
        if (!chart) return;
        chart.data.labels = rows.map(row => timeLabel(row.recorded_at));
        chart.data.datasets[0].data = rows.map(row => Number(row[field]) || 0);
        chart.update("none");
    }
    async function refreshDashboard() {
        if (refreshing) return;
        refreshing = true;
        try {
            const [dataResponse, analyticsResponse] = await Promise.all([fetch("/api/data"), fetch(`/api/analytics${machineSelect?.value ? `?machine_id=${machineSelect.value}` : ""}`)]);
            if (!dataResponse.ok || !analyticsResponse.ok) throw new Error("Could not load factory data.");
            const factoryData = await dataResponse.json();
            const analytics = await analyticsResponse.json();
            const factory = factoryData.factory || {};
            const setText = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
            setText("statProduction", factory.production ?? 0);
            setText("statMachines", `${factory.running ?? 0} / ${factory.machines ?? 0}`);
            setText("statDefects", factory.defects ?? 0);
            setText("statEnergy", Number(factory.energy ?? 0).toLocaleString());
            setText("factoryEfficiencyValue", `${factory.efficiency ?? 0}%`);
            const targetPct = factory.target ? (Number(factory.production || 0) / Number(factory.target) * 100).toFixed(1) : "0.0";
            setText("productionTargetText", `${targetPct}% of target`);
            updateChart(productionChart, analytics.production || [], "units_produced");
            updateChart(energyChart, analytics.energy || [], "energy_kwh");
            if (sensorChart) {
                const rows = analytics.sensors || [];
                sensorChart.data.labels = rows.map(row => timeLabel(row.recorded_at));
                sensorChart.data.datasets[0].data = rows.map(row => Number(row.temperature) || 0);
                sensorChart.data.datasets[1].data = rows.map(row => Number(row.vibration) || 0);
                sensorChart.update("none");
            }
            if (machineSelect) {
                const current = machineSelect.value;
                const options = (analytics.available_machines || []).map(m => `<option value="${m.id}">${String(m.name).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}</option>`).join("");
                if (machineSelect.dataset.machineIds !== JSON.stringify(analytics.available_machines || [])) {
                    machineSelect.innerHTML = options;
                    machineSelect.dataset.machineIds = JSON.stringify(analytics.available_machines || []);
                    if ([...machineSelect.options].some(o => o.value === current)) machineSelect.value = current;
                    else if (analytics.selected_machine) machineSelect.value = analytics.selected_machine.id;
                }
            }
            if (statusEl) statusEl.textContent = `Database connected · refreshed ${new Date().toLocaleTimeString()} · ${analytics.sensors?.length || 0} sensor records shown`;
            // Refresh explainable AI risk scores and risk summary from the latest sensor data.
            const reports = factoryData.maintenance_report || [];
            const riskCounts = { High: 0, Medium: 0, Low: 0 };
            reports.forEach(item => {
                riskCounts[item.risk] = (riskCounts[item.risk] || 0) + 1;
                const riskRow = document.querySelector(`#maintenanceTable tr[data-machine-id="${item.id}"]`);
                if (riskRow) {
                    riskRow.dataset.risk = item.risk;
                    riskRow.cells[1].querySelector("strong").textContent = `${item.risk_score}/100`;
                    const bar = riskRow.cells[1].querySelector(".risk-progress div");
                    if (bar) bar.style.width = `${item.risk_score}%`;
                    const badge = riskRow.cells[2].querySelector("span");
                    if (badge) { badge.textContent = item.risk; badge.className = `machine-status ${item.risk === "High" ? "stopped" : item.risk === "Medium" ? "maintenance" : "running"}`; }
                    riskRow.cells[3].textContent = `${item.temperature}°C`;
                    riskRow.cells[4].textContent = item.vibration;
                    riskRow.cells[5].textContent = `${item.efficiency}%`;
                    riskRow.cells[6].textContent = item.reason;
                    riskRow.cells[7].textContent = item.recommendation;
                }
            });
            setText("highRiskCount", riskCounts.High || 0);
            setText("mediumRiskCount", riskCounts.Medium || 0);
            setText("lowRiskCount", riskCounts.Low || 0);
            const alertList = document.getElementById("maintenanceAlertsList");
            if (alertList) {
                const alerts = reports.filter(item => item.risk === "High" || item.risk === "Medium");
                alertList.innerHTML = alerts.length ? alerts.map(item => `<div class="alert-item ${item.risk === "High" ? "high-alert" : "medium-alert"}"><span>${item.risk === "High" ? "🚨" : "⚠️"}</span><div><strong>${String(item.name).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))} - ${item.risk} Risk</strong><p>${String(item.reason).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}</p><small>${String(item.recommendation).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}</small></div></div>`).join("") : '<div class="alert-item"><span>✅</span><div><strong>All Machines Normal</strong><p>No medium or high-risk machines detected.</p></div></div>';
            }
            // Keep machine monitoring values aligned with the latest persisted readings.
            (factoryData.machines || []).forEach(machine => {
                const row = document.querySelector(`#machineManagementTable tr[data-machine-id="${machine.id}"]`);
                if (!row) return;
                row.cells[1].textContent = machine.status;
                row.cells[2].textContent = `${machine.efficiency}%`;
                row.cells[3].textContent = `${machine.temperature}°C`;
                row.cells[4].textContent = machine.vibration;
            });
        } catch (error) {
            if (statusEl) statusEl.textContent = `Live data unavailable: ${error.message}`;
        } finally { refreshing = false; }
    }
    machineSelect?.addEventListener("change", refreshDashboard);
    simulationButton?.addEventListener("click", () => {
        if (simulationTimer) {
            clearInterval(simulationTimer); simulationTimer = null;
            simulationButton.textContent = "Start Demo Simulation";
            if (statusEl) statusEl.textContent = "Demo simulation stopped. Dashboard continues refreshing saved data.";
            return;
        }
        simulationButton.textContent = "Stop Demo Simulation";
        const simulate = async () => {
            try {
                const response = await fetch("/api/data");
                const data = await response.json();
                await Promise.all((data.machines || []).map(machine => fetch(`/api/simulate/${machine.id}`, { method: "POST" })));
                await refreshDashboard();
            } catch (error) { if (statusEl) statusEl.textContent = `Simulation error: ${error.message}`; }
        };
        simulate();
        simulationTimer = setInterval(simulate, 5000);
    });
    refreshDashboard();
    setInterval(refreshDashboard, 5000);
});

// ===== Predictive Maintenance Search and Filters =====

document.addEventListener("DOMContentLoaded", function () {

    const searchInput = document.getElementById("machineSearch");
    const riskFilter = document.getElementById("riskFilter");
    const tableRows = document.querySelectorAll(".maintenance-row");
    const noMessage = document.getElementById("noMachinesMessage");

    if (!searchInput || !riskFilter) return;

    function filterMachines() {

        const searchValue = searchInput.value.toLowerCase().trim();
        const selectedRisk = riskFilter.value;

        let visibleCount = 0;

        tableRows.forEach(function (row) {

            const machineName = row.cells[0].textContent.toLowerCase();
            const machineRisk = row.dataset.risk;

            const matchesSearch = machineName.includes(searchValue);

            const matchesRisk =
                selectedRisk === "all" ||
                machineRisk === selectedRisk;

            if (matchesSearch && matchesRisk) {
                row.style.display = "";
                visibleCount++;
            } else {
                row.style.display = "none";
            }

        });

        if (noMessage) {
            noMessage.style.display =
                visibleCount === 0 ? "block" : "none";
        }
    }

    searchInput.addEventListener("input", filterMachines);
    riskFilter.addEventListener("change", filterMachines);

});
// Set predictive maintenance risk progress bars
document.addEventListener("DOMContentLoaded", function () {

    document.querySelectorAll(".risk-progress div").forEach(function (bar) {

        const width = Number(bar.dataset.width) || 0;

        bar.style.width = Math.min(100, Math.max(0, width)) + "%";

    });

});


// ========================================
// SMARTFACTORY AI - INTERACTIVE MACHINE DETAILS
// ========================================

document.addEventListener("DOMContentLoaded", function () {

    const modal = document.getElementById("machineDetailsModal");
    const modalBody = document.getElementById("machineDetailsBody");
    const machineName = document.getElementById("detailMachineName");
    const closeButton = document.getElementById("closeMachineModal");

    // Check that the HTML elements exist
    if (!modal || !modalBody || !machineName || !closeButton) {
        console.error("Machine details modal elements not found.");
        return;
    }

    // Safely display API text inside HTML
    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, function (char) {
            return {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            }[char];
        });
    }

    // Open machine details
    async function openMachineDetails(machineId) {

        modal.style.display = "flex";
        machineName.textContent = "Loading Machine Details...";
        modalBody.innerHTML = `
            <div class="machine-loading">
                Loading machine health report...
            </div>
        `;

        try {

            const response = await fetch(`/api/machine/${machineId}`);

            if (!response.ok) {
                throw new Error("Unable to load machine details.");
            }

            const result = await response.json();
            const machine = result.machine_details;

            if (!machine) {
                throw new Error("Machine information is missing.");
            }

            machineName.textContent = machine.name;

            const riskColor = {
                High: "#ef4444",
                Medium: "#f59e0b",
                Low: "#22c55e"
            };

            const color = riskColor[machine.risk] || "#64748b";

            const factors = machine.risk_factors || [];

            const factorHTML = factors.map(function (factor) {

                return `
                    <div class="factor-card">
                        <div>
                            <strong>${escapeHTML(factor.parameter)}</strong>
                            <p>${escapeHTML(factor.explanation)}</p>
                        </div>

                        <div class="factor-points">
                            +${escapeHTML(factor.points)} points
                        </div>
                    </div>
                `;

            }).join("");

            modalBody.innerHTML = `

                <div class="detail-risk-card">

                    <div>
                        <span>Machine Risk Score</span>
                        <h1 style="color:${color}">
                            ${escapeHTML(machine.risk_score)}/100
                        </h1>
                    </div>

                    <span class="detail-risk-badge"
                        style="background:${color}">
                        ${escapeHTML(machine.risk)} Risk
                    </span>

                </div>

                <div class="detail-progress">
                    <div style="
                        width:${Math.min(100, Math.max(0, Number(machine.risk_score) || 0))}%;
                        background:${color}">
                    </div>
                </div>

                <h3>Machine Health Parameters</h3>

                <div class="detail-metrics">

                    <div class="detail-metric">
                        <span>🌡 Temperature</span>
                        <strong>${escapeHTML(machine.temperature)}°C</strong>
                    </div>

                    <div class="detail-metric">
                        <span>📳 Vibration</span>
                        <strong>${escapeHTML(machine.vibration)}</strong>
                    </div>

                    <div class="detail-metric">
                        <span>⚙ Efficiency</span>
                        <strong>${escapeHTML(machine.efficiency)}%</strong>
                    </div>

                    <div class="detail-metric">
                        <span>⏱ Operating Hours</span>
                        <strong>${escapeHTML(machine.operating_hours)}</strong>
                    </div>

                    <div class="detail-metric">
                        <span>🛠 Last Service</span>
                        <strong>${escapeHTML(machine.last_service_days)} days ago</strong>
                    </div>

                    <div class="detail-metric">
                        <span>📍 Machine Status</span>
                        <strong>${escapeHTML(machine.status)}</strong>
                    </div>

                </div>

                <h3>Explainable AI Risk Analysis</h3>

                <div class="risk-factor-list">
                    ${factorHTML}
                </div>

                <div class="detail-recommendation">
                    <strong>AI Maintenance Recommendation</strong>
                    <p>${escapeHTML(machine.recommendation)}</p>
                </div>

                <p class="detail-disclaimer">
                    Demonstration analysis using predefined rules and sample data.
                    Not a validated industrial safety assessment.
                </p>

            `;

        } catch (error) {

            machineName.textContent = "Machine Details";

            modalBody.innerHTML = `
                <div class="machine-error">
                    <strong>Unable to load machine report.</strong>
                    <p>${escapeHTML(error.message)}</p>
                    <p>Check that your Flask server is running.</p>
                </div>
            `;

            console.error("Machine details error:", error);
        }
    }

    // Handle View Details buttons
    document.querySelectorAll(".view-machine-btn").forEach(function (button) {

        button.addEventListener("click", function () {

            const machineId = this.dataset.machineId;

            if (machineId !== undefined) {
                openMachineDetails(machineId);
            }

        });

    });

    // Close modal
    function closeModal() {
        modal.style.display = "none";
    }

    closeButton.addEventListener("click", closeModal);

    modal.addEventListener("click", function (event) {
        if (event.target === modal) {
            closeModal();
        }
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && modal.style.display === "flex") {
            closeModal();
        }
    });

});

// ===== Machine CRUD, sensor readings, history and CSV import =====
document.addEventListener("DOMContentLoaded", function () {
    const byId = id => document.getElementById(id);
    const machineModal = byId("machineFormModal");
    const sensorModal = byId("sensorFormModal");
    const historyModal = byId("historyModal");
    const show = el => { if (el) el.style.display = "flex"; };
    const hide = el => { if (el) el.style.display = "none"; };
    const message = (id, text, bad=false) => { const el=byId(id); if(el){el.textContent=text;el.style.color=bad?"#ef4444":"#16a34a";} };
    async function api(url, options={}) {
        const response = await fetch(url, options);
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Request failed.");
        return data;
    }

    function openMachineForm(machine=null) {
        byId("machineFormTitle").textContent = machine ? "Edit Machine" : "Add Machine";
        byId("machineId").value = machine ? machine.id : "";
        byId("machineNameInput").value = machine ? machine.name : "";
        byId("machineStatusInput").value = machine ? machine.status : "Running";
        byId("machineEfficiencyInput").value = machine ? machine.efficiency : 100;
        message("machineFormMessage", ""); show(machineModal);
    }
    byId("showAddMachine")?.addEventListener("click", () => openMachineForm());
    byId("closeMachineForm")?.addEventListener("click", () => hide(machineModal));
    machineModal?.addEventListener("click", e => { if(e.target===machineModal) hide(machineModal); });
    byId("machineForm")?.addEventListener("submit", async e => {
        e.preventDefault();
        const id=byId("machineId").value;
        const payload={name:byId("machineNameInput").value.trim(),status:byId("machineStatusInput").value,efficiency:Number(byId("machineEfficiencyInput").value)};
        try { await api(id?`/api/machines/${id}`:"/api/machines",{method:id?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}); location.reload(); }
        catch(err){message("machineFormMessage",err.message,true);}
    });

    document.querySelectorAll(".edit-machine-btn").forEach(btn=>btn.addEventListener("click",()=>openMachineForm({id:btn.dataset.id,name:btn.dataset.name,status:btn.dataset.status,efficiency:btn.dataset.efficiency})));
    document.querySelectorAll(".delete-machine-btn").forEach(btn=>btn.addEventListener("click",async()=>{
        if(!confirm("Delete this machine and all its sensor/energy/maintenance records? This cannot be undone.")) return;
        try { await api(`/api/machines/${btn.dataset.id}`,{method:"DELETE"}); location.reload(); }
        catch(err){alert(err.message);}
    }));

    document.querySelectorAll(".sensor-machine-btn").forEach(btn=>btn.addEventListener("click",()=>{
        byId("sensorMachineId").value=btn.dataset.id; byId("sensorFormTitle").textContent=`Reading: ${btn.dataset.name}`;
        byId("sensorTemperature").value=65; byId("sensorVibration").value=2; byId("sensorHours").value=100; byId("sensorServiceDays").value=30;
        message("sensorFormMessage",""); show(sensorModal);
    }));
    byId("closeSensorForm")?.addEventListener("click",()=>hide(sensorModal));
    sensorModal?.addEventListener("click",e=>{if(e.target===sensorModal)hide(sensorModal);});
    byId("sensorForm")?.addEventListener("submit",async e=>{
        e.preventDefault(); const id=byId("sensorMachineId").value;
        const payload={temperature:Number(byId("sensorTemperature").value),vibration:Number(byId("sensorVibration").value),operating_hours:Number(byId("sensorHours").value),last_service_days:Number(byId("sensorServiceDays").value)};
        try {await api(`/api/machine/${id}/readings`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});location.reload();}
        catch(err){message("sensorFormMessage",err.message,true);}
    });

    document.querySelectorAll(".simulate-machine-btn").forEach(btn=>btn.addEventListener("click",async()=>{
        try {const result=await api(`/api/simulate/${btn.dataset.id}`,{method:"POST"});alert(result.message);location.reload();}
        catch(err){alert(err.message);}
    }));
    document.querySelectorAll(".history-machine-btn").forEach(btn=>btn.addEventListener("click",async()=>{
        byId("historyTitle").textContent=`Sensor History: ${btn.dataset.name}`; byId("historyContent").textContent="Loading…";show(historyModal);
        try {
            const result=await api(`/api/machine/${btn.dataset.id}/readings?limit=100`);
            if(!result.readings.length){byId("historyContent").textContent="No readings have been recorded yet.";return;}
            const table=document.createElement("table"); table.innerHTML="<thead><tr><th>Recorded At</th><th>Temp °C</th><th>Vibration</th><th>Hours</th><th>Days Since Service</th></tr></thead>";
            const body=document.createElement("tbody");
            result.readings.forEach(r=>{const tr=document.createElement("tr");[r.recorded_at,r.temperature,r.vibration,r.operating_hours,r.last_service_days].forEach(v=>{const td=document.createElement("td");td.textContent=v??"—";tr.appendChild(td);});body.appendChild(tr);});
            table.appendChild(body);byId("historyContent").replaceChildren(table);
        } catch(err){byId("historyContent").textContent=err.message;}
    }));
    byId("closeHistory")?.addEventListener("click",()=>hide(historyModal));
    historyModal?.addEventListener("click",e=>{if(e.target===historyModal)hide(historyModal);});

    byId("csvImportForm")?.addEventListener("submit",async e=>{
        e.preventDefault(); const form=e.currentTarget; const data=new FormData(form);
        try {const result=await api("/api/import-csv",{method:"POST",body:data});message("csvImportMessage",result.message);setTimeout(()=>location.reload(),700);}
        catch(err){message("csvImportMessage",err.message,true);}
    });
});
