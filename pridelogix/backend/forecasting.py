"""Local backend forecast store, causal monthly issue publisher, and PPO+ advance outlook projector."""
from __future__ import annotations

import json
from collections import defaultdict
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np

from model.forecasting.outlook import build_next_month_outlook, build_seven_day_outlook, shift_month
from pridelogix.backend.database import connect, digest, encode
from pridelogix.backend.history import snapshot_as_of
from pridelogix.backend.history.schema import LOCAL_TZ, parse_aware_ts, to_utc_iso
from pridelogix.backend.observations import build_observation
from pridelogix.backend.staffing_service import evaluate_staffing_decision, load_verified_transferred_ppo
from pridelogix.backend.working_day import roster_limit, shift_jobs, shift_minutes
from pridelogix.inbound import estimate as ref_estimate, target_crew
from pridelogix.pilot import MINIMUM, monday, staffing_range
from website_deployment.simulation_rules import SimulationRules


def persist_daily_outlook(db_path: Path, outlook: dict[str, Any], *, model: str = "local-outlook") -> str:
    """Persist an immutable daily 7-day outlook snapshot to `daily_outlook_versions`."""
    oid = digest({"as_of": outlook["as_of"], "source_digest": outlook["source_digest"], "model": model})
    coverage = {
        "window_start": outlook["window_start"],
        "window_end": outlook["window_end"],
        "history_months": outlook["history_months"],
        "fallback_label": outlook["fallback_label"],
    }
    recorded = datetime.now(timezone.utc).isoformat(timespec="microseconds")
    with closing(connect(db_path)) as conn:
        with conn:
            conn.execute(
                """INSERT OR IGNORE INTO daily_outlook_versions
                   (id, as_of, model, source_digest, horizon_days, coverage, payload, recorded_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (oid, outlook["as_of"], model, outlook["source_digest"], len(outlook["days"]), encode(coverage), encode(outlook), recorded),
            )
    return oid


def _build_causal_month_arrival(snap: dict[str, Any], target_month: str) -> dict[str, Any] | None:
    """Compute a strictly causal monthly warehouse arrival & request forecast from months < `target_month`."""
    arr_by_m: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0])  # c, l, pal, ctn, h
    req_by_m: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0])

    for req in snap["requests"]:
        vfmt = req["vehicle_format"] or ("truck_lorry" if req["vehicle_type"] == "lorry" else "40ft")
        fixed, work = ref_estimate(vfmt, req["cargo_type"] or "loose")
        ref_h = (fixed + work) / 60.0
        qty = float(req["actual_quantity"] if req["actual_quantity"] is not None else (req["estimated_quantity"] or 0))
        unit = req["actual_unit"] or req["estimated_unit"]
        is_lorry = req["vehicle_type"] == "lorry"

        rm = str(req["requested_day"])[:7]
        if rm < target_month:
            rb = req_by_m[rm]
            rb[1 if is_lorry else 0] += 1.0
            if unit == "pallets":
                rb[2] += qty
            elif unit == "cartons":
                rb[3] += qty
            rb[4] += ref_h

        arr = req.get("arrival")
        if arr:
            occ = parse_aware_ts(arr["occurred_at"]).astimezone(LOCAL_TZ)
            am = occ.strftime("%Y-%m")
            if am < target_month:
                ab = arr_by_m[am]
                ab[1 if is_lorry else 0] += 1.0
                if unit == "pallets":
                    ab[2] += qty
                elif unit == "cartons":
                    ab[3] += qty
                ab[4] += ref_h

    if not arr_by_m:
        return None

    _, mo = map(int, target_month.split("-"))

    def summarize(by_m: dict[str, list[float]], target_name: str) -> dict[str, Any]:
        months_sorted = sorted(by_m)
        mat = np.array([by_m[m] for m in months_sorted], dtype=float)
        same_mo = [by_m[m] for m in months_sorted if m.endswith(f"-{mo:02d}")]
        if same_mo:
            exp = 0.6 * np.mean(np.array(same_mo, dtype=float), axis=0) + 0.4 * np.mean(mat, axis=0)
        else:
            exp = np.mean(mat, axis=0)
        h_vals = mat[:, 4]
        if len(h_vals) >= 4:
            p10, p50, p90 = (float(x) for x in np.quantile(h_vals, [0.1, 0.5, 0.9]))
            q25, q75 = (float(x) for x in np.quantile(h_vals, [0.25, 0.75]))
            regime = "busy" if exp[4] > q75 else ("quiet" if exp[4] < q25 else "normal")
        else:
            p10, p50, p90 = float(exp[4]) * 0.8, float(exp[4]), float(exp[4]) * 1.25
            regime = "normal"
        p10, p50, p90 = sorted((max(0.0, p10), max(0.0, p50), max(0.0, p90)))
        return {
            "scope": "warehouse",
            "target": target_name,
            "entity_key": "ALL",
            "probability": 1.0 if (exp[0] + exp[1]) > 0 else 0.0,
            "containers": round(float(exp[0]), 2),
            "lorries": round(float(exp[1]), 2),
            "pallets": round(float(exp[2]), 1),
            "cartons": round(float(exp[3]), 1),
            "hours": round(float(exp[4]), 2),
            "p10": round(p10, 2),
            "p50": round(p50, 2),
            "p90": round(p90, 2),
            "regime": regime,
        }

    arrival_pred = summarize(arr_by_m, "arrival")
    request_pred = summarize(req_by_m if req_by_m else arr_by_m, "request")
    return {
        "target_month": target_month,
        "history_months": len(arr_by_m),
        "model": f"causal-seasonal-prior ({len(arr_by_m)}m)",
        "arrival": arrival_pred,
        "request": request_pred,
    }


def publish_causal_monthly_forecasts(
    db_path: Path,
    as_of: datetime,
    *,
    months_ahead: int = 2,
) -> list[dict[str, Any]]:
    """Derive and store formal causal monthly issues from imported operations so PPO+ runs immediately."""
    as_of_myt = as_of.astimezone(LOCAL_TZ)
    cutoff_utc = to_utc_iso(as_of_myt)
    snap = snapshot_as_of(db_path, as_of_myt)
    published: list[dict[str, Any]] = []

    cur_y, cur_m = as_of_myt.year, as_of_myt.month
    target_months = [f"{y:04d}-{m:02d}" for y, m in (shift_month(cur_y, cur_m, i) for i in range(months_ahead))]

    with closing(connect(db_path)) as conn:
        with conn:
            for t_month in target_months:
                built = _build_causal_month_arrival(snap, t_month)
                if built is None:
                    continue
                src_digest = digest({"target_month": t_month, "arrival": built["arrival"], "request": built["request"]})
                issue_id = digest({"contract": "v4.monthly.1", "month": t_month, "source_digest": src_digest, "model": built["model"]})
                conn.execute(
                    """INSERT OR IGNORE INTO forecast_issues
                       (id, target_month, cutoff, model, source_digest, recorded_at)
                       VALUES (?, ?, ?, ?, ?, ?)""",
                    (issue_id, t_month, cutoff_utc, built["model"], src_digest, cutoff_utc),
                )
                for pred in (built["request"], built["arrival"]):
                    conn.execute(
                        """INSERT OR IGNORE INTO forecast_values
                           (issue_id, target, scope, entity_key, prediction)
                           VALUES (?, ?, 'warehouse', 'ALL', ?)""",
                        (issue_id, pred["target"], encode(pred)),
                    )
                published.append({
                    "issue_id": issue_id,
                    "target_month": t_month,
                    "model": built["model"],
                    "history_months": built["history_months"],
                    "warehouse_arrival": built["arrival"],
                })
    return published


def latest_formal_monthly_issue(db_path: Path, target_month: str, as_of: datetime) -> dict[str, Any] | None:
    """Return a formal `v4.monthly.1` issue ONLY if valid and published on or before `as_of`."""
    cutoff_utc = to_utc_iso(as_of)
    with closing(connect(db_path, readonly=True)) as conn:
        row = conn.execute(
            """SELECT id, target_month, cutoff, model, source_digest, recorded_at
               FROM forecast_issues
               WHERE target_month=? AND cutoff<=? AND recorded_at<=?
               ORDER BY cutoff DESC, recorded_at DESC LIMIT 1""",
            (target_month, cutoff_utc, cutoff_utc),
        ).fetchone()
        if not row:
            return None
        vals = conn.execute(
            "SELECT target, scope, entity_key, prediction FROM forecast_values WHERE issue_id=?",
            (row[0],),
        ).fetchall()
    parsed = [
        {"target": t, "scope": s, "entity_key": e, "prediction": json.loads(p)}
        for t, s, e, p in vals
    ]
    arrivals = [v["prediction"] for v in parsed if v["scope"] == "warehouse" and v["target"] == "arrival"]
    if len(arrivals) != 1:
        return None
    pred = arrivals[0]
    if not (pred["p10"] <= pred["p50"] <= pred["p90"]):
        return None
    return {
        "id": row[0],
        "target_month": row[1],
        "cutoff": row[2],
        "model": row[3],
        "source_digest": row[4],
        "recorded_at": row[5],
        "warehouse_arrival": pred,
        "values": parsed,
    }


def _enrich_seven_day_with_ppo(
    db_path: Path,
    snap: dict[str, Any],
    seven_day: dict[str, Any],
    as_of_myt: datetime,
    rules: SimulationRules,
) -> dict[str, Any]:
    """Attach verified PPO+ advance staffing predictions & CP-SAT safeguard checks to each open day."""
    try:
        from model.staffing.features import OBS_NAMES

        bundle = load_verified_transferred_ppo()
        ppo_ok = True
        ppo_label = bundle["label"]
        ppo_sha = bundle["checkpoint_sha256"]
    except Exception as exc:
        bundle = None
        OBS_NAMES = []
        ppo_ok = False
        ppo_label = f"PPO+ unavailable ({exc})"
        ppo_sha = None

    month_cache: dict[str, dict[str, Any] | None] = {}
    ppo_days_used = 0

    for entry in seven_day["days"]:
        if entry["closed"]:
            entry.update(
                policy_source="closed",
                ppo_recommended_workers=0,
                ppo_applied_workers=0,
                ppo_reserve_if_1_absent=0,
                safeguard_intervened=False,
            )
            continue

        day = date.fromisoformat(entry["day"])
        month_s = entry["day"][:7]
        if month_s not in month_cache:
            formal = latest_formal_monthly_issue(db_path, month_s, as_of_myt)
            if formal is not None:
                month_cache[month_s] = formal["warehouse_arrival"]
            else:
                causal = _build_causal_month_arrival(snap, month_s)
                month_cache[month_s] = causal["arrival"] if causal else None
        m_fc = month_cache[month_s]

        cap = int(entry["roster_cap"])
        s_min = shift_minutes(day)
        wk_key = monday(day).isoformat()
        pool = int(snap["reserve_pools"][wk_key]["workers"]) if wk_key in snap["reserve_pools"] else 0
        jobs = shift_jobs(snap, day, include_onsite=(day == as_of_myt.date() + timedelta(days=1)))

        raw_ppo: int | None = None
        rev_if_1_absent = 0
        p_source = "booking-only"

        if ppo_ok and bundle is not None and m_fc is not None and MINIMUM <= cap <= bundle["max_headcount"]:
            eff_cap = min(cap, bundle["max_headcount"])
            low_c, high_c, _ = staffing_range(eff_cap)
            obs_c, _ = build_observation(
                snap, day, as_of_myt, eff_cap, high_c, "COMMIT",
                0, 0, 0, pool, m_fc, rules, OBS_NAMES, bundle["K"],
                bundle["yard_capacity"], bundle["alpha"],
            )
            raw_ppo = int(bundle["choose"](bundle["policy"], obs_c, low_c, high_c))
            p_source = "PPO+"
            ppo_days_used += 1

            # What-if opening reserve call-in if 1 committed regular worker is absent
            sim_abs = 1 if raw_ppo >= 1 else 0
            sim_att = raw_ppo - sim_abs
            sim_off = min(2, pool)
            low_r, high_r, _ = staffing_range(eff_cap, sim_att, sim_off, pool)
            if high_r > 0:
                obs_r, _ = build_observation(
                    snap, day, as_of_myt, eff_cap, high_r, "REVISE",
                    raw_ppo, sim_abs, sim_off, pool, m_fc, rules, OBS_NAMES, bundle["K"],
                    bundle["yard_capacity"], bundle["alpha"],
                )
                rev_if_1_absent = int(bundle["choose"](bundle["policy"], obs_r, low_r, high_r))

        decision = evaluate_staffing_decision(
            day=day,
            phase="COMMIT",
            cap=cap,
            jobs=jobs,
            raw_model_recommendation=raw_ppo,
            policy_source=p_source,
            decision_time=as_of_myt,
            shift_minutes=s_min,
        )
        entry.update(
            policy_source=decision["source"],
            ppo_recommended_workers=int(decision["raw_recommendation"]),
            ppo_applied_workers=int(decision["applied_total_workers"]),
            ppo_reserve_if_1_absent=int(rev_if_1_absent),
            safeguard_intervened=bool(decision["safeguard"]["intervened"]),
        )

    return {
        "policy_available": ppo_ok,
        "policy_active": ppo_days_used > 0,
        "policy_label": ppo_label,
        "checkpoint_sha256": ppo_sha,
        "history_months": int(seven_day["history_months"]),
        "has_operations_log": int(seven_day["history_months"]) > 0 or len(snap["requests"]) > 0,
    }


def manager_outlook(
    db_path: Path,
    as_of: datetime,
    *,
    feasibility_fn: Callable[[date, int, float, float, int], dict[str, Any]] | None = None,
    rules: SimulationRules | None = None,
    persist: bool = False,
) -> dict[str, Any]:
    """Combined manager outlook: rolling 7 days + verified PPO+ predictions + next calendar month."""
    as_of_myt = as_of.astimezone(LOCAL_TZ)
    snap = snapshot_as_of(db_path, as_of_myt)
    closed_set = {date.fromisoformat(d) for d in snap["closed_days"]}
    eff_rules = rules or SimulationRules(closed_dates=closed_set)

    seven_day = build_seven_day_outlook(snap, as_of_myt, feasibility_fn=feasibility_fn, rules=eff_rules)
    policy_summary = _enrich_seven_day_with_ppo(db_path, snap, seven_day, as_of_myt, eff_rules)
    next_month = build_next_month_outlook(snap, as_of_myt, is_formal_issue=False)

    cur_month = as_of_myt.strftime("%Y-%m")
    formal_current = latest_formal_monthly_issue(db_path, cur_month, as_of_myt)
    formal_next = latest_formal_monthly_issue(db_path, next_month["target_month"], as_of_myt)
    outlook_id = persist_daily_outlook(db_path, seven_day) if persist else None
    return {
        "as_of": as_of_myt.isoformat(),
        "outlook_version_id": outlook_id,
        "policy_prediction_summary": policy_summary,
        "next_seven_days": seven_day,
        "next_month": next_month,
        "ppo_monthly_issue_status": {
            "current_month": cur_month,
            "current_issue_id": formal_current["id"] if formal_current else None,
            "current_verified": formal_current is not None,
            "next_month": next_month["target_month"],
            "next_issue_id": formal_next["id"] if formal_next else None,
            "next_verified": formal_next is not None,
        },
    }
