import argparse
import csv
import os
from typing import Optional

import psycopg2
from psycopg2.extras import execute_batch

DEFAULT_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
)


def parse_bool(value: Optional[str], default: bool = False) -> bool:
    if value is None:
        return default
    cleaned = str(value).strip().lower()
    if cleaned in {"1", "true", "t", "yes", "y", "successful", "positive"}:
        return True
    if cleaned in {"0", "false", "f", "no", "n", "dry", "failed", "negative"}:
        return False
    return default


def parse_float(value: Optional[str]) -> Optional[float]:
    if value is None:
        return None
    cleaned = str(value).strip()
    if not cleaned or cleaned.lower() in {"na", "n/a", "null", "none", "-"}:
        return None
    return float(cleaned)


def ensure_table_exists(cur) -> None:
    cur.execute("CREATE EXTENSION IF NOT EXISTS postgis;")
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS boreholes (
            id SERIAL PRIMARY KEY,
            site_code VARCHAR(80),
            area_name VARCHAR(100),
            geom GEOMETRY(Point, 4326) NOT NULL,
            total_depth_m NUMERIC(6, 2),
            yield_m3_hr NUMERIC(6, 2),
            is_successful BOOLEAN NOT NULL,
            high_fluoride BOOLEAN DEFAULT FALSE
        );
        """
    )
    cur.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_boreholes_geom
        ON boreholes USING GIST (geom);
        """
    )


def load_csv_to_postgis(csv_path: str, dsn: str, truncate: bool = False) -> None:
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    rows_to_insert = []
    skipped_rows = 0

    with open(csv_path, mode="r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")

        # Normalize column names to lowercase and strip whitespace
        reader.fieldnames = [col.strip().lower() for col in reader.fieldnames]

        for line_num, raw_row in enumerate(reader, start=2):
            row = {
                (k.strip().lower() if k else ""): (v.strip() if isinstance(v, str) else v)
                for k, v in raw_row.items()
            }

            try:
                lat = parse_float(row.get("latitude") or row.get("lat"))
                lon = parse_float(row.get("longitude") or row.get("lon") or row.get("lng"))

                if lat is None or lon is None:
                    raise ValueError("Missing latitude or longitude")
                if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
                    raise ValueError(f"Coordinates out of range: ({lat}, {lon})")

                site_code = (row.get("site_code") or f"BH-ROW-{line_num}")[:80]
                area_name = (row.get("area_name") or row.get("area") or None)
                if area_name:
                    area_name = area_name[:100]

                total_depth_m = parse_float(row.get("total_depth_m") or row.get("depth_m"))
                yield_m3_hr = parse_float(row.get("yield_m3_hr") or row.get("yield"))

                # If is_successful is omitted, infer from yield (> 0.5 m3/hr) when available
                raw_success = row.get("is_successful") or row.get("successful")
                if raw_success is not None and raw_success != "":
                    is_successful = parse_bool(raw_success, default=False)
                elif yield_m3_hr is not None:
                    is_successful = yield_m3_hr > 0.5
                else:
                    is_successful = False

                high_fluoride = parse_bool(
                    row.get("high_fluoride") or row.get("fluoride_flag"),
                    default=False,
                )

                # PostGIS Point(lon lat) in SRID 4326
                rows_to_insert.append(
                    (
                        site_code,
                        area_name,
                        lon,
                        lat,
                        total_depth_m,
                        yield_m3_hr,
                        is_successful,
                        high_fluoride,
                    )
                )
            except Exception as exc:
                skipped_rows += 1
                print(f"[SKIP] Line {line_num}: {exc}")

    insert_sql = """
        INSERT INTO boreholes (
            site_code,
            area_name,
            geom,
            total_depth_m,
            yield_m3_hr,
            is_successful,
            high_fluoride
        )
        VALUES (
            %s,
            %s,
            ST_SetSRID(ST_MakePoint(%s, %s), 4326),
            %s,
            %s,
            %s,
            %s
        );
    """

    with psycopg2.connect(dsn) as conn:
        with conn.cursor() as cur:
            ensure_table_exists(cur)
            if truncate:
                cur.execute("TRUNCATE TABLE boreholes RESTART IDENTITY;")
            if rows_to_insert:
                execute_batch(cur, insert_sql, rows_to_insert, page_size=250)

    print(f"Inserted {len(rows_to_insert)} borehole records into PostGIS.")
    if skipped_rows:
        print(f"Skipped {skipped_rows} invalid row(s).")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Load borehole CSV records into PostgreSQL/PostGIS."
    )
    parser.add_argument("csv_path", help="Path to the input borehole CSV file")
    parser.add_argument(
        "--dsn",
        default=DEFAULT_DSN,
        help="PostgreSQL connection string (defaults to HYDROAI_DB_DSN or local postgres)",
    )
    parser.add_argument(
        "--truncate",
        action="store_true",
        help="Clear existing boreholes rows before inserting",
    )
    args = parser.parse_args()
    load_csv_to_postgis(args.csv_path, args.dsn, truncate=args.truncate)


if __name__ == "__main__":
    main()