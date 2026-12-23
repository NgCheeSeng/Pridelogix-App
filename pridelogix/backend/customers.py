"""Match company names only through disclosed, explicitly approved customer aliases."""
from __future__ import annotations

import json
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from website_deployment.manager_service import ManagerError
from .history.runtime import bump_change_version
from .database import connect, encode
from .history.schema import to_utc_iso
from .contracts import CustomerMatchDecision
from .history import normalize_company_name
from .transactions import write_transaction


def resolve_customer_by_name(conn, raw_name: str, cutoff: str) -> tuple[str | None, bool]:
    """Return `(customer_id, needs_review)`. Only links on a UNIQUE approved normalized alias match."""
    norm = normalize_company_name(raw_name)
    if not norm:
        return None, True
    matches = conn.execute(
        "SELECT DISTINCT customer_id FROM customer_aliases WHERE normalized_name=? AND approved=1 AND julianday(decided_at)<=julianday(?)",
        (norm, cutoff),
    ).fetchall()
    if len(matches) == 1:
        return matches[0][0], False
    return None, True



def list_customer_matches(db_path: Path) -> dict[str, Any]:
    with closing(connect(db_path, readonly=True)) as conn:
        reviews = [
            {
                "id": r[0], "request_id": r[1], "entered_name": r[2], "normalized_name": r[3],
                "status": r[4], "previous_customer_id": r[5], "resolved_customer_id": r[6],
                "approved_alias": bool(r[7]), "reason": r[8], "reviewed_at": r[9], "recorded_at": r[10],
            }
            for r in conn.execute(
                """SELECT id, request_id, entered_name, normalized_name, status, previous_customer_id,
                          resolved_customer_id, approved_alias, reason, reviewed_at, recorded_at
                   FROM customer_match_reviews ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, recorded_at DESC"""
            )
        ]
        customers = [
            {"customer_id": r[0], "segment": r[1], "display_name": json.loads(r[2]).get("display_name", r[0])}
            for r in conn.execute("SELECT id, segment, metadata FROM customers ORDER BY id")
        ]
    return {"reviews": reviews, "customers": customers}


def resolve_customer_match(
    db_path: Path,
    review_id: str,
    body: CustomerMatchDecision,
    now_myt: datetime,
) -> dict[str, Any]:
    now_utc = to_utc_iso(now_myt)
    with write_transaction(db_path) as conn:
        row = conn.execute(
            "SELECT request_id, entered_name, normalized_name, resolved_customer_id FROM customer_match_reviews WHERE id=?",
            (review_id,),
        ).fetchone()
        if not row:
            raise ManagerError("not_found", f"Customer match review {review_id!r} not found", 404)
        req_id, entered_name, norm_name, prev_resolved = row
        cur_cid = conn.execute("SELECT customer_id FROM manager_requests WHERE id=?", (req_id,)).fetchone()[0]
        prev_cid = prev_resolved or cur_cid

        new_cid: str | None = None
        new_status = "unresolved"
        if body.action in ("link_existing", "correct_link"):
            if not body.customer_id or not conn.execute("SELECT 1 FROM customers WHERE id=?", (body.customer_id,)).fetchone():
                raise ManagerError("not_found", f"Customer {body.customer_id!r} not found", 404)
            new_cid = body.customer_id
            new_status = "linked"
        elif body.action == "create_new":
            new_cid = body.customer_id or f"C-{uuid4().hex[:6].upper()}"
            display = (body.new_display_name or entered_name).strip()
            conn.execute(
                "INSERT INTO customers(id, created_at, segment, metadata) VALUES (?, ?, ?, ?)",
                (new_cid, now_utc, body.segment, encode({"display_name": display})),
            )
            new_status = "new_customer"

        if new_cid is not None and body.approve_alias:
            conn.execute(
                """INSERT OR IGNORE INTO customer_aliases
                   (customer_id, raw_name, normalized_name, approved, decided_at, actor)
                   VALUES (?, ?, ?, 1, ?, 'local-manager')""",
                (new_cid, entered_name, norm_name, now_utc),
            )

        conn.execute(
            """UPDATE customer_match_reviews
               SET status=?, previous_customer_id=?, resolved_customer_id=?, approved_alias=?,
                   reason=?, reviewed_at=?, actor='local-manager'
               WHERE id=?""",
            (new_status, prev_cid, new_cid, int(body.approve_alias and new_cid is not None), body.reason, now_utc, review_id),
        )
        conn.execute("UPDATE manager_requests SET customer_id=? WHERE id=?", (new_cid, req_id))
        cv = bump_change_version(conn, now_myt, f"customer_match:{review_id}")
        return {
            "review_id": review_id,
            "request_id": req_id,
            "entered_name": entered_name,
            "status": new_status,
            "previous_customer_id": prev_cid,
            "resolved_customer_id": new_cid,
            "approved_alias": bool(body.approve_alias and new_cid is not None),
            "reviewed_at": now_utc,
            "change_version": cv,
        }
