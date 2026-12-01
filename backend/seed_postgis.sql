CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS fault_lines (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120),
    geom GEOMETRY(LineString, 4326) NOT NULL
);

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

CREATE INDEX IF NOT EXISTS idx_fault_lines_geom ON fault_lines USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_boreholes_geom ON boreholes USING GIST (geom);

TRUNCATE TABLE fault_lines, boreholes RESTART IDENTITY;

-- Structural / rift / fracture lineaments
INSERT INTO fault_lines (name, geom) VALUES
    ('Ngong-Rift Lineament', ST_GeomFromText('LINESTRING(36.65 -1.38, 36.88 -1.18)', 4326)),
    ('Kajiado-Athi Fracture Zone', ST_GeomFromText('LINESTRING(36.75 -1.85, 37.10 -1.55)', 4326)),
    ('Machakos Basement Shear Zone', ST_GeomFromText('LINESTRING(37.15 -1.62, 37.38 -1.42)', 4326));

-- Diverse seeded boreholes (SRID 4326 -> Point(lon lat))
INSERT INTO boreholes (site_code, area_name, geom, total_depth_m, yield_m3_hr, is_successful, high_fluoride) VALUES
    ('NRB-01', 'Nairobi CBD / Upper Hill', ST_SetSRID(ST_MakePoint(36.8170, -1.2920), 4326), 195.0, 4.5, TRUE, FALSE),
    ('NRB-02', 'Kilimani / Westlands', ST_SetSRID(ST_MakePoint(36.7980, -1.2750), 4326), 180.0, 3.8, TRUE, FALSE),
    ('NRB-03', 'Karen / Langata', ST_SetSRID(ST_MakePoint(36.7100, -1.3200), 4326), 145.0, 5.2, TRUE, TRUE),
    ('KJD-01', 'Kitengela / Athi Plains', ST_SetSRID(ST_MakePoint(36.9580, -1.4750), 4326), 240.0, 2.4, TRUE, TRUE),
    ('KJD-02', 'Kajiado Dry Corridor', ST_SetSRID(ST_MakePoint(36.7820, -1.8520), 4326), 275.0, 0.3, FALSE, TRUE),
    ('MCK-01', 'Machakos Valley', ST_SetSRID(ST_MakePoint(37.2630, -1.5170), 4326), 160.0, 3.4, TRUE, FALSE),
    ('MCK-02', 'Machakos Uplands', ST_SetSRID(ST_MakePoint(37.2900, -1.5450), 4326), 210.0, 0.4, FALSE, FALSE),
    ('KSM-01', 'Kisumu Basin', ST_SetSRID(ST_MakePoint(34.7680, -0.0917), 4326), 115.0, 6.0, TRUE, FALSE);