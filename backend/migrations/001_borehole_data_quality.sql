
BEGIN;

ALTER TABLE boreholes
    ALTER COLUMN is_successful DROP NOT NULL;

ALTER TABLE boreholes
    ADD COLUMN IF NOT EXISTS outcome_verified BOOLEAN
        NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS source_name VARCHAR(160),
    ADD COLUMN IF NOT EXISTS source_reference TEXT,
    ADD COLUMN IF NOT EXISTS data_quality_status VARCHAR(40)
        NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS water_level_m NUMERIC(7, 2),
    ADD COLUMN IF NOT EXISTS static_water_level_m NUMERIC(7, 2),
    ADD COLUMN IF NOT EXISTS electrical_conductivity_us_cm NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS total_dissolved_solids_mg_l NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS slope_deg NUMERIC(7, 3),
    ADD COLUMN IF NOT EXISTS nearest_fault_m NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS recorded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ
        NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_boreholes_recorded_at
    ON boreholes (recorded_at);

CREATE INDEX IF NOT EXISTS idx_boreholes_outcome_verified
    ON boreholes (outcome_verified);

CREATE INDEX IF NOT EXISTS idx_boreholes_data_quality
    ON boreholes (data_quality_status);

COMMIT;
