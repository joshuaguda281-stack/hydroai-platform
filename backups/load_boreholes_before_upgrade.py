
import argparse
import csv
import os
from datetime import datetime, timezone
from typing import Optional

import psycopg2

from db_config import DB_DSN


NULL_VALUES = {"", "na", "n/a", "null", "none", "-", "unknown"}


def parse_float(value: Optional[str]) -> Optional[float]:
    if value is None or str(value).strip().lower() in NULL_VALUES:
        return None

    number = float(value)

    if not (-float("inf") < number < float("inf")):
        raise ValueError(f"Invalid numeric value: {value}")

    return number


def parse_bool(value: Optional[str]) -> Optional[bool]:
    if value is None:
        return None

    value = str(value).strip().lower()

    if value in {"1", "true", "t", "yes", "y", "successful", "positive"}:
        return True

    if value in {"0", "false", "f", "no", "n", "failed", "negative"}:
        return False

    if value in NULL_VALUES:
        return None

    raise ValueError(f"Unrecognized boolean value: {value}")


def parse_datetime(value: Optional[str]):
    if value is None or str(value).strip().lower() in NULL_VALUES:
        return None

    parsed = datetime.fromisoformat(
        str(value).strip().replace("Z", "+00:00")
    )

    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)

    return parsed


def normalize_row(raw_row: dict) -> dict:
    return {
        (key or "").strip().lower(): (
            value.strip() if isinstance(value, str) else value
        )
        for key, value in raw_row.items()
    }


def prepare_record(row: dict, line_num: int) -> tuple:
    latitude = parse_float(row.get("latitude") or row.get("lat"))
    longitude = parse_float(
        row.get("longitude") or row.get("lon") or row.get("lng")
    )

    if latitude is None or longitude is None:
        raise ValueError("Missing latitude or longitude")

    if not -90 <= latitude <= 90:
        raise ValueError("Latitude out of range")

    if not -180 <= longitude <= 180:
        raise ValueError("Longitude out of range")

    depth = parse_float(row.get("total_depth_m") or row.get("depth_m"))
    yield_value = parse_float(row.get("yield_m3_hr") or row.get("yield"))

    slope = parse_float(row.get("slope_deg"))
    fault_distance = parse_float(row.get("nearest_fault_m"))

    water_level = parse_float(row.get("water_level_m"))
    static_water_level = parse_float(row.get("static_water_level_m"))
    ec = parse_float(row.get("electrical_conductivity_us_cm"))
    tds = parse_float(row.get("total_dissolved_solids_mg_l"))

    if depth is not None and not 0 < depth <= 2000:
        raise ValueError("Implausible borehole depth")

    if yield_value is not None and not 0 <= yield_value <= 1000:
        raise ValueError("Implausible borehole yield")

    if slope is not None and not 0 <= slope <= 90:
        raise ValueError("Slope must be between 0 and 90 degrees")

    if fault_distance is not None and fault_distance < 0:
        raise ValueError("Fault distance cannot be negative")

    for label, value in (
        ("water_level_m", water_level),
        ("static_water_level_m", static_water_level),
        ("electrical_conductivity_us_cm", ec),
        ("total_dissolved_solids_mg_l", tds),
    ):
        if value is not None and value < 0:
            raise ValueError(f"{label} cannot be negative")

    site_code = (
        row.get("site_code") or f"IMPORT-ROW-{line_num}"
    ).strip()[:80]

    area_name = row.get("area_name") or row.get("area") or None

    if area_name:
        area_name = area_name[:100]

    # Never infer the outcome from yield.
    is_successful = parse_bool(
        row.get("is_successful") or row.get("successful")
    )

    outcome_verified = parse_bool(row.get("outcome_verified"))
    outcome_verified = bool(outcome_verified) if outcome_verified is not None else False

    if is_successful is None:
        outcome_verified = False

    high_fluoride = parse_bool(
        row.get("high_fluoride") or row.get("fluoride_flag")
    )
    high_fluoride = (
        bool(high_fluoride) if high_fluoride is not None else False
    )

    source_name = (
        row.get("source_name") or "CSV import"
    ).strip()[:160]

    source_reference = row.get("source_reference") or None
    recorded_at = parse_datetime(row.get("recorded_at"))

    quality_status = (
        "verified" if outcome_verified else "unverified"
    )

    return (
        site_code,
        area_name,
        longitude,
        latitude,
        depth,
        yield_value,
        is_successful,
        high_fluoride,
        outcome_verified,
        source_name,
        source_reference,
        quality_status,
        water_level,
        static_water_level,
        ec,
        tds,
        slope,
        fault_distance,
        recorded_at,
    )


INSERT_SQL = """
    INSERT INTO boreholes (
        site_code,
        area_name,
        geom,
        total_depth_m,
        yield_m3_hr,
        is_successful,
        high_fluoride,
        outcome_verified,
        source_name,
        source_reference,
        data_quality_status,
        water_level_m,
        static_water_level_m,
        electrical_conductivity_us_cm,
        total_dissolved_solids_mg_l,
        slope_deg,
        nearest_fault_m,
        recorded_at
    )
    VALUES (
        %s,
        %s,
        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
        %s, %s, %s, %s, %s, %s, %s, %s,
        %s, %s, %s, %s, %s, %s, %s
    );
"""


def load_csv_to_postgis(csv_path: str, dsn: str = DB_DSN) -> None:
    if not os.path.isfile(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    records = []
    skipped = 0

    with open(csv_path, "r", encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)

        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")

        reader.fieldnames = [
            name.strip().lower() for name in reader.fieldnames
        ]

        for line_num, raw_row in enumerate(reader, start=2):
            try:
                record = prepare_record(
                    normalize_row(raw_row),
                    line_num,
                )
                records.append(record)

            except (ValueError, TypeError) as exc:
                skipped += 1
                print(f"[SKIP] CSV line {line_num}: {exc}")

    inserted = 0
    duplicates = 0

    with psycopg2.connect(dsn) as conn:
        with conn.cursor() as cur:
            for record in records:
                cur.execute(
                    """
                    SELECT 1
                    FROM boreholes
                    WHERE site_code = %s
                    LIMIT 1;
                    """,
                    (record[0],),
                )

                if cur.fetchone():
                    duplicates += 1
                    continue

                cur.execute(INSERT_SQL, record)
                inserted += 1

    print("\nBorehole import completed.")
    print(f"Inserted: {inserted}")
    print(f"Duplicates skipped: {duplicates}")
    print(f"Invalid rows skipped: {skipped}")
    print("Existing records were not deleted or overwritten.")


def main():
    parser = argparse.ArgumentParser(
        description="Import borehole CSV data into PostgreSQL/PostGIS."
    )

    parser.add_argument("csv_path")
    parser.add_argument("--dsn", default=DB_DSN)

    args = parser.parse_args()

    load_csv_to_postgis(args.csv_path, args.dsn)


if __name__ == "__main__":
    main()
