import json
import os
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

import psycopg2
from psycopg2.extras import RealDictCursor
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from auth_api import get_current_user

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    os.getenv(
        "DATABASE_URL",
        "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
    ),
)

router = APIRouter(prefix="/quotes", tags=["Borehole Quote Requests"])

QuoteStatus = Literal["New", "Contacted", "Site Visited", "Quoted", "Declined"]
WaterUseType = Literal["Domestic", "Irrigation", "Commercial"]

ALLOWED_STATUS_TRANSITIONS: Dict[str, List[str]] = {
    "New": ["Contacted", "Site Visited", "Quoted", "Declined"],
    "Contacted": ["Site Visited", "Quoted", "Declined"],
    "Site Visited": ["Quoted", "Declined"],
    "Quoted": ["Declined"],
    "Declined": ["Contacted"],
}


class CurrentUser(BaseModel):
    id: int
    name: str
    email: str
    role: Literal["customer", "provider"]
    provider_id: Optional[str] = None


class QuoteRequestCreate(BaseModel):
    provider_id: str = Field(..., min_length=1, max_length=100)
    provider_name: str = Field(..., min_length=1, max_length=200)
    area_label: str = Field(..., min_length=1, max_length=250)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    parcel_id: Optional[str] = Field(default=None, max_length=120)
    target_depth_m: int = Field(..., gt=0, le=2000)
    water_use: WaterUseType = "Domestic"
    include_permits: bool = True
    rate_per_m_kes: int = Field(..., gt=0, le=500_000)
    site_notes: Optional[str] = Field(default=None, max_length=1000)
    site_snapshot: Dict[str, Any] = Field(default_factory=dict)


class QuoteStatusUpdate(BaseModel):
    status: QuoteStatus
    quoted_total_kes: Optional[int] = Field(default=None, ge=0)
    driller_notes: Optional[str] = Field(default=None, max_length=1000)


class QuoteRequestOut(BaseModel):
    id: UUID
    customer_id: int
    customer_name: str
    customer_email: str
    provider_id: str
    provider_name: str
    area_label: str
    latitude: float
    longitude: float
    parcel_id: Optional[str]
    target_depth_m: int
    water_use: str
    include_permits: bool
    rate_per_m_kes: int
    estimated_drilling_kes: int
    quoted_total_kes: Optional[int]
    site_notes: Optional[str]
    driller_notes: Optional[str]
    status: QuoteStatus
    created_at: str
    updated_at: str


def _serialize_row(row: dict) -> QuoteRequestOut:
    return QuoteRequestOut(
        id=row["id"],
        customer_id=row["customer_id"],
        customer_name=row["customer_name"],
        customer_email=row["customer_email"],
        provider_id=row["provider_id"],
        provider_name=row["provider_name"],
        area_label=row["area_label"],
        latitude=float(row["latitude"]),
        longitude=float(row["longitude"]),
        parcel_id=row["parcel_id"],
        target_depth_m=int(row["target_depth_m"]),
        water_use=row["water_use"],
        include_permits=bool(row["include_permits"]),
        rate_per_m_kes=int(row["rate_per_m_kes"]),
        estimated_drilling_kes=int(row["estimated_drilling_kes"]),
        quoted_total_kes=(
            int(row["quoted_total_kes"]) if row["quoted_total_kes"] is not None else None
        ),
        site_notes=row["site_notes"],
        driller_notes=row["driller_notes"],
        status=row["status"],
        created_at=row["created_at"].isoformat(),
        updated_at=row["updated_at"].isoformat(),
    )


@router.post("", response_model=QuoteRequestOut, status_code=status.HTTP_201_CREATED)
def create_quote_request(
    payload: QuoteRequestCreate,
    user: CurrentUser = Depends(get_current_user),
):
    if user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only customer accounts can submit borehole quote requests.",
        )

    estimated_drilling_kes = payload.target_depth_m * payload.rate_per_m_kes

    with psycopg2.connect(DB_DSN) as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO quote_requests (
                    customer_id, customer_name, customer_email,
                    provider_id, provider_name, area_label,
                    latitude, longitude, parcel_id,
                    target_depth_m, water_use, include_permits,
                    rate_per_m_kes, estimated_drilling_kes,
                    site_notes, site_snapshot, status
                )
                VALUES (
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s,
                    %s, %s::jsonb, 'New'
                )
                RETURNING *;
                """,
                (
                    str(user.id),
                    user.name,
                    user.email,
                    payload.provider_id,
                    payload.provider_name,
                    payload.area_label,
                    payload.latitude,
                    payload.longitude,
                    payload.parcel_id,
                    payload.target_depth_m,
                    payload.water_use,
                    payload.include_permits,
                    payload.rate_per_m_kes,
                    estimated_drilling_kes,
                    payload.site_notes,
                    json.dumps(payload.site_snapshot),
                ),
            )
            row = cur.fetchone()
        conn.commit()

    return _serialize_row(dict(row))


@router.get("", response_model=List[QuoteRequestOut])
def list_quote_requests(
    quote_status: Optional[QuoteStatus] = Query(default=None),
    provider_id: Optional[str] = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
):
    clauses = []
    params: List[Any] = []

    if user.role == "customer":
        clauses.append("customer_id = %s")
        params.append(str(user.id))
    elif user.role == "provider":
        effective_provider_id = user.provider_id
        if not effective_provider_id:
            return []

        if provider_id and provider_id != effective_provider_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view requests assigned to your provider profile.",
            )
        clauses.append("provider_id = %s")
        params.append(effective_provider_id)
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Unsupported role."
        )

    if quote_status:
        clauses.append("status = %s")
        params.append(quote_status)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    with psycopg2.connect(DB_DSN) as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT *
                FROM quote_requests
                {where_sql}
                ORDER BY created_at DESC;
                """,
                tuple(params),
            )
            rows = cur.fetchall()

    return [_serialize_row(dict(r)) for r in rows]


@router.patch("/{quote_id}/status", response_model=QuoteRequestOut)
def update_quote_status(
    quote_id: UUID,
    payload: QuoteStatusUpdate,
    user: CurrentUser = Depends(get_current_user),
):
    if user.role != "provider":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only drilling providers can update quote request status.",
        )

    if not user.provider_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This provider account is not yet linked to a drilling provider profile.",
        )

    with psycopg2.connect(DB_DSN) as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT * FROM quote_requests WHERE id = %s AND provider_id = %s;",
                (str(quote_id), user.provider_id),
            )
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND, detail="Quote not found."
                )

            current_status = existing["status"]
            if payload.status != current_status and payload.status not in ALLOWED_STATUS_TRANSITIONS.get(
                current_status, []
            ):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Invalid status transition from '{current_status}' to '{payload.status}'.",
                )

            cur.execute(
                """
                UPDATE quote_requests
                SET status = %s,
                    quoted_total_kes = COALESCE(%s, quoted_total_kes),
                    driller_notes = COALESCE(%s, driller_notes)
                WHERE id = %s
                RETURNING *;
                """,
                (
                    payload.status,
                    payload.quoted_total_kes,
                    payload.driller_notes,
                    str(quote_id),
                ),
            )
            updated = cur.fetchone()
        conn.commit()

    return _serialize_row(dict(updated))
