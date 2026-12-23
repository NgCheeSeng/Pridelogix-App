"""Manager views of the same disclosed orders used to evaluate new bookings."""
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Any

from .capacity import assess_shift
from .crew_scheduler import ScheduleResult
from .database import connect
from .history import snapshot_as_of
from .history.runtime import get_state
from .history.schema import LOCAL_TZ
from .transactions import day_revision
from .working_day import is_completed, roster_limit, shift_minutes


def _roster_estimates(day: date, plan: ScheduleResult) -> dict[str, list[dict]]:
    """Reuse the independently checked roster plan. A preview never records attendance or work."""
    estimates = defaultdict(list)
    if plan.verified and plan.feasible:
        opening = datetime.combine(day, time(8), tzinfo=LOCAL_TZ)
        for interval in plan.intervals:
            if interval.stage == "buffer":
                continue
            estimates[interval.booking_id].append({
                "stage": interval.stage,
                "workers": len(interval.worker_ids),
                "start_at": (opening + timedelta(minutes=interval.start_min)).isoformat(),
                "finish_at": (opening + timedelta(minutes=interval.end_min)).isoformat(),
            })
    return estimates


def _shift_order(order: dict[str, Any], risk: dict | None, estimate: list[dict]) -> dict[str, Any]:
    arrival = order["arrival"]
    yard = order["yard_events"]
    unload = yard.get("unloading_finish")
    if is_completed(order):
        stage, actions, milestone = "completed", [], None
    elif unload:
        stage, actions, milestone = "checking_putaway", ["completed"], "stock_visible"
    elif arrival:
        stage, actions, milestone = "arrived", ["completed"], "unloading_finish"
    else:
        stage, actions, milestone = "expected", ["arrived", "reschedule", "cancelled"], None

    fields = (
        "booking_id", "request_id", "reference", "client_name", "customer_id", "vehicle_type",
        "vehicle_format", "cargo_type", "arrival_preference", "eta", "urgent",
        "estimated_quantity", "estimated_unit", "actual_quantity", "actual_unit",
    )
    return {
        **{key: order[key] for key in fields},
        "stage": stage, "permitted_actions": actions, "next_complete_stage": milestone,
        "arrived_at": arrival["occurred_at"] if arrival else None,
        "unloading_finished_at": unload["occurred_at"] if unload else None,
        "stock_visible_at": yard.get("stock_visible", {}).get("occurred_at"),
        "roster_estimate": estimate,
        "at_risk": risk,
    }


def shift_work_projection(db_path: Path, day: date, now_myt: datetime) -> dict[str, Any]:
    """Side-effect-free, strictly causal manager Shift Work view showing orders, stages, risks, and permitted 4 actions."""
    day_s = day.isoformat()
    with closing(connect(db_path, readonly=True)) as conn:
        conn.execute("BEGIN")
        snap = snapshot_as_of(conn, now_myt)
        cap, cap_source = roster_limit(snap, day)
        rev = day_revision(conn, day_s)
        plan, at_risk = assess_shift(conn, day, now_myt, snapshot=snap)
        estimates = _roster_estimates(day, plan) if day >= now_myt.date() else {}
        at_risk_by_bk = {r["booking_id"]: r for r in at_risk}
        cv = get_state(conn, "change_version", {"version": 0})["version"]
        opening_status = get_state(conn, f"opening_status:{day_s}")
        counts = Counter((a["role"], a["status"]) for a in snap["attendance"] if a["day"] == day_s)
        attendance = {
            "regular_present": counts["regular", "present"],
            "regular_absent": counts["regular", "absent"],
            "reserves_offered": counts["reserve", "offered"],
        }
        orders = [
            _shift_order(order, at_risk_by_bk.get(order["booking_id"]), estimates.get(order["booking_id"], []))
            for order in snap["requests"] if order["status"] == "confirmed"
            and order["booking_id"] and order["service_day"] == day_s
        ]
        staffing_rows = [
            {**{k: decision[k] for k in ("phase", "revision", "cap", "final", "absent", "offered",
                                          "policy", "reason", "recorded_at")},
             "recommended": decision["recommendation"], "applied": decision["approved"]}
            for decision in snap["staffing_decisions"] if decision["service_day"] == day_s
        ]

    return {
        "day": day_s,
        "as_of": now_myt.isoformat(),
        "business_day": now_myt.date().isoformat(),
        "revision": rev,
        "change_version": cv,
        "roster": {"headcount": cap, "source": cap_source, "shift_minutes": shift_minutes(day)},
        "attendance": attendance,
        "opening_status": opening_status,
        "orders": orders,
        "at_risk_count": len(at_risk),
        "staffing_decisions": staffing_rows,
    }
