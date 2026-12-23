"""Runtime status, local backup, operations log import (with auto-PPO+ forecast refresh), and templates."""
from __future__ import annotations

import json
import shutil
import tempfile
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pridelogix.backend.clock_engine import drain_due_events
from pridelogix.backend.crew_scheduler import SOLVER_NAME, solve_shift_schedule
from pridelogix.backend.database import backup, connect
from pridelogix.backend.forecasting import latest_formal_monthly_issue, publish_causal_monthly_forecasts
from pridelogix.backend.history.importer import HistoryValidationError, import_history
from pridelogix.backend.history.schema import file_sha256
from pridelogix.backend.history.template import create_blank_template
from pridelogix.backend.paths import (
    ensure_database_layout,
    is_frozen,
    ppo_bundle_dir,
    template_sqlite_path,
)
from pridelogix.backend.staffing_service import load_verified_transferred_ppo


def ensure_blank_template(db_path: Path) -> Path:
    """Ensure a clean blank operations-log template exists inside `<db_dir>/templates/`."""
    layout = ensure_database_layout(db_path.resolve().parent)
    tpl = layout["template"]
    if not tpl.is_file():
        create_blank_template(tpl, overwrite=True)
    return tpl


def get_system_status(
    db_path: Path,
    now_myt: datetime,
    *,
    writes_enabled: bool = True,
    instance_id: str | None = None,
    can_shutdown: bool = False,
) -> dict[str, Any]:
    from pridelogix.backend.history.runtime import read_runtime_status

    runtime = read_runtime_status(db_path, now_myt)
    try:
        bundle = load_verified_transferred_ppo()
        policy_info = {
            "status": "verified",
            "active": "PPO+",
            "label": bundle["label"],
            "checkpoint_sha256": bundle["checkpoint_sha256"],
            "protocol_sha256": bundle["protocol_sha256"],
            "bundle_dir": str(ppo_bundle_dir()),
        }
    except Exception as exc:
        policy_info = {
            "status": "fallback",
            "active": "booking-only",
            "label": "Booking estimate fallback (PPO+ unavailable)",
            "detail": str(exc),
            "bundle_dir": str(ppo_bundle_dir()),
        }

    try:
        probe = solve_shift_schedule([], 4, shift_minutes=600, time_budget_s=0.2)
        solver_info = {"name": SOLVER_NAME, "status": "ready" if probe.verified else "degraded"}
    except Exception as exc:
        solver_info = {"name": SOLVER_NAME, "status": "error", "detail": str(exc)}

    fc_issue = latest_formal_monthly_issue(db_path, now_myt.strftime("%Y-%m"), now_myt)
    forecast_info = (
        {
            "status": "available",
            "issue_id": fc_issue["id"],
            "model": fc_issue["model"],
            "target_month": fc_issue["target_month"],
            "cutoff": fc_issue["cutoff"],
        }
        if fc_issue
        else {"status": "awaiting_operations_log", "target_month": now_myt.strftime("%Y-%m")}
    )

    with closing(connect(db_path, readonly=True)) as conn:
        imports = [
            {
                "dataset_id": r[0],
                "content_digest": r[1],
                "source_name": r[2],
                "status": r[3],
                "imported_at": r[4],
                "summary": json.loads(r[5]),
            }
            for r in conn.execute(
                "SELECT dataset_id, content_digest, source_name, status, imported_at, summary FROM import_journal ORDER BY imported_at DESC LIMIT 10"
            )
        ]

    return {
        "app_name": "PrideLogix",
        "instance_id": instance_id,
        "packaged": is_frozen(),
        "writes_enabled": writes_enabled,
        "can_shutdown": can_shutdown,
        "db_path": str(db_path.resolve()),
        "template_available": template_sqlite_path(db_path.resolve().parent).is_file(),
        "runtime": runtime,
        "policy": policy_info,
        "solver": solver_info,
        "forecast": forecast_info,
        "imports": imports,
    }


def create_local_backup(db_path: Path) -> dict[str, Any]:
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    layout = ensure_database_layout(db_path.resolve().parent)
    target = layout["backups"] / f"{db_path.stem}-{ts}.sqlite"
    backup(db_path, target)
    return {
        "status": "created",
        "backup_path": str(target),
        "sha256": file_sha256(target),
        "size_bytes": target.stat().st_size,
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def import_history_file(db_path: Path, source_path: Path, now_myt: datetime) -> dict[str, Any]:
    """Validate, import operations log, publish causal monthly forecasts, and refresh PPO+ decisions."""
    try:
        result = import_history(source_path, db_path, now=now_myt)
    except HistoryValidationError as error:
        return {"status": "invalid", "validation": error.report}
    validation = result.pop("validation")
    change_version = result.pop("change_version")

    # Immediately publish causal monthly forecasts from the imported operations so PPO+ runs live
    published = publish_causal_monthly_forecasts(db_path, now_myt, months_ahead=2)
    refreshed = drain_due_events(db_path, now_myt)
    return {
        "status": result["status"],
        "result": result,
        "validation": validation,
        "forecasts_published": published,
        "clock_actions": refreshed["actions_taken"],
        "change_version": refreshed["status"]["change_version"] or change_version,
    }


def import_history_bytes(db_path: Path, filename: str, content: bytes, now_myt: datetime) -> dict[str, Any]:
    safe_name = Path(filename).name or "operations-log.sqlite"
    with tempfile.TemporaryDirectory(prefix="pridelogix-upload-") as tmp:
        staged = Path(tmp) / safe_name
        staged.write_bytes(content)
        outcome = import_history_file(db_path, staged, now_myt)
        if outcome["status"] == "applied":
            layout = ensure_database_layout(db_path.resolve().parent)
            ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            archived = layout["imports"] / f"{ts}-{safe_name}"
            shutil.copy2(staged, archived)
            outcome["archived_path"] = str(archived)
        return outcome
