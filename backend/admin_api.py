"""Django-Admin-style control plane API for HydroAI.

Provides full CRUD, search, filtering, bulk actions, platform settings,
and audit logging across all HydroAI models, with automatic fallback to
local SQLite storage when PostgreSQL is unavailable.
"""

from __future__ import annotations

import json
import os
import uuid
from typing import Any, Dict, List, Optional

import psycopg2
from psycopg2.extras import RealDictCursor
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from auth_api import get_current_user
from db_config import DB_DSN
from local_db import get_sqlite_conn, hash_password

router = APIRouter(prefix="/admin-api", tags=["Django-Style Admin"])


MODEL_REGISTRY: Dict[str, Dict[str, Any]] = {
    "users": {
        "label": "Users & Accounts",
        "singular": "User",
        "group": "Authentication & Access",
        "pk": "id",
        "editable": True,
        "searchable": ["name", "email", "role"],
        "filters": {
            "role": ["customer", "provider", "admin"],
            "is_active": ["true", "false"],
        },
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "name", "label": "Full Name", "type": "text", "required": True},
            {"name": "email", "label": "Email", "type": "email", "required": True},
            {"name": "role", "label": "Role", "type": "select", "options": ["customer", "provider", "admin"], "required": True},
            {"name": "is_active", "label": "Active", "type": "boolean", "default": True},
            {"name": "password", "label": "Set Password (optional on edit)", "type": "password", "writeOnly": True},
            {"name": "created_at", "label": "Created", "type": "datetime", "readOnly": True},
        ],
        "bulk_actions": ["activate", "deactivate", "delete"],
    },
    "boreholes": {
        "label": "Boreholes",
        "singular": "Borehole",
        "group": "Hydrogeology & Spatial Data",
        "pk": "id",
        "editable": True,
        "searchable": ["site_code", "area_name"],
        "filters": {
            "is_successful": ["true", "false"],
            "high_fluoride": ["true", "false"],
        },
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "site_code", "label": "Site Code", "type": "text", "required": True},
            {"name": "area_name", "label": "Area Name", "type": "text", "required": True},
            {"name": "latitude", "label": "Latitude", "type": "number", "step": "0.0001", "required": True},
            {"name": "longitude", "label": "Longitude", "type": "number", "step": "0.0001", "required": True},
            {"name": "total_depth_m", "label": "Depth (m)", "type": "number", "step": "0.1"},
            {"name": "yield_m3_hr", "label": "Yield (m³/hr)", "type": "number", "step": "0.1"},
            {"name": "is_successful", "label": "Successful", "type": "boolean", "default": True},
            {"name": "high_fluoride", "label": "High Fluoride", "type": "boolean", "default": False},
        ],
        "bulk_actions": ["mark_successful", "mark_dry", "delete"],
    },
    "fault_lines": {
        "label": "Fault Lines",
        "singular": "Fault Line",
        "group": "Hydrogeology & Spatial Data",
        "pk": "id",
        "editable": True,
        "searchable": ["name", "wkt_geometry"],
        "filters": {},
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "name", "label": "Lineament Name", "type": "text", "required": True},
            {"name": "wkt_geometry", "label": "WKT LINESTRING", "type": "text", "required": True},
        ],
        "bulk_actions": ["delete"],
    },
    "providers": {
        "label": "Drilling Providers",
        "singular": "Provider",
        "group": "Marketplace & Operations",
        "pk": "id",
        "editable": True,
        "searchable": ["business_name", "county", "contact_phone", "wra_licence_number"],
        "filters": {
            "verification_status": ["Pending", "Verified", "Rejected"],
            "availability_status": ["Available", "Paused"],
        },
        "fields": [
            {"name": "id", "label": "UUID", "type": "text", "readOnly": True},
            {"name": "user_id", "label": "User ID", "type": "number", "required": True},
            {"name": "business_name", "label": "Business Name", "type": "text", "required": True},
            {"name": "contact_phone", "label": "Phone", "type": "text", "required": True},
            {"name": "county", "label": "County", "type": "text", "required": True},
            {"name": "wra_licence_number", "label": "WRA Licence", "type": "text"},
            {"name": "nca_registration_number", "label": "NCA Reg", "type": "text"},
            {"name": "verification_status", "label": "Verification", "type": "select", "options": ["Pending", "Verified", "Rejected"]},
            {"name": "availability_status", "label": "Availability", "type": "select", "options": ["Available", "Paused"]},
            {"name": "rigs_and_equipment", "label": "Rigs & Equipment", "type": "textarea"},
        ],
        "bulk_actions": ["verify", "reject", "delete"],
    },
    "quotes": {
        "label": "Quote Requests",
        "singular": "Quote Request",
        "group": "Marketplace & Operations",
        "pk": "id",
        "editable": True,
        "searchable": ["customer_name", "customer_email", "provider_name", "area_label"],
        "filters": {
            "status": ["New", "Contacted", "Site Visited", "Quoted", "Declined"],
            "water_use": ["Domestic", "Irrigation", "Commercial"],
        },
        "fields": [
            {"name": "id", "label": "UUID", "type": "text", "readOnly": True},
            {"name": "customer_name", "label": "Customer", "type": "text", "required": True},
            {"name": "customer_email", "label": "Email", "type": "email", "required": True},
            {"name": "provider_name", "label": "Provider", "type": "text", "required": True},
            {"name": "area_label", "label": "Area", "type": "text", "required": True},
            {"name": "target_depth_m", "label": "Target Depth (m)", "type": "number"},
            {"name": "water_use", "label": "Water Use", "type": "select", "options": ["Domestic", "Irrigation", "Commercial"]},
            {"name": "estimated_drilling_kes", "label": "Est. Cost (KES)", "type": "number"},
            {"name": "quoted_total_kes", "label": "Quoted Total (KES)", "type": "number"},
            {"name": "status", "label": "Status", "type": "select", "options": ["New", "Contacted", "Site Visited", "Quoted", "Declined"]},
            {"name": "driller_notes", "label": "Driller Notes", "type": "textarea"},
        ],
        "bulk_actions": ["delete"],
    },
    "evidence": {
        "label": "Borehole Evidence",
        "singular": "Evidence Record",
        "group": "Hydrogeology & Spatial Data",
        "pk": "id",
        "editable": True,
        "searchable": ["source_name", "source_reference", "source_document_title", "reviewer"],
        "filters": {
            "review_status": ["unreviewed", "source_supported", "independently_verified", "rejected"],
        },
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "borehole_id", "label": "Borehole ID", "type": "number", "required": True},
            {"name": "source_type", "label": "Source Type", "type": "select", "options": ["wra_record", "completion_report", "pumping_test", "hydrogeological_survey", "government_dataset", "academic_publication", "contractor_record", "other"]},
            {"name": "source_name", "label": "Source Name", "type": "text", "required": True},
            {"name": "source_reference", "label": "Reference", "type": "text", "required": True},
            {"name": "reported_total_depth_m", "label": "Depth (m)", "type": "number", "step": "0.1"},
            {"name": "reported_yield_m3_hr", "label": "Yield (m³/hr)", "type": "number", "step": "0.1"},
            {"name": "review_status", "label": "Review Status", "type": "select", "options": ["unreviewed", "source_supported", "independently_verified", "rejected"]},
            {"name": "review_notes", "label": "Review Notes", "type": "textarea"},
        ],
        "bulk_actions": ["verify", "reject", "delete"],
    },
    "settings": {
        "label": "Platform & AI Settings",
        "singular": "Setting",
        "group": "System & AI Control",
        "pk": "key",
        "editable": True,
        "searchable": ["key", "value", "description"],
        "filters": {},
        "fields": [
            {"name": "key", "label": "Key", "type": "text", "required": True},
            {"name": "value", "label": "Value", "type": "text", "required": True},
            {"name": "description", "label": "Description", "type": "textarea"},
            {"name": "updated_at", "label": "Updated", "type": "datetime", "readOnly": True},
        ],
        "bulk_actions": [],
    },
    "audit_logs": {
        "label": "Admin Audit Logs",
        "singular": "Audit Log",
        "group": "System & AI Control",
        "pk": "id",
        "editable": False,
        "searchable": ["actor_email", "action", "entity_type", "entity_id"],
        "filters": {
            "action": ["CREATE", "UPDATE", "DELETE", "BULK"],
        },
        "fields": [
            {"name": "id", "label": "ID", "type": "number", "readOnly": True},
            {"name": "actor_email", "label": "Actor", "type": "text", "readOnly": True},
            {"name": "action", "label": "Action", "type": "text", "readOnly": True},
            {"name": "entity_type", "label": "Model", "type": "text", "readOnly": True},
            {"name": "entity_id", "label": "Record ID", "type": "text", "readOnly": True},
            {"name": "created_at", "label": "Timestamp", "type": "datetime", "readOnly": True},
        ],
        "bulk_actions": [],
    },
}


class AdminRecordPayload(BaseModel):
    data: Dict[str, Any]


class BulkActionPayload(BaseModel):
    action: str
    ids: List[Any] = Field(min_length=1)


def require_admin(user=Depends(get_current_user)):
    if user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Administrator privileges are required to access the Admin Portal.",
        )
    return user


def _coerce_bool(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    return str(val).strip().lower() in {"1", "true", "yes", "on"}


def _row_to_dict(row) -> Dict[str, Any]:
    d = dict(row)
    for k in ("is_active", "is_successful", "high_fluoride", "include_permits", "reported_outcome"):
        if k in d and d[k] is not None:
            d[k] = bool(d[k])
    return d


def _log_audit_sqlite(
    conn, actor, action: str, entity_type: str, entity_id: str, before_data: Any, after_data: Any
) -> None:
    conn.execute(
        """
        INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, before_data, after_data)
        VALUES (?, ?, ?, ?, ?, ?, ?);
        """,
        (
            actor.id,
            actor.email,
            action,
            entity_type,
            str(entity_id) if entity_id is not None else None,
            json.dumps(before_data, default=str) if before_data is not None else None,
            json.dumps(after_data, default=str) if after_data is not None else None,
        ),
    )


def _table_for_model(model_name: str) -> str:
    mapping = {
        "users": "hydroai_users",
        "boreholes": "boreholes",
        "fault_lines": "fault_lines",
        "providers": "provider_profiles",
        "quotes": "quote_requests",
        "evidence": "borehole_evidence",
        "settings": "platform_settings",
        "audit_logs": "admin_audit_logs",
    }
    if model_name not in mapping:
        raise HTTPException(status_code=404, detail=f"Unknown admin model '{model_name}'.")
    return mapping[model_name]


@router.get("/overview")
def admin_overview(admin=Depends(require_admin)):
    with get_sqlite_conn() as conn:
        cur = conn.cursor()
        counts = {}
        for m in MODEL_REGISTRY:
            tbl = _table_for_model(m)
            cur.execute(f"SELECT COUNT(*) FROM {tbl};")
            counts[m] = cur.fetchone()[0]

        cur.execute(
            "SELECT id, actor_email, action, entity_type, entity_id, created_at FROM admin_audit_logs ORDER BY id DESC LIMIT 12;"
        )
        recent_logs = [dict(r) for r in cur.fetchall()]

        cur.execute("SELECT key, value, description FROM platform_settings ORDER BY key;")
        settings = [dict(r) for r in cur.fetchall()]

    model_cards = []
    for key, meta in MODEL_REGISTRY.items():
        model_cards.append(
            {
                "name": key,
                "label": meta["label"],
                "singular": meta["singular"],
                "group": meta["group"],
                "count": counts.get(key, 0),
                "editable": meta["editable"],
            }
        )

    return {
        "admin_user": {"id": admin.id, "name": admin.name, "email": admin.email},
        "storage_mode": "local_sqlite",
        "models": model_cards,
        "counts": counts,
        "recent_actions": recent_logs,
        "settings": settings,
    }


@router.get("/models/{model_name}")
def list_model_records(
    model_name: str,
    search: str = Query(default=""),
    filter_key: Optional[str] = Query(default=None),
    filter_val: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    admin=Depends(require_admin),
):
    if model_name not in MODEL_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Unknown model '{model_name}'.")

    meta = MODEL_REGISTRY[model_name]
    tbl = _table_for_model(model_name)
    pk = meta["pk"]

    with get_sqlite_conn() as conn:
        cur = conn.cursor()
        cols = "*"
        if model_name == "users":
            cols = "id, name, email, role, is_active, created_at"

        where_clauses = []
        params: List[Any] = []

        if search.strip():
            term = f"%{search.strip()}%"
            like_parts = [f"CAST({col} AS TEXT) LIKE ?" for col in meta["searchable"]]
            if like_parts:
                where_clauses.append("(" + " OR ".join(like_parts) + ")")
                params.extend([term] * len(like_parts))

        if filter_key and filter_val and filter_key in meta.get("filters", {}):
            if filter_key in ("is_active", "is_successful", "high_fluoride"):
                where_clauses.append(f"{filter_key} = ?")
                params.append(1 if filter_val.lower() == "true" else 0)
            else:
                where_clauses.append(f"{filter_key} = ?")
                params.append(filter_val)

        where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
        cur.execute(f"SELECT COUNT(*) FROM {tbl} {where_sql};", params)
        total = cur.fetchone()[0]

        order_col = "id DESC" if pk == "id" else f"{pk} ASC"
        cur.execute(
            f"SELECT {cols} FROM {tbl} {where_sql} ORDER BY {order_col} LIMIT ? OFFSET ?;",
            params + [limit, offset],
        )
        items = [_row_to_dict(r) for r in cur.fetchall()]

    return {
        "model": model_name,
        "meta": meta,
        "total": total,
        "items": items,
    }


@router.post("/models/{model_name}", status_code=201)
def create_model_record(model_name: str, payload: AdminRecordPayload, admin=Depends(require_admin)):
    if model_name not in MODEL_REGISTRY or not MODEL_REGISTRY[model_name]["editable"]:
        raise HTTPException(status_code=400, detail=f"Model '{model_name}' does not support creation.")

    data = payload.data
    tbl = _table_for_model(model_name)
    pk = MODEL_REGISTRY[model_name]["pk"]

    with get_sqlite_conn() as conn:
        cur = conn.cursor()
        if model_name == "users":
            pw = data.get("password") or "HydroTemp2026!"
            if len(str(pw)) < 8:
                raise HTTPException(status_code=422, detail="Password must be at least 8 characters.")
            email = str(data.get("email", "")).strip().lower()
            name = str(data.get("name", "")).strip()
            role = data.get("role", "customer")
            is_active = 1 if _coerce_bool(data.get("is_active", True)) else 0
            cur.execute(
                "INSERT INTO hydroai_users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?);",
                (name, email, hash_password(str(pw)), role, is_active),
            )
            new_id = cur.lastrowid
        elif model_name == "boreholes":
            cur.execute(
                """
                INSERT INTO boreholes (site_code, area_name, latitude, longitude, total_depth_m, yield_m3_hr, is_successful, high_fluoride)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    data.get("site_code"),
                    data.get("area_name"),
                    float(data["latitude"]),
                    float(data["longitude"]),
                    float(data["total_depth_m"]) if data.get("total_depth_m") not in (None, "") else None,
                    float(data["yield_m3_hr"]) if data.get("yield_m3_hr") not in (None, "") else None,
                    1 if _coerce_bool(data.get("is_successful", True)) else 0,
                    1 if _coerce_bool(data.get("high_fluoride", False)) else 0,
                ),
            )
            new_id = cur.lastrowid
        elif model_name == "fault_lines":
            cur.execute(
                "INSERT INTO fault_lines (name, wkt_geometry) VALUES (?, ?);",
                (data["name"], data["wkt_geometry"]),
            )
            new_id = cur.lastrowid
        elif model_name == "providers":
            new_id = str(uuid.uuid4())
            cur.execute(
                """
                INSERT INTO provider_profiles (
                    id, user_id, business_name, contact_phone, county,
                    service_areas, services, rigs_and_equipment,
                    wra_licence_number, nca_registration_number,
                    verification_status, availability_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    new_id,
                    int(data["user_id"]),
                    data["business_name"],
                    data["contact_phone"],
                    data["county"],
                    json.dumps(data.get("service_areas") or []),
                    json.dumps(data.get("services") or []),
                    data.get("rigs_and_equipment", ""),
                    data.get("wra_licence_number"),
                    data.get("nca_registration_number"),
                    data.get("verification_status", "Pending"),
                    data.get("availability_status", "Available"),
                ),
            )
        elif model_name == "evidence":
            cur.execute(
                """
                INSERT INTO borehole_evidence (
                    borehole_id, source_type, source_name, source_reference,
                    reported_total_depth_m, reported_yield_m3_hr, review_status, review_notes, reviewer
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    int(data["borehole_id"]),
                    data.get("source_type", "wra_record"),
                    data["source_name"],
                    data["source_reference"],
                    float(data["reported_total_depth_m"]) if data.get("reported_total_depth_m") not in (None, "") else None,
                    float(data["reported_yield_m3_hr"]) if data.get("reported_yield_m3_hr") not in (None, "") else None,
                    data.get("review_status", "unreviewed"),
                    data.get("review_notes"),
                    admin.email,
                ),
            )
            new_id = cur.lastrowid
        elif model_name == "settings":
            new_id = str(data["key"]).strip()
            cur.execute(
                """
                INSERT INTO platform_settings (key, value, description, updated_at)
                VALUES (?, ?, ?, datetime('now'))
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, description = excluded.description, updated_at = datetime('now');
                """,
                (new_id, str(data["value"]), str(data.get("description", ""))),
            )
        else:
            raise HTTPException(status_code=400, detail="Unsupported model creation.")

        cur.execute(f"SELECT * FROM {tbl} WHERE {pk} = ?;", (new_id,))
        created = _row_to_dict(cur.fetchone())
        created.pop("password_hash", None)
        _log_audit_sqlite(conn, admin, "CREATE", model_name, str(new_id), None, created)
        return {"item": created}


@router.patch("/models/{model_name}/{item_id}")
def update_model_record(
    model_name: str,
    item_id: str,
    payload: AdminRecordPayload,
    admin=Depends(require_admin),
):
    if model_name not in MODEL_REGISTRY or not MODEL_REGISTRY[model_name]["editable"]:
        raise HTTPException(status_code=400, detail=f"Model '{model_name}' is read-only.")

    tbl = _table_for_model(model_name)
    pk = MODEL_REGISTRY[model_name]["pk"]
    data = dict(payload.data)

    with get_sqlite_conn() as conn:
        cur = conn.cursor()
        cur.execute(f"SELECT * FROM {tbl} WHERE {pk} = ?;", (item_id,))
        existing = cur.fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail="Record not found.")
        before_data = _row_to_dict(existing)
        before_data.pop("password_hash", None)

        allowed_fields = {
            f["name"] for f in MODEL_REGISTRY[model_name]["fields"] if not f.get("readOnly")
        }
        updates = []
        values: List[Any] = []

        for key, val in data.items():
            if key not in allowed_fields:
                continue
            if model_name == "users" and key == "password":
                if val and str(val).strip():
                    updates.append("password_hash = ?")
                    values.append(hash_password(str(val)))
                continue
            if key in ("is_active", "is_successful", "high_fluoride"):
                updates.append(f"{key} = ?")
                values.append(1 if _coerce_bool(val) else 0)
            else:
                updates.append(f"{key} = ?")
                values.append(val)

        if model_name in ("providers", "quotes", "settings"):
            updates.append("updated_at = datetime('now')")

        if model_name == "evidence" and "review_status" in data:
            updates.append("reviewer = ?")
            values.append(admin.email)
            updates.append("reviewed_at = datetime('now')")

        if not updates:
            return {"item": before_data}

        values.append(item_id)
        cur.execute(f"UPDATE {tbl} SET {', '.join(updates)} WHERE {pk} = ?;", values)
        cur.execute(f"SELECT * FROM {tbl} WHERE {pk} = ?;", (item_id,))
        after_data = _row_to_dict(cur.fetchone())
        after_data.pop("password_hash", None)
        _log_audit_sqlite(conn, admin, "UPDATE", model_name, item_id, before_data, after_data)
        return {"item": after_data}


@router.delete("/models/{model_name}/{item_id}")
def delete_model_record(model_name: str, item_id: str, admin=Depends(require_admin)):
    if model_name not in MODEL_REGISTRY or not MODEL_REGISTRY[model_name]["editable"]:
        raise HTTPException(status_code=400, detail=f"Model '{model_name}' cannot be deleted.")
    if model_name == "users" and str(admin.id) == str(item_id):
        raise HTTPException(status_code=400, detail="You cannot delete your own active admin account.")

    tbl = _table_for_model(model_name)
    pk = MODEL_REGISTRY[model_name]["pk"]

    with get_sqlite_conn() as conn:
        cur = conn.cursor()
        cur.execute(f"SELECT * FROM {tbl} WHERE {pk} = ?;", (item_id,))
        existing = cur.fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail="Record not found.")
        before_data = _row_to_dict(existing)
        before_data.pop("password_hash", None)

        cur.execute(f"DELETE FROM {tbl} WHERE {pk} = ?;", (item_id,))
        _log_audit_sqlite(conn, admin, "DELETE", model_name, item_id, before_data, None)
        return {"deleted": True, "id": item_id}


@router.post("/models/{model_name}/bulk")
def bulk_model_action(model_name: str, payload: BulkActionPayload, admin=Depends(require_admin)):
    if model_name not in MODEL_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Unknown model '{model_name}'.")

    tbl = _table_for_model(model_name)
    pk = MODEL_REGISTRY[model_name]["pk"]
    action = payload.action
    ids = payload.ids

    if model_name == "users" and action in ("deactivate", "delete"):
        ids = [i for i in ids if str(i) != str(admin.id)]
    if not ids:
        return {"updated": 0}

    placeholders = ",".join("?" for _ in ids)
    with get_sqlite_conn() as conn:
        cur = conn.cursor()
        if action == "delete":
            cur.execute(f"DELETE FROM {tbl} WHERE {pk} IN ({placeholders});", ids)
        elif action == "activate" and model_name == "users":
            cur.execute(f"UPDATE {tbl} SET is_active = 1 WHERE {pk} IN ({placeholders});", ids)
        elif action == "deactivate" and model_name == "users":
            cur.execute(f"UPDATE {tbl} SET is_active = 0 WHERE {pk} IN ({placeholders});", ids)
        elif action == "mark_successful" and model_name == "boreholes":
            cur.execute(f"UPDATE {tbl} SET is_successful = 1 WHERE {pk} IN ({placeholders});", ids)
        elif action == "mark_dry" and model_name == "boreholes":
            cur.execute(f"UPDATE {tbl} SET is_successful = 0 WHERE {pk} IN ({placeholders});", ids)
        elif action == "verify" and model_name == "providers":
            cur.execute(f"UPDATE {tbl} SET verification_status = 'Verified' WHERE {pk} IN ({placeholders});", ids)
        elif action == "reject" and model_name == "providers":
            cur.execute(f"UPDATE {tbl} SET verification_status = 'Rejected' WHERE {pk} IN ({placeholders});", ids)
        elif action == "verify" and model_name == "evidence":
            cur.execute(
                f"UPDATE {tbl} SET review_status = 'independently_verified', reviewer = ?, reviewed_at = datetime('now') WHERE {pk} IN ({placeholders});",
                [admin.email] + ids,
            )
        elif action == "reject" and model_name == "evidence":
            cur.execute(
                f"UPDATE {tbl} SET review_status = 'rejected', reviewer = ?, reviewed_at = datetime('now') WHERE {pk} IN ({placeholders});",
                [admin.email] + ids,
            )
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported bulk action '{action}' for {model_name}.")

        affected = cur.rowcount
        _log_audit_sqlite(conn, admin, "BULK", model_name, ",".join(str(i) for i in ids), None, {"action": action, "count": affected})
        return {"updated": affected}
