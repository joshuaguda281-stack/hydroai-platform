import os
import psycopg2

DB_DSN = os.getenv(
    "HYDROAI_DB_DSN",
    "dbname=hydroai user=postgres password=postgres host=localhost port=5432",
)

DDL_SQL = """
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS water_bodies (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    water_type TEXT NOT NULL DEFAULT 'Water Body',
    geom geometry(MultiPolygon, 4326) NOT NULL
);

ALTER TABLE water_bodies
    ADD COLUMN IF NOT EXISTS water_type TEXT NOT NULL DEFAULT 'Water Body';

CREATE UNIQUE INDEX IF NOT EXISTS uq_water_bodies_name
    ON water_bodies (name);

CREATE INDEX IF NOT EXISTS idx_water_bodies_geom
    ON water_bodies USING GIST (geom);

CREATE TABLE IF NOT EXISTS fault_lines (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    fault_type TEXT NOT NULL DEFAULT 'Normal / Rift Fault',
    geom geometry(LineString, 4326) NOT NULL
);

ALTER TABLE fault_lines
    ADD COLUMN IF NOT EXISTS fault_type TEXT NOT NULL DEFAULT 'Normal / Rift Fault';

CREATE UNIQUE INDEX IF NOT EXISTS uq_fault_lines_name
    ON fault_lines (name);

CREATE INDEX IF NOT EXISTS idx_fault_lines_geom
    ON fault_lines USING GIST (geom);

CREATE TABLE IF NOT EXISTS boreholes (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL,
    total_depth_m DOUBLE PRECISION NOT NULL,
    static_water_level_m DOUBLE PRECISION,
    yield_m3_hr DOUBLE PRECISION,
    is_successful BOOLEAN NOT NULL DEFAULT TRUE,
    high_fluoride BOOLEAN NOT NULL DEFAULT FALSE,
    lithology_summary TEXT,
    geom geometry(Point, 4326) NOT NULL
);

ALTER TABLE boreholes
    ADD COLUMN IF NOT EXISTS code TEXT,
    ADD COLUMN IF NOT EXISTS static_water_level_m DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS yield_m3_hr DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS is_successful BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS high_fluoride BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS lithology_summary TEXT;

UPDATE boreholes
SET code = 'BH-LEGACY-' || id::text
WHERE code IS NULL OR btrim(code) = '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_boreholes_code
    ON boreholes (code);

CREATE INDEX IF NOT EXISTS idx_boreholes_geom
    ON boreholes USING GIST (geom);
"""

# Representative polygons (MultiPolygon in SRID 4326: lon lat)
WATER_BODIES_ROWS = [
    (
        "Lake Victoria (Sample Basin Polygon)",
        "Major Lake",
        (
            "SRID=4326;MULTIPOLYGON((("
            "31.65 -2.65, 34.45 -2.65, 34.65 -1.10, 33.95 0.35, "
            "32.10 0.25, 31.65 -1.15, 31.65 -2.65"
            ")))"
        ),
    ),
    (
        "Nairobi Dam / Riparian Pond (Sample)",
        "Reservoir / Pond",
        (
            "SRID=4326;MULTIPOLYGON((("
            "36.7950 -1.3180, 36.8050 -1.3180, 36.8050 -1.3090, "
            "36.7950 -1.3090, 36.7950 -1.3180"
            ")))"
        ),
    ),
]

# Representative structural/fault lineaments (LineString in SRID 4326: lon lat)
FAULT_LINES_ROWS = [
    (
        "Rift Valley Margin Lineament - Central",
        "Normal Fault",
        "SRID=4326;LINESTRING(36.35 -1.55, 36.45 -1.10, 36.55 -0.65)",
    ),
    (
        "Nairobi Volcanic Fracture Zone - South",
        "Fracture / Fault",
        "SRID=4326;LINESTRING(36.72 -1.42, 36.84 -1.33, 36.96 -1.24)",
    ),
    (
        "Nyanza Basin Fault Trend - Kisumu Sector",
        "Rift Fault",
        "SRID=4326;LINESTRING(34.55 -0.35, 34.78 -0.12, 35.02 0.08)",
    ),
]

# Representative borehole records:
# (code, total_depth_m, static_water_level_m, yield_m3_hr, is_successful, high_fluoride, lithology_summary, lon, lat)
BOREHOLES_ROWS = [
    (
        "BH-NRB-001",
        165.0,
        58.0,
        4.2,
        True,
        False,
        "Lateritic soil over Nairobi phonolite and fractured tuff",
        36.8219,
        -1.2921,
    ),
    (
        "BH-NRB-002",
        190.0,
        64.0,
        5.5,
        True,
        False,
        "Weathered volcanic ash and fractured basalt aquifer",
        36.8450,
        -1.2780,
    ),
    (
        "BH-NRB-003",
        140.0,
        49.0,
        2.1,
        True,
        False,
        "Clay-loam overburden over semi-confined tuffaceous horizon",
        36.7980,
        -1.3050,
    ),
    (
        "BH-RFT-004",
        215.0,
        72.0,
        6.8,
        True,
        True,
        "Rift pyroclastics and fractured trachytic lava; elevated fluoride",
        36.4400,
        -1.1200,
    ),
    (
        "BH-KSM-005",
        68.0,
        14.5,
        3.9,
        True,
        False,
        "Alluvial/lacustrine sands and weathered granite near Lake Victoria",
        34.7550,
        -0.0950,
    ),
    (
        "BH-KSM-006",
        82.0,
        18.0,
        4.6,
        True,
        False,
        "Sandy-clay overburden over fractured basement rock",
        34.7820,
        -0.1180,
    ),
    (
        "BH-DRY-007",
        230.0,
        95.0,
        0.7,
        False,
        True,
        "Low-permeability compact volcanic rock with marginal yield",
        36.9100,
        -1.3600,
    ),
]


def seed_database(dsn: str = DB_DSN) -> None:
    print(f"Connecting to PostgreSQL/PostGIS using: {dsn.split('password=')[0]}...")
    with psycopg2.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(DDL_SQL)

            for name, wb_type, ewkt in WATER_BODIES_ROWS:
                cur.execute(
                    """
                    INSERT INTO water_bodies (name, water_type, geom)
                    VALUES (%s, %s, ST_Multi(ST_GeomFromEWKT(%s)))
                    ON CONFLICT (name) DO NOTHING;
                    """,
                    (name, wb_type, ewkt),
                )

            for name, f_type, ewkt in FAULT_LINES_ROWS:
                cur.execute(
                    """
                    INSERT INTO fault_lines (name, fault_type, geom)
                    VALUES (%s, %s, ST_GeomFromEWKT(%s))
                    ON CONFLICT (name) DO NOTHING;
                    """,
                    (name, f_type, ewkt),
                )

            for (
                code,
                depth_m,
                swl_m,
                yield_hr,
                is_succ,
                hi_fl,
                lith,
                lon,
                lat,
            ) in BOREHOLES_ROWS:
                cur.execute(
                    """
                    INSERT INTO boreholes (
                        code, total_depth_m, static_water_level_m, yield_m3_hr,
                        is_successful, high_fluoride, lithology_summary, geom
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                    )
                    ON CONFLICT (code) DO NOTHING;
                    """,
                    (code, depth_m, swl_m, yield_hr, is_succ, hi_fl, lith, lon, lat),
                )

            cur.execute("SELECT COUNT(*) FROM water_bodies;")
            wb_count = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM fault_lines;")
            fl_count = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM boreholes;")
            bh_count = cur.fetchone()[0]

        conn.commit()

    print(
        f"Seeding complete. Row counts -> water_bodies: {wb_count}, "
        f"fault_lines: {fl_count}, boreholes: {bh_count}"
    )


if __name__ == "__main__":
    seed_database()