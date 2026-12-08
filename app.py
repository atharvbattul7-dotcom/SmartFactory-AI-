"""SmartFactory AI Flask application with persistent machine and sensor APIs."""
from __future__ import annotations

import csv
import io
import random
import sqlite3
import os
import base64
import json
import urllib.request
import urllib.error
from flask import Flask, render_template, jsonify, request

from database import init_db, get_db_connection

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB upload limit
init_db()

VALID_STATUSES = {"Running", "Stopped", "Maintenance"}


def error(message, status=400):
    return jsonify({"success": False, "error": message}), status


def json_payload():
    return request.get_json(silent=True) or {}


def validate_machine(payload, partial=False):
    fields = {}
    if not partial or "name" in payload:
        name = str(payload.get("name", "")).strip()
        if not name:
            raise ValueError("Machine name is required.")
        fields["name"] = name
    if not partial or "status" in payload:
        status = str(payload.get("status", "Running")).strip().title()
        if status not in VALID_STATUSES:
            raise ValueError("Status must be Running, Stopped, or Maintenance.")
        fields["status"] = status
    if not partial or "efficiency" in payload:
        try:
            efficiency = float(payload.get("efficiency", 100))
        except (TypeError, ValueError):
            raise ValueError("Efficiency must be a number.")
        if not 0 <= efficiency <= 100:
            raise ValueError("Efficiency must be between 0 and 100.")
        fields["efficiency"] = efficiency
    return fields


def validate_reading(payload):
    values = {}
    for key, minimum, maximum in [
        ("temperature", -50, 500), ("vibration", 0, 100),
        ("operating_hours", 0, 1_000_000), ("last_service_days", 0, 100_000)
    ]:
        try:
            value = float(payload[key])
        except (KeyError, TypeError, ValueError):
            raise ValueError(f"{key.replace('_', ' ').title()} must be a number.")
        if not minimum <= value <= maximum:
            raise ValueError(f"{key.replace('_', ' ').title()} is outside the accepted range.")
        values[key] = int(value) if key == "last_service_days" else value
    return values


def get_machines_from_db():
    connection = get_db_connection()
    try:
        rows = connection.execute("""
            SELECT m.id, m.name, m.status, m.efficiency,
                   s.temperature, s.vibration, s.operating_hours,
                   s.last_service_days, s.recorded_at
            FROM machines m
            LEFT JOIN sensor_readings s ON s.id = (
                SELECT MAX(id) FROM sensor_readings WHERE machine_id = m.id
            )
            ORDER BY m.id
        """).fetchall()
        return [{
            "id": r["id"], "name": r["name"], "status": r["status"],
            "efficiency": r["efficiency"], "temperature": r["temperature"] or 0,
            "vibration": r["vibration"] or 0, "operating_hours": r["operating_hours"] or 0,
            "last_service_days": r["last_service_days"] or 0,
            "recorded_at": r["recorded_at"]
        } for r in rows]
    finally:
        connection.close()


def analyze_machine(machine):
    temperature = machine.get("temperature", 0)
    vibration = machine.get("vibration", 0)
    efficiency = machine.get("efficiency", 100)
    operating_hours = machine.get("operating_hours", 0)
    last_service_days = machine.get("last_service_days", 0)
    status = machine.get("status", "Unknown")
    score, reasons, risk_factors = 0, [], []

    def add_factor(name, value, points, explanation):
        nonlocal score
        score += points
        risk_factors.append({"parameter": name, "value": value,
                             "points": points, "explanation": explanation})
        if points:
            reasons.append(explanation)

    add_factor("Temperature", temperature, 3 if temperature >= 85 else 2 if temperature >= 75 else 0,
               "Very high operating temperature" if temperature >= 85 else "Elevated operating temperature" if temperature >= 75 else "Temperature within demonstration threshold")
    add_factor("Vibration", vibration, 3 if vibration >= 7 else 2 if vibration >= 5 else 0,
               "High machine vibration" if vibration >= 7 else "Elevated machine vibration" if vibration >= 5 else "Vibration within demonstration threshold")
    add_factor("Efficiency", efficiency, 3 if efficiency < 60 else 2 if efficiency < 80 else 0,
               "Very low machine efficiency" if efficiency < 60 else "Below normal machine efficiency" if efficiency < 80 else "Efficiency within demonstration threshold")
    add_factor("Operating Hours", operating_hours, 2 if operating_hours >= 3500 else 1 if operating_hours >= 2500 else 0,
               "High accumulated operating hours" if operating_hours >= 3500 else "Considerable operating hours" if operating_hours >= 2500 else "Operating hours within demonstration threshold")
    add_factor("Last Service", last_service_days, 2 if last_service_days >= 150 else 1 if last_service_days >= 90 else 0,
               "Service overdue" if last_service_days >= 150 else "Service interval approaching" if last_service_days >= 90 else "Service interval within demonstration threshold")
    add_factor("Machine Status", status, 3 if status == "Stopped" else 2 if status == "Maintenance" else 0,
               "Machine is stopped" if status == "Stopped" else "Machine is under maintenance" if status == "Maintenance" else "Machine is running")
    risk_score = round((score / 16) * 100)
    if risk_score >= 60:
        risk, recommendation = "High", "Arrange maintenance inspection soon."
    elif risk_score >= 35:
        risk, recommendation = "Medium", "Schedule preventive maintenance."
    else:
        risk = "Low"
        recommendation = "Monitor the flagged parameters and continue routine maintenance." if reasons else "Continue routine monitoring."
    return {"id": machine.get("id"), "name": machine["name"], "status": status,
            "efficiency": efficiency, "temperature": temperature, "vibration": vibration,
            "operating_hours": operating_hours, "last_service_days": last_service_days,
            "risk_score": risk_score, "risk": risk,
            "reason": ", ".join(reasons) if reasons else "All monitored parameters are within demonstration thresholds.",
            "recommendation": recommendation, "risk_factors": risk_factors}


def factory_summary():
    con = get_db_connection()
    try:
        production = con.execute("SELECT units_produced, target, defects FROM production_records ORDER BY id DESC LIMIT 1").fetchone()
        energy = con.execute("SELECT COALESCE(SUM(energy_kwh),0) FROM energy_records").fetchone()[0]
        machines = con.execute("SELECT COUNT(*) total, SUM(CASE WHEN status='Running' THEN 1 ELSE 0 END) running, AVG(efficiency) efficiency FROM machines").fetchone()
        return {"production": production["units_produced"] if production else 0,
                "target": production["target"] if production else 0,
                "defects": production["defects"] if production else 0,
                "energy": round(energy, 2), "machines": machines["total"] or 0,
                "running": machines["running"] or 0,
                "efficiency": round(machines["efficiency"] or 0, 1)}
    finally:
        con.close()


@app.route("/")
def dashboard():
    machines = get_machines_from_db()
    return render_template("index.html", data=factory_summary(), machines=machines,
                           maintenance_report=[analyze_machine(m) for m in machines])


@app.route("/api/data")
def api_data():
    machines = get_machines_from_db()
    return jsonify({"factory": factory_summary(), "machines": machines,
                    "maintenance_report": [analyze_machine(m) for m in machines]})


@app.route("/api/analytics")
def api_analytics():
    """Return recent persisted production, energy and sensor history for charts."""
    machine_id = request.args.get("machine_id", type=int)
    con = get_db_connection()
    try:
        production_rows = con.execute(
            "SELECT units_produced, target, defects, recorded_at FROM production_records ORDER BY id DESC LIMIT 14"
        ).fetchall()
        energy_rows = con.execute(
            "SELECT energy_kwh, recorded_at FROM energy_records ORDER BY id DESC LIMIT 14"
        ).fetchall()
        if machine_id is None:
            latest = con.execute("SELECT id FROM machines ORDER BY id LIMIT 1").fetchone()
            machine_id = latest["id"] if latest else None
        sensor_rows = []
        selected_machine = None
        if machine_id is not None:
            selected_machine = con.execute("SELECT id, name FROM machines WHERE id=?", (machine_id,)).fetchone()
            if selected_machine:
                sensor_rows = con.execute(
                    "SELECT temperature, vibration, recorded_at FROM sensor_readings WHERE machine_id=? ORDER BY id DESC LIMIT 30",
                    (machine_id,)
                ).fetchall()
        return jsonify({
            "production": [dict(row) for row in reversed(production_rows)],
            "energy": [dict(row) for row in reversed(energy_rows)],
            "sensors": [dict(row) for row in reversed(sensor_rows)],
            "selected_machine": dict(selected_machine) if selected_machine else None,
            "available_machines": [{"id": m["id"], "name": m["name"]} for m in con.execute("SELECT id,name FROM machines ORDER BY name").fetchall()]
        })
    finally:
        con.close()


@app.route("/api/production", methods=["POST"])
def add_production_record():
    payload = json_payload()
    try:
        units = int(payload.get("units_produced"))
        target = int(payload.get("target"))
        defects = int(payload.get("defects", 0))
        if min(units, target, defects) < 0 or target == 0:
            raise ValueError
    except (TypeError, ValueError):
        return error("Production values must be non-negative whole numbers and target must be greater than zero.")
    con = get_db_connection()
    try:
        con.execute("INSERT INTO production_records(units_produced,target,defects) VALUES(?,?,?)", (units, target, defects))
        con.commit()
        return jsonify({"success": True, "message": "Production record saved."}), 201
    finally:
        con.close()


@app.route("/api/energy", methods=["POST"])
def add_energy_record():
    payload = json_payload()
    try:
        energy = float(payload.get("energy_kwh"))
        machine_id = payload.get("machine_id")
        if energy < 0:
            raise ValueError
        if machine_id not in (None, ""):
            machine_id = int(machine_id)
    except (TypeError, ValueError):
        return error("Energy must be a non-negative number and machine_id must be a valid ID.")
    con = get_db_connection()
    try:
        if machine_id is not None and not con.execute("SELECT id FROM machines WHERE id=?", (machine_id,)).fetchone():
            return error("Machine not found.", 404)
        con.execute("INSERT INTO energy_records(machine_id,energy_kwh) VALUES(?,?)", (machine_id, energy))
        con.commit()
        return jsonify({"success": True, "message": "Energy record saved."}), 201
    finally:
        con.close()


@app.route("/api/machine/<int:machine_id>")
def machine_details(machine_id):
    machine = next((m for m in get_machines_from_db() if m["id"] == machine_id), None)
    if not machine:
        return error("Machine not found.", 404)
    return jsonify({"machine_details": analyze_machine(machine)})


@app.route("/api/machines", methods=["POST"])
def add_machine():
    try:
        fields = validate_machine(json_payload())
        con = get_db_connection()
        try:
            cur = con.execute("INSERT INTO machines(name,status,efficiency) VALUES(?,?,?)",
                              (fields["name"], fields["status"], fields["efficiency"]))
            machine_id = cur.lastrowid
            con.commit()
        finally:
            con.close()
        return jsonify({"success": True, "id": machine_id, "message": "Machine added."}), 201
    except ValueError as exc:
        return error(str(exc))
    except sqlite3.IntegrityError:
        return error("A machine with this name already exists.", 409)


@app.route("/api/machines/<int:machine_id>", methods=["PUT"])
def update_machine(machine_id):
    try:
        fields = validate_machine(json_payload(), partial=True)
        if not fields:
            return error("No machine fields were supplied.")
        con = get_db_connection()
        try:
            exists = con.execute("SELECT id FROM machines WHERE id=?", (machine_id,)).fetchone()
            if not exists:
                return error("Machine not found.", 404)
            assignments = ", ".join(f"{key}=?" for key in fields)
            con.execute(f"UPDATE machines SET {assignments} WHERE id=?", (*fields.values(), machine_id))
            con.commit()
        finally:
            con.close()
        return jsonify({"success": True, "message": "Machine updated."})
    except ValueError as exc:
        return error(str(exc))
    except sqlite3.IntegrityError:
        return error("A machine with this name already exists.", 409)


@app.route("/api/machines/<int:machine_id>", methods=["DELETE"])
def delete_machine(machine_id):
    con = get_db_connection()
    try:
        if not con.execute("SELECT id FROM machines WHERE id=?", (machine_id,)).fetchone():
            return error("Machine not found.", 404)
        # Explicitly remove dependent rows for compatibility with existing DBs.
        for table in ("sensor_readings", "energy_records", "maintenance_logs"):
            con.execute(f"DELETE FROM {table} WHERE machine_id=?", (machine_id,))
        con.execute("DELETE FROM machines WHERE id=?", (machine_id,))
        con.commit()
        return jsonify({"success": True, "message": "Machine and its related records deleted."})
    finally:
        con.close()


@app.route("/api/machine/<int:machine_id>/readings", methods=["GET", "POST"])
def machine_readings(machine_id):
    con = get_db_connection()
    try:
        if not con.execute("SELECT id FROM machines WHERE id=?", (machine_id,)).fetchone():
            return error("Machine not found.", 404)
        if request.method == "POST":
            try:
                values = validate_reading(json_payload())
            except ValueError as exc:
                return error(str(exc))
            con.execute("INSERT INTO sensor_readings(machine_id,temperature,vibration,operating_hours,last_service_days) VALUES(?,?,?,?,?)",
                        (machine_id, values["temperature"], values["vibration"], values["operating_hours"], values["last_service_days"]))
            con.commit()
            return jsonify({"success": True, "message": "Sensor reading saved."}), 201
        limit = min(max(request.args.get("limit", 100, type=int), 1), 500)
        rows = con.execute("SELECT id,machine_id,temperature,vibration,operating_hours,last_service_days,recorded_at FROM sensor_readings WHERE machine_id=? ORDER BY id DESC LIMIT ?", (machine_id, limit)).fetchall()
        return jsonify({"readings": [dict(r) for r in rows]})
    finally:
        con.close()


@app.route("/api/simulate/<int:machine_id>", methods=["POST"])
def simulate_sensor(machine_id):
    con = get_db_connection()
    try:
        machine = con.execute("SELECT * FROM machines WHERE id=?", (machine_id,)).fetchone()
        if not machine:
            return error("Machine not found.", 404)
        previous = con.execute("SELECT * FROM sensor_readings WHERE machine_id=? ORDER BY id DESC LIMIT 1", (machine_id,)).fetchone()
        values = {"temperature": round(max(20, min(110, (previous["temperature"] if previous else 65) + random.uniform(-3, 3))), 1),
                  "vibration": round(max(0, min(12, (previous["vibration"] if previous else 2) + random.uniform(-0.5, 0.5))), 2),
                  "operating_hours": round((previous["operating_hours"] if previous else 0) + random.uniform(0.1, 1), 1),
                  "last_service_days": previous["last_service_days"] if previous else 0}
        con.execute("INSERT INTO sensor_readings(machine_id,temperature,vibration,operating_hours,last_service_days) VALUES(?,?,?,?,?)", (machine_id, *values.values()))
        con.commit()
        return jsonify({"success": True, "reading": values, "message": "Simulated sensor reading saved."}), 201
    finally:
        con.close()


@app.route("/api/import-csv", methods=["POST"])
def import_csv():
    uploaded = request.files.get("file")
    if not uploaded or not uploaded.filename.lower().endswith(".csv"):
        return error("Please select a .csv file.")
    try:
        stream = io.StringIO(uploaded.stream.read().decode("utf-8-sig"))
        reader = csv.DictReader(stream)
        required = {"machine_name", "status", "efficiency", "temperature", "vibration", "operating_hours", "last_service_days"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            return error("CSV must include: " + ", ".join(sorted(required)))
        rows = list(reader)
        if not rows:
            return error("CSV contains no data rows.")
        con = get_db_connection()
        imported = 0
        try:
            for line_number, row in enumerate(rows, start=2):
                machine_fields = validate_machine({"name": row.get("machine_name"), "status": row.get("status"), "efficiency": row.get("efficiency")})
                reading = validate_reading({k: row.get(k) for k in ("temperature", "vibration", "operating_hours", "last_service_days")})
                con.execute("INSERT INTO machines(name,status,efficiency) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET status=excluded.status, efficiency=excluded.efficiency",
                            (machine_fields["name"], machine_fields["status"], machine_fields["efficiency"]))
                mid = con.execute("SELECT id FROM machines WHERE name=?", (machine_fields["name"],)).fetchone()["id"]
                con.execute("INSERT INTO sensor_readings(machine_id,temperature,vibration,operating_hours,last_service_days) VALUES(?,?,?,?,?)", (mid, *reading.values()))
                if row.get("units_produced") and row.get("target"):
                    units, target, defects = int(row["units_produced"]), int(row["target"]), int(row.get("defects") or 0)
                    if min(units, target, defects) < 0:
                        raise ValueError(f"Row {line_number}: production values cannot be negative.")
                    con.execute("INSERT INTO production_records(units_produced,target,defects) VALUES(?,?,?)", (units, target, defects))
                if row.get("energy_kwh"):
                    energy = float(row["energy_kwh"])
                    if energy < 0: raise ValueError(f"Row {line_number}: energy_kwh cannot be negative.")
                    con.execute("INSERT INTO energy_records(machine_id,energy_kwh) VALUES(?,?)", (mid, energy))
                imported += 1
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()
        return jsonify({"success": True, "imported": imported, "message": f"Imported {imported} CSV row(s)."})
    except (UnicodeDecodeError, csv.Error, ValueError, sqlite3.Error) as exc:
        return error(f"CSV import failed: {exc}")




# ===== Factory Intelligence Hub: explainable insights from existing records =====
@app.route("/api/intelligence/<module>", methods=["GET"])
def factory_intelligence(module):
    """Return transparent, database-grounded insights for the Intelligence Hub.

    These are deterministic demonstration calculations, not trained ML predictions.
    """
    allowed = {
        "quality-inspector", "bottleneck-detector", "production-simulator",
        "demand-forecaster", "inventory-intelligence", "workforce-optimizer",
        "cybersecurity-watch", "root-cause-detective", "maintenance-cost-optimizer",
        "spare-parts-predictor", "green-factory-monitor", "emergency-center",
        "shift-handover", "factory-health"
    }
    if module not in allowed:
        return error("Unknown intelligence module.", 404)

    con = get_db_connection()
    try:
        machines = [dict(r) for r in con.execute("""
            SELECT m.id,m.name,m.status,m.efficiency,
                   s.temperature,s.vibration,s.operating_hours,s.last_service_days,s.recorded_at
            FROM machines m LEFT JOIN sensor_readings s
              ON s.id=(SELECT MAX(id) FROM sensor_readings WHERE machine_id=m.id)
            ORDER BY m.name
        """).fetchall()]
        latest_prod = con.execute(
            "SELECT units_produced,target,defects,recorded_at FROM production_records ORDER BY id DESC LIMIT 1"
        ).fetchone()
        prod_totals = con.execute("""
            SELECT COALESCE(SUM(units_produced),0) units,
                   COALESCE(SUM(target),0) target,
                   COALESCE(SUM(defects),0) defects,
                   COUNT(*) records
            FROM production_records
        """).fetchone()
        energy = con.execute("""
            SELECT COALESCE(SUM(energy_kwh),0) total, COUNT(*) records
            FROM energy_records
        """).fetchone()
        maintenance_count = con.execute("SELECT COUNT(*) FROM maintenance_logs").fetchone()[0]
    finally:
        con.close()

    reports = [analyze_machine(m) for m in machines]
    high = [m for m in reports if m["risk"] == "High"]
    medium = [m for m in reports if m["risk"] == "Medium"]
    low_eff = sorted(machines, key=lambda m: (m["efficiency"], m["name"]))
    units = int(prod_totals["units"] or 0)
    target = int(prod_totals["target"] or 0)
    defects = int(prod_totals["defects"] or 0)
    defect_rate = (defects / units * 100) if units else 0
    achievement = (units / target * 100) if target else 0
    current_units = int(latest_prod["units_produced"]) if latest_prod else 0
    current_target = int(latest_prod["target"]) if latest_prod else 0
    current_defects = int(latest_prod["defects"]) if latest_prod else 0
    avg_eff = (sum(m["efficiency"] for m in machines) / len(machines)) if machines else 0

    results = {
        "quality-inspector": {
            "title": "AI Quality Inspector", "status": "Estimated from production records",
            "summary": f"{defects:,} recorded defective units across {units:,} produced units ({defect_rate:.2f}% recorded defect rate).",
            "metrics": [{"label":"Total units","value":f"{units:,}"},{"label":"Defects","value":f"{defects:,}"},{"label":"Defect rate","value":f"{defect_rate:.2f}%"}],
            "findings": ["Review the most recent production batch and compare defect counts by shift or product." if defects else "No defects are recorded in the available production data.", "Image-based defect detection requires a connected camera and labeled inspection images."],
            "data_note": "This module summarizes entered defect counts; computer-vision inspection is not connected."
        },
        "bottleneck-detector": {
            "title": "Production Bottleneck Detector", "status": "Rule-based estimate",
            "summary": ("Potential constraints: " + ", ".join(m["name"] for m in low_eff[:3] if m["status"] != "Running" or m["efficiency"] < 80)) if machines and any(m["status"] != "Running" or m["efficiency"] < 80 for m in machines) else "No obvious machine bottleneck is indicated by current status and efficiency values.",
            "metrics": [{"label":"Machines reviewed","value":str(len(machines))},{"label":"Average efficiency","value":f"{avg_eff:.1f}%"},{"label":"Not running","value":str(sum(m["status"] != "Running" for m in machines))}],
            "findings": [f'{m["name"]}: {m["status"]}, {m["efficiency"]:.1f}% efficiency' for m in low_eff[:5]],
            "data_note": "Uses machine status and efficiency as bottleneck indicators. Cycle-time and line-routing data would improve accuracy."
        },
        "production-simulator": {
            "title": "Production What-If Simulator", "status": "Calculated scenario",
            "summary": f"If the latest recorded output ({current_units:,}) increased by 20%, estimated output would be {round(current_units*1.2):,} units.",
            "metrics": [{"label":"Latest output","value":f"{current_units:,}"},{"label":"At +10%","value":f"{round(current_units*1.1):,}"},{"label":"At +20%","value":f"{round(current_units*1.2):,}"}],
            "findings": [f"Latest target achievement: {(current_units/current_target*100):.1f}%." if current_target else "No production target has been recorded.", "Scenario assumes the same operating conditions and does not model machine capacity or material constraints."],
            "data_note": "A simple arithmetic scenario based on the latest production record, not a physical digital-twin simulation."
        },
        "demand-forecaster": {
            "title": "AI Production Demand Forecaster", "status": "Baseline estimate only",
            "summary": f"The latest production record is {current_units:,} units. A 3-period planning baseline at this same level is {current_units*3:,} units.",
            "metrics": [{"label":"Latest output","value":f"{current_units:,}"},{"label":"+10% planning case","value":f"{round(current_units*1.1):,}"},{"label":"Records available","value":str(prod_totals["records"])}],
            "findings": ["A reliable demand forecast needs dated customer orders or a longer time series.", "Use this output as a planning illustration, not a demand prediction."],
            "data_note": "The current database stores production records but no customer-demand or order history."
        },
        "inventory-intelligence": {
            "title": "AI Inventory Intelligence", "status": "Input data required",
            "summary": "Inventory quantities, supplier lead times and material consumption are not currently stored in this project.",
            "metrics": [{"label":"Inventory items","value":"Not tracked"},{"label":"Supplier lead times","value":"Not tracked"},{"label":"Reorder forecast","value":"Unavailable"}],
            "findings": ["Add an inventory table with SKU, on-hand quantity, reorder point and supplier lead time.", "Connect material-usage records to production batches before enabling shortage predictions."],
            "data_note": "No inventory shortage is asserted because inventory data is not available."
        },
        "workforce-optimizer": {
            "title": "AI Workforce Optimizer", "status": "Input data required",
            "summary": "The project does not currently contain operator rosters, skills, availability or shift assignments.",
            "metrics": [{"label":"Operators","value":"Not tracked"},{"label":"Skills matrix","value":"Not tracked"},{"label":"Shift plan","value":"Unavailable"}],
            "findings": ["Add operator profiles, skill certifications, shift availability and station requirements.", "Use manager-approved recommendations; do not automatically assign staff based on incomplete data."],
            "data_note": "No employee or staffing information is inferred."
        },
        "cybersecurity-watch": {
            "title": "Industrial Cybersecurity Watchdog", "status": "Network telemetry not connected",
            "summary": "No OT network, login or security-event logs are connected to the application.",
            "metrics": [{"label":"Security events","value":"Unavailable"},{"label":"Network devices","value":"Not connected"},{"label":"Threat status","value":"Not assessed"}],
            "findings": ["Connect approved firewall, identity and OT network logs to assess unusual access.", "This dashboard cannot currently detect cyberattacks or certify network security."],
            "data_note": "Security status is not assessed; absence of event data does not mean the network is safe."
        },
        "root-cause-detective": {
            "title": "AI Root Cause Detective", "status": "Explainable rule-based clues",
            "summary": f"{len(high)} high-risk and {len(medium)} medium-risk machine(s) have threshold indicators worth investigating.",
            "metrics": [{"label":"High risk","value":str(len(high))},{"label":"Medium risk","value":str(len(medium))},{"label":"Maintenance logs","value":str(maintenance_count)}],
            "findings": [f'{m["name"]}: {m["reason"]}' for m in (high + medium)[:5]] or ["No elevated threshold indicators in the current readings."],
            "data_note": "These are contributing indicators, not proven root causes. Maintenance work-order narratives and fault codes are needed for causal analysis."
        },
        "maintenance-cost-optimizer": {
            "title": "Maintenance Cost Optimizer", "status": "Cost inputs required",
            "summary": "Maintenance costs and downtime rates are not recorded, so a monetary comparison cannot yet be calculated.",
            "metrics": [{"label":"Maintenance logs","value":str(maintenance_count)},{"label":"Repair cost","value":"Not tracked"},{"label":"Downtime cost","value":"Not tracked"}],
            "findings": ["Capture labor hours, parts cost, downtime duration and production loss for each work order.", "Then compare preventive-maintenance cost with observed corrective-repair cost."],
            "data_note": "No currency amounts or savings are fabricated."
        },
        "spare-parts-predictor": {
            "title": "Smart Spare Parts Predictor", "status": "Parts history required",
            "summary": "The database has machine readings but no bill of materials, spare-parts stock or parts-usage history.",
            "metrics": [{"label":"Parts catalog","value":"Not tracked"},{"label":"Stock levels","value":"Not tracked"},{"label":"Usage history","value":"Unavailable"}],
            "findings": ["Create a machine-to-parts mapping and record each part replacement.", "Combine part usage with maintenance intervals before forecasting replenishment."],
            "data_note": "No specific spare part is predicted without parts data."
        },
        "green-factory-monitor": {
            "title": "Green Factory Monitor", "status": "Energy totals available; emissions factor required",
            "summary": f"{float(energy['total'] or 0):,.2f} kWh recorded in {energy['records']} energy record(s). Carbon emissions are not calculated because no grid emissions factor is configured.",
            "metrics": [{"label":"Recorded energy","value":f'{float(energy["total"] or 0):,.2f} kWh'},{"label":"Energy records","value":str(energy["records"])},{"label":"CO₂ estimate","value":"Needs factor"}],
            "findings": ["Configure a location- and period-appropriate electricity emissions factor to estimate CO₂e.", "Capture energy at machine and production-batch level to identify energy intensity."],
            "data_note": "Energy use is sourced from SQLite. No carbon-emissions figure is invented."
        },
        "emergency-center": {
            "title": "Factory Emergency Command Center", "status": "Rule-based alert overview",
            "summary": f"{len(high)} high-risk and {len(medium)} medium-risk machine alert(s) based on current machine readings.",
            "metrics": [{"label":"High priority","value":str(len(high))},{"label":"Medium priority","value":str(len(medium))},{"label":"Machines reviewed","value":str(len(machines))}],
            "findings": [f'{m["name"]}: {m["recommendation"]}' for m in high + medium] or ["No elevated machine-risk alerts from the current rule set."],
            "data_note": "This is a maintenance alert summary, not an emergency dispatch or life-safety system."
        },
        "shift-handover": {
            "title": "AI Shift Handover Assistant", "status": "Summary from latest stored state",
            "summary": f"Current overview: {len(machines)} machines, {len(high)} high-risk, {len(medium)} medium-risk; latest production record {current_units:,} units.",
            "metrics": [{"label":"Machines","value":str(len(machines))},{"label":"High risk","value":str(len(high))},{"label":"Latest output","value":f"{current_units:,}"}],
            "findings": [f'{m["name"]}: {m["status"]}; {m["recommendation"]}' for m in high + medium] or ["No elevated maintenance items are present in the current snapshot."],
            "data_note": "A true shift handover needs operator notes, completed tasks and pending work entries."
        },
        "factory-health": {
            "title": "Factory Health Index", "status": "Composite demonstration score",
            "summary": f"Average machine efficiency is {avg_eff:.1f}%; {len(high)} high-risk machine(s) currently require attention.",
            "metrics": [{"label":"Average efficiency","value":f"{avg_eff:.1f}%"},{"label":"High risk","value":str(len(high))},{"label":"Running","value":str(sum(m["status"] == "Running" for m in machines))}],
            "findings": ["Index is a simple summary of machine efficiency and rule-based risk, not an industry-standard KPI.", "Review the underlying machine-level metrics before taking operational action."],
            "data_note": "Calculated from current machine records and the existing explainable maintenance rules."
        }
    }
    return jsonify({"success": True, "module": module, "result": results[module],
                    "source": "SQLite factory records and transparent demonstration rules"})




@app.route("/api/vision-inspect", methods=["POST"])
def vision_inspect():
    """Optional vision analysis. Requires OPENAI_API_KEY; uploaded image is not stored."""
    uploaded = request.files.get("image")
    if not uploaded or not uploaded.filename:
        return error("Choose an image before running the inspection.")
    mime = uploaded.mimetype or ""
    if mime not in {"image/jpeg", "image/png", "image/webp"}:
        return error("Use a JPG, PNG or WEBP image.")
    image_bytes = uploaded.read()
    if not image_bytes or len(image_bytes) > 8 * 1024 * 1024:
        return error("Image must be non-empty and no larger than 8 MB.")
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        return error("AI image analysis is not configured. Set OPENAI_API_KEY on the server to enable vision analysis.", 503)
    data_url = "data:" + mime + ";base64," + base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "model": os.environ.get("OPENAI_VISION_MODEL", "gpt-4o-mini"),
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": "Inspect this industrial equipment or manufactured product image. Report only visually observable details. Structure your response with: Visible observations, Possible concerns (clearly label as unconfirmed), What cannot be determined from this image, and Recommended human follow-up. Do not claim to diagnose internal faults or certify safety. If the image is not industrial equipment/product, say so."},
                {"type": "image_url", "image_url": {"url": data_url}}
            ]
        }],
        "max_tokens": 500
    }
    req = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": "Bearer " + api_key, "Content-Type": "application/json"},
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            result = json.loads(response.read().decode("utf-8"))
        answer = result["choices"][0]["message"]["content"]
        return jsonify({"success": True, "analysis": answer, "model": payload["model"],
                        "note": "AI visual observations only; not a certified inspection. Image was processed in memory and not saved by this route."})
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "ignore")[:500]
        return error("Vision service error: " + detail, 502)
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError):
        return error("Could not complete image analysis. Check server connectivity and AI service configuration.", 502)


@app.route("/api/assistant", methods=["POST"])
def assistant_chat():
    """Explain current factory records using transparent, database-grounded rules."""
    payload = json_payload()
    question = str(payload.get("message", "")).strip()
    if not question:
        return error("Please enter a question.")
    q = question.lower()
    con = get_db_connection()
    try:
        machines = [dict(r) for r in con.execute(
            """SELECT m.id,m.name,m.status,m.efficiency,
                      s.temperature,s.vibration,s.operating_hours,s.last_service_days
               FROM machines m LEFT JOIN sensor_readings s
                 ON s.id=(SELECT MAX(id) FROM sensor_readings WHERE machine_id=m.id)
               ORDER BY m.name"""
        ).fetchall()]
        prod = con.execute("SELECT COALESCE(SUM(units_produced),0) units, COALESCE(SUM(target),0) target, COALESCE(SUM(defects),0) defects FROM production_records").fetchone()
        energy = con.execute("SELECT COALESCE(SUM(energy_kwh),0) total FROM energy_records").fetchone()["total"]
    finally:
        con.close()

    if any(k in q for k in ("machine", "status", "running", "stopped", "machine list")):
        if any(k in q for k in ("risk", "maintenance", "health", "problem", "fault")):
            report = [analyze_machine(m) for m in machines]
            high = [m for m in report if m["risk"] == "High"]
            medium = [m for m in report if m["risk"] == "Medium"]
            answer = (f"I reviewed {len(report)} machines: {len(high)} high-risk, {len(medium)} medium-risk. "
                      + ("High-risk machines: " + ", ".join(m["name"] for m in high) + ". " if high else "No high-risk machines in the current rule-based assessment. ")
                      + "These are demonstration threshold-based indicators, not a certified safety assessment.")
        else:
            answer = f"There are {len(machines)} registered machines. " + "; ".join(
                f'{m["name"]}: {m["status"]}, efficiency {m["efficiency"]:.1f}%, temperature {m["temperature"] if m["temperature"] is not None else "N/A"}°C, vibration {m["vibration"] if m["vibration"] is not None else "N/A"}'
                for m in machines
            )
    elif any(k in q for k in ("production", "output", "defect", "target")):
        rate = (prod["units"] / prod["target"] * 100) if prod["target"] else 0
        answer = f"Recorded production totals: {prod['units']} units against a combined target of {prod['target']} ({rate:.1f}% achievement), with {prod['defects']} defects."
    elif any(k in q for k in ("energy", "power", "electric", "kwh")):
        answer = f"Total recorded energy consumption is {energy:.2f} kWh across the stored energy records."
    elif any(k in q for k in ("hello", "hi", "hey")):
        answer = "Hello! I'm Factory Copilot. Ask me about machine status, maintenance risk, production, defects or energy."
    else:
        answer = ("I can summarize current machine status, maintenance risk, production, defects and energy. "
                  "Try: 'Which machines need maintenance?' or 'Show production summary'.")
    return jsonify({"success": True, "answer": answer, "source": "Current SQLite factory records and explainable rules"})


if __name__ == "__main__":
    app.run(debug=True)
