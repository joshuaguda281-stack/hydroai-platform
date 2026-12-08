"""
HydroAI borehole evidence registry API.

Write operations require HYDROAI_EVIDENCE_API_KEY and the
X-Evidence-API-Key request header. Reads are available through the API.
This module never changes boreholes.outcome_verified or borehole measurements.
"""

from __future__ import annotations

import hmac
import logging
import os
from datetime import date, datetime, timezone
from typing import Literal, Optional

import psycopg2
from fastapi import APIRouter, Depends, Header, HTTPException, status
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

try:
    from db_config import DB_DSN
except ImportError:
    DB_DSN = (
        os.getenv("HYDROAI_DB_DSN")
        or os.getenv("DATABASE_URL")
        or "dbname=hydroai user=postgres password=postgres host=localhost port=5432"
    )

logger = logging.getLogger("hydroai.evidence")

router = APIRouter(tags=["Borehole Evidence"])

SourceType = Literal[
    "wra_record",
    "completion_report",
    "pumping_test",
    "hydrogeological_survey",
    "government_dataset",
    "academic_publication",
    "contractor_record",
    "other",
]
ReviewStatus = Literal[
    "unreviewed",
    "source_supported",
    "independently_verified",
    "rejected",
]


class EvidenceCreate(BaseModel):
    source_type: SourceType
    source_name: str = Field(min_length=1, max_length=255)
    source_reference: str = Field(min_length=1)
    source_document_title: Optional[str] = None
    source_date: Optional[date] = None

    reported_outcome: Optional[bool] = None
    reported_total_depth_m: Optional[float] = Field(default=None, ge=0)
    reported_yield_m3_hr: Optional[float] = Field(default=None, ge=0)
    reported_water_level_m: Optional[float] = Field(default=None, ge=0)
    reported_static_water_level_m: Optional[float] = Field(default=None, ge=0)
    reported_ec_us_cm: Optional[float] = Field(default=None, ge=0)
    reported_tds_mg_l: Optional[float] = Field(default=None, ge=0)

    supports_outcome: bool = False
    supports_depth: bool = False
    supports_yield: bool = False
    supports_water_level: bool = False
    supports_water_quality: bool = False
    supports_location: bool = False


class EvidenceReview(BaseModel):
    review_status: ReviewStatus
    reviewer: Optional[str] = Field(default=None, max_length=255)
    review_notes: Optional[str] = None


def require_evidence_api_key(
    x_evidence_api_key: Optional[str] = Header(default=None, alias="X-Evidence-API-Key"),
) -> None:
    configured_key = os.getenv("HYDROAI_EVIDENCE_API_KEY", "").strip()
    if not configured_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Evidence write operations are disabled. Configure "
                "HYDROAI_EVIDENCE_API_KEY in the backend environment."
            ),
        )
    if not x_evidence_api_key or not hmac.compare_digest(
        x_evidence_api_key, configured_key
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A valid X-Evidence-API-Key header is required.",
        )


def get_connection():
    try:
        return psycopg2.connect(DB_DSN, connect_timeout=5)
    except psycopg2.Error:
        logger.exception("Could not connect to the HydroAI database")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="HydroAI database is currently unavailable.",
        )


@router.get("/api/boreholes/{borehole_id}/evidence")
def list_borehole_evidence(borehole_id: int):
    """List all evidence entries attached to one borehole."""
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT id FROM boreholes WHERE id = %s", (borehole_id,))
            if cur.fetchone() is None:
                raise HTTPException(status_code=404, detail="Borehole not found.")

            cur.execute(
                """
                SELECT *
                FROM borehole_evidence
                WHERE borehole_id = %s
                ORDER BY created_at DESC, id DESC
                """,
                (borehole_id,),
            )
            rows = cur.fetchall()
    return {"borehole_id": borehole_id, "count": len(rows), "evidence": rows}


@router.get("/api/evidence/summary")
def evidence_summary():
    """Return aggregate evidence counts without changing any records."""
    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_evidence,
                    COUNT(DISTINCT borehole_id) AS boreholes_with_evidence,
                    COUNT(*) FILTER (WHERE review_status = 'unreviewed') AS unreviewed,
                    COUNT(*) FILTER (WHERE review_status = 'source_supported') AS source_supported,
                    COUNT(*) FILTER (WHERE review_status = 'independently_verified') AS independently_verified,
                    COUNT(*) FILTER (WHERE review_status = 'rejected') AS rejected
                FROM borehole_evidence
                """
            )
            summary = cur.fetchone()
    return {"evidence_registry": summary}


@router.post(
    "/api/boreholes/{borehole_id}/evidence",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_evidence_api_key)],
)
def create_borehole_evidence(borehole_id: int, payload: EvidenceCreate):
    """Attach a source record to a borehole. New entries always start unreviewed."""
    source_name = payload.source_name.strip()
    source_reference = payload.source_reference.strip()
    if not source_name or not source_reference:
        raise HTTPException(
            status_code=422,
            detail="source_name and source_reference must not be blank.",
        )

    values = payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()
    values["source_name"] = source_name
    values["source_reference"] = source_reference

    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO borehole_evidence (
                    borehole_id, source_type, source_name, source_reference,
                    source_document_title, source_date,
                    reported_outcome, reported_total_depth_m, reported_yield_m3_hr,
                    reported_water_level_m, reported_static_water_level_m,
                    reported_ec_us_cm, reported_tds_mg_l,
                    supports_outcome, supports_depth, supports_yield,
                    supports_water_level, supports_water_quality, supports_location,
                    review_status
                )
                VALUES (
                    %(borehole_id)s, %(source_type)s, %(source_name)s, %(source_reference)s,
                    %(source_document_title)s, %(source_date)s,
                    %(reported_outcome)s, %(reported_total_depth_m)s, %(reported_yield_m3_hr)s,
                    %(reported_water_level_m)s, %(reported_static_water_level_m)s,
                    %(reported_ec_us_cm)s, %(reported_tds_mg_l)s,
                    %(supports_outcome)s, %(supports_depth)s, %(supports_yield)s,
                    %(supports_water_level)s, %(supports_water_quality)s, %(supports_location)s,
                    'unreviewed'
                )
                RETURNING *
                """,
                {"borehole_id": borehole_id, **values},
            )
            created = cur.fetchone()

    return {"message": "Evidence entry created as unreviewed.", "evidence": created}


@router.patch(
    "/api/evidence/{evidence_id}/review",
    dependencies=[Depends(require_evidence_api_key)],
)
def review_borehole_evidence(evidence_id: int, payload: EvidenceReview):
    """
    Change the review state of an evidence entry.

    Independently verified entries require a named reviewer and receive a
    server-generated reviewed_at timestamp. This does not verify the borehole
    outcome itself or update the boreholes table.
    """
    reviewer = (payload.reviewer or "").strip() or None
    if payload.review_status == "independently_verified" and not reviewer:
        raise HTTPException(
            status_code=422,
            detail="A named reviewer is required for independently_verified evidence.",
        )

    reviewed_at = (
        datetime.now(timezone.utc)
        if payload.review_status != "unreviewed" and reviewer
        else None
    )

    with get_connection() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE borehole_evidence
                SET review_status = %s,
                    reviewer = %s,
                    reviewed_at = %s,
                    review_notes = %s
                WHERE id = %s
                RETURNING *
                """,
                (
                    payload.review_status,
                    reviewer,
                    reviewed_at,
                    payload.review_notes,
                    evidence_id,
                ),
            )
            updated = cur.fetchone()
            if updated is None:
                raise HTTPException(status_code=404, detail="Evidence entry not found.")

    return {
        "message": "Evidence review status updated.",
        "warning": (
            "This changes only the evidence entry. It does not change "
            "boreholes.outcome_verified or any borehole measurement."
        ),
        "evidence": updated,
    }
