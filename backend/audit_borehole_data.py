#!/usr/bin/env python3
"""Read-only quality and provenance audit for HydroAI PostGIS boreholes.

The audit never inserts, updates, deletes, or repairs records. It reports
coverage, missing provenance, invalid measurements, duplicate identifiers,
and geometry metadata so data issues can be addressed deliberately.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

import psycopg2
from psycopg2 import sql

try:
    from db_config import DB_DSN
except ImportError:
    DB_DSN = (
        os.getenv("HYDROAI_DB_DSN")
        or os.getenv("DATABASE_URL")
        or "dbname=hydroai user=postgres password=postgres host=localhost port=5432"
    )


def get_columns(cur: Any) -> set[str]:
    cur.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'boreholes'
        """
    )
    return {row[0] for row in cur.fetchall()}


def count_where(cur: Any, condition: str, params: tuple[Any, ...] = ()) -> int:
    cur.execute(
        sql.SQL("SELECT COUNT(*) FROM boreholes WHERE {}").format(
            sql.SQL(condition)
        ),
        params,
    )
    return int(cur.fetchone()[0])


def audit_database(dsn: str = DB_DSN) -> dict[str, Any]:
    report: dict[str, Any] = {
        "table": "boreholes",
        "read_only": True,
        "checks": {},
        "warnings": [],
    }

    with psycopg2.connect(dsn, connect_timeout=5) as conn:
        conn.set_session(readonly=True, autocommit=False)
        with conn.cursor() as cur:
            columns = get_columns(cur)
            if not columns:
                raise RuntimeError(
                    "The boreholes table was not found in the active database schema."
                )

            report["columns_found"] = sorted(columns)
            required = {"id", "geom"}
            missing_required = sorted(required - columns)
            if missing_required:
                raise RuntimeError(
                    "The boreholes table is missing required columns: "
                    + ", ".join(missing_required)
                )

            total = count_where(cur, "TRUE")
            report["checks"]["total_records"] = total

            optional_counts = {
                "known_outcomes": ("is_successful IS NOT NULL", "is_successful"),
                "unknown_outcomes": ("is_successful IS NULL", "is_successful"),
                "verified_outcomes": ("outcome_verified IS TRUE", "outcome_verified"),
                "unverified_outcomes": ("outcome_verified IS NOT TRUE", "outcome_verified"),
                "records_with_source_name": (
                    "NULLIF(BTRIM(source_name), '') IS NOT NULL", "source_name"
                ),
                "records_with_source_reference": (
                    "NULLIF(BTRIM(source_reference), '') IS NOT NULL",
                    "source_reference",
                ),
                "records_with_slope": ("slope_deg IS NOT NULL", "slope_deg"),
                "records_with_fault_distance": (
                    "nearest_fault_m IS NOT NULL", "nearest_fault_m"
                ),
                "records_with_yield": ("yield_m3_hr IS NOT NULL", "yield_m3_hr"),
                "records_with_total_depth": (
                    "total_depth_m IS NOT NULL", "total_depth_m"
                ),
                "records_with_water_level": (
                    "water_level_m IS NOT NULL", "water_level_m"
                ),
                "records_with_static_water_level": (
                    "static_water_level_m IS NOT NULL", "static_water_level_m"
                ),
                "records_with_ec": (
                    "electrical_conductivity_us_cm IS NOT NULL",
                    "electrical_conductivity_us_cm",
                ),
                "records_with_tds": (
                    "total_dissolved_solids_mg_l IS NOT NULL",
                    "total_dissolved_solids_mg_l",
                ),
                "records_with_lithology": (
                    "NULLIF(BTRIM(lithology_summary), '') IS NOT NULL",
                    "lithology_summary",
                ),
            }

            for label, (condition, needed_column) in optional_counts.items():
                if needed_column in columns:
                    report["checks"][label] = count_where(cur, condition)

            if "outcome_verified" in columns and "is_successful" in columns:
                report["checks"]["verified_but_unknown_outcome"] = count_where(
                    cur, "outcome_verified IS TRUE AND is_successful IS NULL"
                )

            if {"outcome_verified", "source_name", "source_reference"} <= columns:
                report["checks"]["verified_missing_provenance"] = count_where(
                    cur,
                    """
                    outcome_verified IS TRUE
                    AND (
                        NULLIF(BTRIM(source_name), '') IS NULL
                        OR NULLIF(BTRIM(source_reference), '') IS NULL
                    )
                    """,
                )

            if "geom" in columns:
                cur.execute(
                    """
                    SELECT
                        COUNT(*) FILTER (WHERE geom IS NULL),
                        COUNT(*) FILTER (WHERE geom IS NOT NULL),
                        COUNT(DISTINCT ST_SRID(geom::geometry))
                            FILTER (WHERE geom IS NOT NULL),
                        MIN(ST_SRID(geom::geometry))
                            FILTER (WHERE geom IS NOT NULL),
                        MAX(ST_SRID(geom::geometry))
                            FILTER (WHERE geom IS NOT NULL)
                    FROM boreholes
                    """
                )
                null_geom, present_geom, srid_count, srid_min, srid_max = cur.fetchone()
                report["checks"]["records_without_geometry"] = int(null_geom)
                report["checks"]["records_with_geometry"] = int(present_geom)
                report["checks"]["distinct_geometry_srids"] = int(srid_count or 0)
                report["checks"]["geometry_srid_min"] = srid_min
                report["checks"]["geometry_srid_max"] = srid_max

                if present_geom:
                    cur.execute(
                        """
                        SELECT COUNT(*)
                        FROM boreholes
                        WHERE geom IS NOT NULL
                          AND NOT ST_IsValid(geom::geometry)
                        """
                    )
                    report["checks"]["invalid_geometries"] = int(cur.fetchone()[0])

            if "site_code" in columns:
                cur.execute(
                    """
                    SELECT COUNT(*)
                    FROM (
                        SELECT LOWER(BTRIM(site_code))
                        FROM boreholes
                        WHERE NULLIF(BTRIM(site_code), '') IS NOT NULL
                        GROUP BY LOWER(BTRIM(site_code))
                        HAVING COUNT(*) > 1
                    ) duplicates
                    """
                )
                report["checks"]["duplicate_site_code_groups"] = int(cur.fetchone()[0])

            if "source_reference" in columns:
                cur.execute(
                    """
                    SELECT COUNT(*)
                    FROM (
                        SELECT BTRIM(source_reference)
                        FROM boreholes
                        WHERE NULLIF(BTRIM(source_reference), '') IS NOT NULL
                        GROUP BY BTRIM(source_reference)
                        HAVING COUNT(*) > 1
                    ) duplicates
                    """
                )
                report["checks"]["duplicate_source_reference_groups"] = int(
                    cur.fetchone()[0]
                )

            range_checks = {
                "invalid_latitudes": (
                    "latitude",
                    "latitude < -90 OR latitude > 90",
                ),
                "invalid_longitudes": (
                    "longitude",
                    "longitude < -180 OR longitude > 180",
                ),
                "invalid_slope_values": ("slope_deg", "slope_deg < 0 OR slope_deg > 90"),
                "negative_fault_distances": (
                    "nearest_fault_m",
                    "nearest_fault_m < 0",
                ),
                "negative_yields": ("yield_m3_hr", "yield_m3_hr < 0"),
                "negative_total_depths": ("total_depth_m", "total_depth_m < 0"),
                "negative_water_levels": ("water_level_m", "water_level_m < 0"),
            }
            for label, (column, condition) in range_checks.items():
                if column in columns:
                    report["checks"][label] = count_where(
                        cur, f"{column} IS NOT NULL AND ({condition})"
                    )

            if {"water_level_m", "total_depth_m"} <= columns:
                report["checks"]["water_level_exceeds_total_depth"] = count_where(
                    cur,
                    """
                    water_level_m IS NOT NULL AND total_depth_m IS NOT NULL
                    AND water_level_m > total_depth_m
                    """,
                )

            if {"static_water_level_m", "total_depth_m"} <= columns:
                report["checks"]["static_water_level_exceeds_total_depth"] = count_where(
                    cur,
                    """
                    static_water_level_m IS NOT NULL AND total_depth_m IS NOT NULL
                    AND static_water_level_m > total_depth_m
                    """,
                )

        conn.rollback()

    checks = report["checks"]
    if checks.get("total_records", 0) == 0:
        report["warnings"].append("No borehole records exist.")
    if checks.get("verified_outcomes", 0) == 0:
        report["warnings"].append(
            "No independently verified outcomes are currently available for model training."
        )
    if checks.get("verified_missing_provenance", 0):
        report["warnings"].append(
            "Some outcomes are marked verified but lack source name or reference."
        )
    if checks.get("invalid_geometries", 0):
        report["warnings"].append(
            "Invalid PostGIS geometries were found; review them before spatial analysis."
        )
    if checks.get("distinct_geometry_srids", 0) > 1:
        report["warnings"].append(
            "Multiple geometry SRIDs are present; normalize the coordinate reference system."
        )

    return report


def print_report(report: dict[str, Any], as_json: bool = False) -> None:
    if as_json:
        print(json.dumps(report, indent=2, default=str))
        return

    print("\nHYDROAI BOREHOLE DATA QUALITY AUDIT")
    print("=" * 42)
    print("Mode: READ ONLY — no database records were changed")
    print(f"Table: {report['table']}")
    print(f"Columns found: {len(report.get('columns_found', []))}")
    print("\nCHECKS")
    print("-" * 42)
    for key, value in report["checks"].items():
        print(f"{key.replace('_', ' ').title():38} {value}")

    if report["warnings"]:
        print("\nWARNINGS")
        print("-" * 42)
        for warning in report["warnings"]:
            print(f"- {warning}")
    else:
        print("\nNo audit warnings were raised.")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run a read-only data-quality audit on HydroAI borehole records."
    )
    parser.add_argument(
        "--json", action="store_true", help="Print machine-readable JSON."
    )
    parser.add_argument(
        "--dsn",
        default=DB_DSN,
        help="Optional PostgreSQL DSN. Defaults to HydroAI environment configuration.",
    )
    args = parser.parse_args()

    try:
        report = audit_database(args.dsn)
        print_report(report, as_json=args.json)
        return 0
    except Exception as exc:
        print(f"[HydroAI audit error] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
