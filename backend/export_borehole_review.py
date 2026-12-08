#!/usr/bin/env python3
"""Read-only export of HydroAI borehole records for manual provenance review."""

from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path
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

FIELDS = [
    "id", "site_code", "legacy_code", "area_name", "longitude", "latitude",
    "is_successful", "outcome_verified", "total_depth_m", "yield_m3_hr",
    "water_level_m", "static_water_level_m", "electrical_conductivity_us_cm",
    "total_dissolved_solids_mg_l", "high_fluoride", "lithology_summary",
    "recorded_at", "source_name", "source_reference", "data_quality_status",
    "reviewed_outcome", "reviewed_source_name", "reviewed_source_reference",
    "reviewer", "review_date", "review_notes",
]

OPTIONAL_COLUMNS = {
    "site_code": "site_code",
    "legacy_code": "code",
    "area_name": "area_name",
    "is_successful": "is_successful",
    "outcome_verified": "outcome_verified",
    "total_depth_m": "total_depth_m",
    "yield_m3_hr": "yield_m3_hr",
    "water_level_m": "water_level_m",
    "static_water_level_m": "static_water_level_m",
    "electrical_conductivity_us_cm": "electrical_conductivity_us_cm",
    "total_dissolved_solids_mg_l": "total_dissolved_solids_mg_l",
    "high_fluoride": "high_fluoride",
    "lithology_summary": "lithology_summary",
    "recorded_at": "recorded_at",
    "source_name": "source_name",
    "source_reference": "source_reference",
    "data_quality_status": "data_quality_status",
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Export borehole records to a manual review CSV (read-only)."
    )
    parser.add_argument(
        "--output",
        default="../data/borehole_review.csv",
        help="Output CSV path (default: ../data/borehole_review.csv)",
    )
    return parser.parse_args()


def get_columns(cur) -> set[str]:
    cur.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'boreholes'
        """
    )
    return {row[0] for row in cur.fetchall()}


def make_select(columns: set[str]):
    if not {"id", "geom"}.issubset(columns):
        raise RuntimeError("boreholes must contain both 'id' and PostGIS 'geom' columns")

    expressions = [
        sql.SQL("{} AS {}").format(sql.Identifier("id"), sql.Identifier("id")),
        sql.SQL("ST_X(ST_Transform(geom, 4326)) AS longitude"),
        sql.SQL("ST_Y(ST_Transform(geom, 4326)) AS latitude"),
    ]

    for output_name, source_column in OPTIONAL_COLUMNS.items():
        expression = (
            sql.Identifier(source_column)
            if source_column in columns
            else sql.SQL("NULL")
        )
        expressions.append(
            sql.SQL("{} AS {}").format(expression, sql.Identifier(output_name))
        )

    return sql.SQL("SELECT {} FROM boreholes ORDER BY id").format(
        sql.SQL(", ").join(expressions)
    )


def normalize(value: Any) -> Any:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def main() -> int:
    args = parse_args()
    output = Path(args.output).expanduser()
    if not output.is_absolute():
        output = (Path.cwd() / output).resolve()

    try:
        with psycopg2.connect(DB_DSN) as conn:
            conn.set_session(readonly=True, autocommit=False)
            with conn.cursor() as cur:
                columns = get_columns(cur)
                query = make_select(columns)
                cur.execute(query)
                column_names = [item.name for item in cur.description]
                rows = cur.fetchall()
            conn.rollback()

        output.parent.mkdir(parents=True, exist_ok=True)
        manual_fields = FIELDS[20:]

        with output.open("w", newline="", encoding="utf-8-sig") as handle:
            writer = csv.DictWriter(handle, fieldnames=FIELDS)
            writer.writeheader()
            for row in rows:
                source = dict(zip(column_names, row))
                record = {field: normalize(source.get(field)) for field in FIELDS[:20]}
                record.update({field: "" for field in manual_fields})
                writer.writerow(record)

        print("HYDROAI BOREHOLE REVIEW EXPORT")
        print("==============================")
        print("Mode: READ ONLY — no database records were changed")
        print(f"Records exported: {len(rows)}")
        print(f"Output: {output}")
        print()
        print("The six review columns are intentionally blank.")
        print("Do not mark an outcome verified without independent evidence.")
        print("This script exports data only; it does not import CSV edits.")
        return 0

    except Exception as exc:
        print(f"Export failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
