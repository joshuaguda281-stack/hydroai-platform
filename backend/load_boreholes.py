#!/usr/bin/env python3
"""Safely import borehole observations from CSV into HydroAI/PostGIS.

The importer is additive: it never truncates or updates existing borehole rows.
Rows with invalid values are skipped and reported. Unknown outcomes remain NULL.
"""

from __future__ import annotations

import argparse
import csv
import math
import os
import sys
from datetime import datetime, timezone
from typing import Any, Optional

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

ALIASES = {
    "latitude": ("latitude", "lat"),
    "longitude": ("longitude", "lon", "lng", "long"),
    "site_code": ("site_code", "code", "borehole_id", "well_id"),
    "area_name": ("area_name", "area", "location", "locality"),
    "total_depth_m": ("total_depth_m", "depth_m", "total_depth", "depth"),
    "yield_m3_hr": ("yield_m3_hr", "yield", "yield_m3h", "discharge_m3_hr"),
    "is_successful": ("is_successful", "successful", "success", "outcome"),
    "high_fluoride": ("high_fluoride", "fluoride_flag", "high_fluoride_flag"),
    "outcome_verified": ("outcome_verified", "verified", "is_verified"),
    "source_name": ("source_name", "source", "data_source"),
    "source_reference": ("source_reference", "source_ref", "reference", "record_url"),
    "water_level_m": ("water_level_m", "water_level", "depth_to_water_m"),
    "static_water_level_m": ("static_water_level_m", "static_water_level", "swl_m"),
    "electrical_conductivity_us_cm": ("electrical_conductivity_us_cm", "ec_us_cm", "ec"),
    "total_dissolved_solids_mg_l": ("total_dissolved_solids_mg_l", "tds_mg_l", "tds"),
    "slope_deg": ("slope_deg", "slope", "slope_degrees"),
    "nearest_fault_m": ("nearest_fault_m", "fault_distance_m", "distance_to_fault_m"),
    "recorded_at": ("recorded_at", "date_recorded", "observation_date"),
    "lithology_summary": ("lithology_summary", "lithology", "geology_summary", "rock_description"),
}

TRUE_VALUES = {"1", "true", "t", "yes", "y", "successful", "success"}
FALSE_VALUES = {"0", "false", "f", "no", "n", "unsuccessful", "failed", "failure"}
NULL_VALUES = {"", "na", "n/a", "null", "none", "unknown", "not recorded", "-"}


def normalize_row(row: dict[str, Any]) -> dict[str, str]:
    normalized = {
        str(key).strip().lower().replace(" ", "_"): ("" if value is None else str(value).strip())
        for key, value in row.items()
        if key is not None
    }
    result: dict[str, str] = {}
    for target, names in ALIASES.items():
        for name in names:
            value = normalized.get(name)
            if value is not None:
                result[target] = value
                break
    return result


def is_blank(value: Optional[str]) -> bool:
    return value is None or value.strip().lower() in NULL_VALUES


def parse_float(value: Optional[str], field: str, *, minimum: Optional[float] = None,
                maximum: Optional[float] = None) -> Optional[float]:
    if is_blank(value):
        return None
    try:
        number = float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        raise ValueError(f"{field}: expected a number, received {value!r}")
    if not math.isfinite(number):
        raise ValueError(f"{field}: value must be finite")
    if minimum is not None and number < minimum:
        raise ValueError(f"{field}: must be at least {minimum}")
    if maximum is not None and number > maximum:
        raise ValueError(f"{field}: must be at most {maximum}")
    return number


def parse_bool(value: Optional[str], field: str, *, default: Optional[bool] = None) -> Optional[bool]:
    if is_blank(value):
        return default
    token = str(value).strip().lower()
    if token in TRUE_VALUES:
        return True
    if token in FALSE_VALUES:
        return False
    raise ValueError(f"{field}: expected true/false, yes/no, 1/0 or blank; received {value!r}")


def parse_datetime(value: Optional[str]) -> Optional[datetime]:
    if is_blank(value):
        return None
    raw = str(value).strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        raise ValueError(f"recorded_at: expected ISO date/time, received {value!r}")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def parse_record(row: dict[str, str], row_number: int) -> dict[str, Any]:
    latitude = parse_float(row.get("latitude"), "latitude", minimum=-90, maximum=90)
    longitude = parse_float(row.get("longitude"), "longitude", minimum=-180, maximum=180)
    if latitude is None or longitude is None:
        raise ValueError("latitude and longitude are required")

    site_code = row.get("site_code", "").strip() or None
    source_reference = row.get("source_reference", "").strip() or None
    if site_code:
        site_code = site_code[:120]

    successful = parse_bool(row.get("is_successful"), "is_successful", default=None)
    verified = parse_bool(row.get("outcome_verified"), "outcome_verified", default=False)
    source_name = row.get("source_name", "").strip() or None
    if verified and successful is None:
        raise ValueError("outcome_verified cannot be true when is_successful is unknown")
    if verified and (not source_name or not source_reference):
        raise ValueError("verified outcomes require both source_name and source_reference")

    depth = parse_float(row.get("total_depth_m"), "total_depth_m", minimum=0, maximum=2000)
    yield_rate = parse_float(row.get("yield_m3_hr"), "yield_m3_hr", minimum=0, maximum=1000)
    water_level = parse_float(row.get("water_level_m"), "water_level_m", minimum=0, maximum=2000)
    static_level = parse_float(row.get("static_water_level_m"), "static_water_level_m", minimum=0, maximum=2000)
    ec = parse_float(row.get("electrical_conductivity_us_cm"), "electrical_conductivity_us_cm", minimum=0, maximum=200000)
    tds = parse_float(row.get("total_dissolved_solids_mg_l"), "total_dissolved_solids_mg_l", minimum=0, maximum=200000)
    slope = parse_float(row.get("slope_deg"), "slope_deg", minimum=0, maximum=90)
    fault_distance = parse_float(row.get("nearest_fault_m"), "nearest_fault_m", minimum=0, maximum=10000000)
    fluoride = parse_bool(row.get("high_fluoride"), "high_fluoride", default=None)

    if water_level is not None and depth is not None and water_level > depth:
        raise ValueError("water_level_m cannot exceed total_depth_m")
    if static_level is not None and depth is not None and static_level > depth:
        raise ValueError("static_water_level_m cannot exceed total_depth_m")

    return {
        "row_number": row_number,
        "latitude": latitude,
        "longitude": longitude,
        "site_code": site_code,
        "area_name": row.get("area_name", "").strip() or None,
        "total_depth_m": depth,
        "yield_m3_hr": yield_rate,
        "is_successful": successful,
        "high_fluoride": fluoride,
        "outcome_verified": bool(verified),
        "source_name": source_name,
        "source_reference": source_reference,
        "water_level_m": water_level,
        "static_water_level_m": static_level,
        "electrical_conductivity_us_cm": ec,
        "total_dissolved_solids_mg_l": tds,
        "slope_deg": slope,
        "nearest_fault_m": fault_distance,
        "recorded_at": parse_datetime(row.get("recorded_at")),
        "lithology_summary": row.get("lithology_summary", "").strip() or None,
    }


def get_borehole_columns(cur) -> set[str]:
    cur.execute(
        """SELECT column_name FROM information_schema.columns
           WHERE table_schema = current_schema() AND table_name = 'boreholes'"""
    )
    columns = {record[0] for record in cur.fetchall()}
    required = {"geom", "is_successful"}
    missing = required - columns
    if missing:
        raise RuntimeError(
            "The boreholes table is missing required columns: " + ", ".join(sorted(missing))
        )
    return columns


def already_exists(cur, record: dict[str, Any], columns: set[str]) -> bool:
    site_code = record["site_code"]
    source_reference = record["source_reference"]
    if site_code:
        checks = []
        params: list[Any] = []
        if "site_code" in columns:
            checks.append("site_code = %s")
            params.append(site_code)
        if "code" in columns:
            checks.append("code = %s")
            params.append(site_code)
        if checks:
            cur.execute(
                "SELECT 1 FROM boreholes WHERE " + " OR ".join(checks) + " LIMIT 1",
                tuple(params),
            )
            if cur.fetchone():
                return True
    if source_reference and "source_reference" in columns:
        cur.execute(
            "SELECT 1 FROM boreholes WHERE source_reference = %s LIMIT 1",
            (source_reference,),
        )
        if cur.fetchone():
            return True
    return False


def insert_record(cur, record: dict[str, Any], columns: set[str]) -> None:
    values: dict[str, Any] = {
        "site_code": record["site_code"],
        "code": record["site_code"],
        "area_name": record["area_name"],
        "total_depth_m": record["total_depth_m"],
        "yield_m3_hr": record["yield_m3_hr"],
        "is_successful": record["is_successful"],
        "high_fluoride": record["high_fluoride"],
        "outcome_verified": record["outcome_verified"],
        "source_name": record["source_name"],
        "source_reference": record["source_reference"],
        "water_level_m": record["water_level_m"],
        "static_water_level_m": record["static_water_level_m"],
        "electrical_conductivity_us_cm": record["electrical_conductivity_us_cm"],
        "total_dissolved_solids_mg_l": record["total_dissolved_solids_mg_l"],
        "slope_deg": record["slope_deg"],
        "nearest_fault_m": record["nearest_fault_m"],
        "recorded_at": record["recorded_at"],
        "lithology_summary": record["lithology_summary"],
        "data_quality_status": "verified" if record["outcome_verified"] else "unverified",
    }
    insert_columns: list[str] = []
    expressions = []
    params: list[Any] = []

    # Geometry is created in WGS84; CSV coordinates are longitude/latitude.
    insert_columns.append("geom")
    expressions.append("ST_SetSRID(ST_MakePoint(%s, %s), 4326)")
    params.extend([record["longitude"], record["latitude"]])

    for column, value in values.items():
        if column in columns:
            insert_columns.append(column)
            expressions.append("%s")
            params.append(value)

    if "imported_at" in columns:
        insert_columns.append("imported_at")
        expressions.append("CURRENT_TIMESTAMP")

    statement = sql.SQL("INSERT INTO boreholes ({}) VALUES ({})").format(
        sql.SQL(", ").join(map(sql.Identifier, insert_columns)),
        sql.SQL(", ").join(sql.SQL(item) for item in expressions),
    )
    cur.execute(statement, tuple(params))


def import_csv(csv_path: str, dsn: str = DB_DSN) -> dict[str, int]:
    if not os.path.isfile(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    counts = {"read": 0, "inserted": 0, "duplicates": 0, "invalid": 0}
    with open(csv_path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not reader.fieldnames:
            raise ValueError("CSV is empty or has no header row")
        with psycopg2.connect(dsn, connect_timeout=5) as conn:
            with conn.cursor() as cur:
                columns = get_borehole_columns(cur)
                for row_number, raw_row in enumerate(reader, start=2):
                    counts["read"] += 1
                    cur.execute("SAVEPOINT hydroai_import_row")
                    try:
                        record = parse_record(normalize_row(raw_row), row_number)
                        if already_exists(cur, record, columns):
                            counts["duplicates"] += 1
                            print(f"[SKIP duplicate] CSV row {row_number}: {record['site_code'] or record['source_reference']}")
                            cur.execute("RELEASE SAVEPOINT hydroai_import_row")
                            continue
                        insert_record(cur, record, columns)
                        counts["inserted"] += 1
                        cur.execute("RELEASE SAVEPOINT hydroai_import_row")
                    except (ValueError, psycopg2.Error) as exc:
                        cur.execute("ROLLBACK TO SAVEPOINT hydroai_import_row")
                        cur.execute("RELEASE SAVEPOINT hydroai_import_row")
                        counts["invalid"] += 1
                        print(f"[SKIP invalid] CSV row {row_number}: {exc}", file=sys.stderr)
            # Successful inserts are committed together when the context exits.
    return counts


def main() -> int:
    parser = argparse.ArgumentParser(description="Safely import HydroAI borehole observations from CSV.")
    parser.add_argument("csv_file", help="Path to the borehole CSV file")
    parser.add_argument("--dsn", default=DB_DSN, help="PostgreSQL DSN (defaults to HYDROAI_DB_DSN/DATABASE_URL)")
    args = parser.parse_args()
    try:
        counts = import_csv(args.csv_file, args.dsn)
    except Exception as exc:
        print(f"Import failed: {exc}", file=sys.stderr)
        return 1
    print("\nHydroAI borehole import summary")
    print(f"Rows read:      {counts['read']}")
    print(f"Inserted:       {counts['inserted']}")
    print(f"Duplicates:     {counts['duplicates']}")
    print(f"Invalid:        {counts['invalid']}")
    print("Existing rows were not updated or deleted.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
