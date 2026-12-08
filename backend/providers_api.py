import os

import psycopg2
from psycopg2.extras import RealDictCursor
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth_api import get_current_user

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    os.getenv(
        "DATABASE_URL",
        "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
    ),
)

router = APIRouter(prefix="/providers", tags=["Provider Profiles"])


class ProviderProfileCreate(BaseModel):
    business_name: str = Field(min_length=2, max_length=200)
    contact_phone: str = Field(min_length=7, max_length=30)
    county: str = Field(min_length=2, max_length=100)
    service_areas: list[str] = Field(min_length=1, max_length=30)
    services: list[str] = Field(min_length=1, max_length=30)
    rigs_and_equipment: str = Field(default="", max_length=1000)
    wra_licence_number: str | None = Field(default=None, max_length=100)
    nca_registration_number: str | None = Field(default=None, max_length=100)


def _clean_list(values: list[str]) -> list[str]:
    cleaned = list(dict.fromkeys(
        value.strip() for value in values if value.strip()
    ))
    if not cleaned:
        raise HTTPException(
            status_code=422,
            detail="Provide at least one service area and one service.",
        )
    return cleaned


def _serialize_profile(row: dict) -> dict:
    return {
        "id": str(row["id"]),
        "user_id": row["user_id"],
        "business_name": row["business_name"],
        "contact_phone": row["contact_phone"],
        "county": row["county"],
        "service_areas": row["service_areas"] or [],
        "services": row["services"] or [],
        "rigs_and_equipment": row["rigs_and_equipment"],
        "wra_licence_number": row["wra_licence_number"],
        "nca_registration_number": row["nca_registration_number"],
        "verification_status": row["verification_status"],
        "availability_status": row["availability_status"],
        "created_at": row["created_at"].isoformat(),
        "updated_at": row["updated_at"].isoformat(),
    }


@router.get("/me")
def get_my_provider_profile(user=Depends(get_current_user)):
    if user.role != "provider":
        raise HTTPException(
            status_code=403,
            detail="Only drilling provider accounts can access provider profiles.",
        )

    try:
        with psycopg2.connect(DB_DSN, connect_timeout=3) as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(
                    """
                    SELECT *
                    FROM provider_profiles
                    WHERE user_id = %s;
                    """,
                    (user.id,),
                )
                row = cursor.fetchone()
    except psycopg2.Error as exc:
        raise HTTPException(
            status_code=503,
            detail="Provider profile storage is unavailable.",
        ) from exc

    return {"profile": _serialize_profile(row) if row else None}


@router.post("/profile", status_code=201)
def create_provider_profile(
    payload: ProviderProfileCreate,
    user=Depends(get_current_user),
):
    if user.role != "provider":
        raise HTTPException(
            status_code=403,
            detail="Only drilling provider accounts can create provider profiles.",
        )

    business_name = payload.business_name.strip()
    contact_phone = payload.contact_phone.strip()
    county = payload.county.strip()

    if not business_name or not contact_phone or not county:
        raise HTTPException(
            status_code=422,
            detail="Business name, phone number and county are required.",
        )

    service_areas = _clean_list(payload.service_areas)
    services = _clean_list(payload.services)

    try:
        with psycopg2.connect(DB_DSN, connect_timeout=3) as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(
                    """
                    INSERT INTO provider_profiles (
                        user_id,
                        business_name,
                        contact_phone,
                        county,
                        service_areas,
                        services,
                        rigs_and_equipment,
                        wra_licence_number,
                        nca_registration_number
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING *;
                    """,
                    (
                        user.id,
                        business_name,
                        contact_phone,
                        county,
                        service_areas,
                        services,
                        payload.rigs_and_equipment.strip(),
                        payload.wra_licence_number.strip()
                        if payload.wra_licence_number else None,
                        payload.nca_registration_number.strip()
                        if payload.nca_registration_number else None,
                    ),
                )
                row = cursor.fetchone()

    except psycopg2.errors.UniqueViolation as exc:
        raise HTTPException(
            status_code=409,
            detail="This account already has a provider profile.",
        ) from exc
    except psycopg2.Error as exc:
        raise HTTPException(
            status_code=503,
            detail="Could not save the provider profile.",
        ) from exc

    return {
        "message": "Provider profile created. It is pending verification.",
        "profile": _serialize_profile(row),
    }
