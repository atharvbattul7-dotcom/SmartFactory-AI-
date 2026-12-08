# SmartFactory AI

Flask + SQLite factory monitoring and predictive-maintenance demo.

## Features

- Factory dashboard with database-backed production, energy and machine KPIs
- Automatic dashboard refresh every 5 seconds
- Production and energy charts populated from stored factory records
- Per-machine temperature and vibration history chart
- Optional simulated sensor mode (writes synthetic readings to SQLite)
- Rule-based explainable predictive-maintenance scores and refreshed alerts
- Machine create, edit and delete
- Manual sensor readings and per-machine reading history
- CSV import for machine, sensor, optional production and energy records
- SQLite persistence across Flask restarts

## Setup

Python 3.9+ is recommended.

```bash
python -m venv venv
# Windows:
venv\\Scripts\\activate
# macOS/Linux:
source venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000 in your browser. The database file `smartfactory.db` is created beside `database.py` on first run. Keep this file to retain your data between restarts. The project ZIP intentionally omits a database snapshot so your local database is not accidentally overwritten when updating source files.

## Phase 3 APIs

- `GET /api/analytics` — recent production, energy and sensor history for charts
- `GET /api/analytics?machine_id=1` — sensor history for a selected machine
- `POST /api/production` — save `{ "units_produced": 500, "target": 600, "defects": 4 }`
- `POST /api/energy` — save `{ "energy_kwh": 125.5, "machine_id": 1 }`
- `GET /api/data` — latest factory KPIs, machines and predictive-maintenance report

The browser refreshes database-backed data every five seconds. Use **Start Demo Simulation** to generate synthetic sensor readings for all registered machines every five seconds. Stop it when finished; simulation is not a connection to physical IoT hardware.

## CSV format

Use the downloadable `static/factory_import_template.csv` as a starting point. Required columns:

- `machine_name`, `status`, `efficiency`
- `temperature`, `vibration`, `operating_hours`, `last_service_days`

Optional columns: `units_produced`, `target`, `defects`, `energy_kwh`. If the same machine name is imported again, its machine information is updated and the new sensor reading is appended to its history. Production and energy values are inserted as new records when supplied.

## Notes and limitations

- Existing seed production and energy data contains only a small number of records. Charts become more informative as production and energy records are imported or posted to the APIs.
- The sensor simulator creates synthetic demonstration readings; it is not connected to physical IoT hardware.
- Predictive-maintenance scores use explainable threshold/rule logic and are not a certified industrial safety assessment.
- Back up `smartfactory.db` before replacing project files or making schema changes.


## Judge demo experience (Phase 3 update)

On first visit, the dashboard shows a role gateway. Choose **Operator / User** or **Administrator**. This is a credential-free demo selector: it does not ask for a username or password.

- **Operator / User:** AI Factory Copilot, add/delete machines, view machine details, and import CSV.
- **Administrator:** all dashboard controls, including edit, manual sensor readings, history and demo simulation.

The selected role is stored in the browser session and can be changed with the button in the top bar. This is a presentation/demo access mode, not production authentication or server-side authorization. Do not expose a public deployment with sensitive data until proper authentication and server-side role checks are implemented.

### Factory Copilot
Use the floating **Ask Factory AI** control. The `/api/assistant` endpoint summarizes current SQLite machine, sensor, production and energy records. Its maintenance assessment uses the existing explainable threshold rules. It is not a trained machine-learning model or a certified safety system.


## Factory Intelligence Hub (additional project update)

The dashboard now includes a Factory Intelligence Hub with modules for quality review, bottleneck indicators, production what-if calculations, demand baselines, inventory/workforce/security readiness, root-cause clues, maintenance cost inputs, spare-parts readiness, energy/sustainability reporting, emergency alert summaries, shift handover snapshots and a factory health summary.

- Open **Factory Intelligence Hub** from the left navigation and select **Run analysis** on a module.
- Each module calls `/api/intelligence/<module>` and reads the existing SQLite records.
- Calculations are transparent demonstration rules. They are not trained ML models, certified safety assessments, computer-vision inspection or a connected OT cybersecurity product.
- Inventory, workforce, security, maintenance-cost and spare-parts modules explicitly report missing source data instead of fabricating results.
- Demand forecasting is a baseline illustration only because the current project does not store customer orders or a sufficiently long demand time series.
- The sustainability module reports recorded kWh; it does not calculate CO₂e until an appropriate emissions factor is configured.


## Premium Frontend & AI Activity Lab update

This update adds:
- A premium SmartFactory hero section and an interactive stylized factory scene. Machine nodes load from `/api/data`; selecting a node shows its latest saved sensor values and existing rule-based maintenance assessment.
- AI Visual Defect & Equipment Inspector at `/api/vision-inspect`. It accepts JPG, PNG and WEBP images up to 8 MB, processes them in memory and does not save uploaded images. To enable real vision analysis, configure an OpenAI API key on the server:
  - Windows PowerShell: `$env:OPENAI_API_KEY="your-api-key"`
  - Optional model override: `$env:OPENAI_VISION_MODEL="gpt-4o-mini"`
  - Then restart Flask. Without the key, the interface explains that vision analysis is not configured.
- Voice-Controlled Factory Copilot using the browser Web Speech API. Browser support and microphone permission are required; recognized speech is sent to the existing `/api/assistant` endpoint.
- Sensor Anomaly Detection Lab. It reviews saved readings and flags configurable threshold crossings (85°C and vibration 7) as demonstration screening, not a trained anomaly model.
- One-Click Factory Report. It gathers current project data and opens a print-ready report; choose **Save as PDF** in the browser print dialog.
- Responsive styling for the new experience sections.

The 3D-like factory visualization is a stylized interactive frontend model, not a measured 3D scan or live physical twin. Visual inspection is not a certified quality or safety inspection. The vision feature requires a separately configured API key and external service access.
