
BEGIN;

CREATE TABLE IF NOT EXISTS borehole_evidence (
    id BIGSERIAL PRIMARY KEY,

    borehole_id INTEGER NOT NULL
        REFERENCES boreholes(id) ON DELETE RESTRICT,

    source_type VARCHAR(60) NOT NULL,
    source_name VARCHAR(255) NOT NULL,
    source_reference TEXT NOT NULL,
    source_document_title TEXT,
    source_date DATE,

    -- Values transcribed from the source document
    reported_outcome BOOLEAN,
    reported_total_depth_m NUMERIC(10, 2),
    reported_yield_m3_hr NUMERIC(10, 3),
    reported_water_level_m NUMERIC(10, 2),
    reported_static_water_level_m NUMERIC(10, 2),
    reported_ec_us_cm NUMERIC(12, 2),
    reported_tds_mg_l NUMERIC(12, 2),

    -- Which existing fields does this source support?
    supports_outcome BOOLEAN NOT NULL DEFAULT FALSE,
    supports_depth BOOLEAN NOT NULL DEFAULT FALSE,
    supports_yield BOOLEAN NOT NULL DEFAULT FALSE,
    supports_water_level BOOLEAN NOT NULL DEFAULT FALSE,
    supports_water_quality BOOLEAN NOT NULL DEFAULT FALSE,
    supports_location BOOLEAN NOT NULL DEFAULT FALSE,

    review_status VARCHAR(30) NOT NULL DEFAULT 'unreviewed'
        CHECK (
            review_status IN (
                'unreviewed',
                'source_supported',
                'independently_verified',
                'rejected'
            )
        ),

    reviewer VARCHAR(255),
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT evidence_source_type_check CHECK (
        source_type IN (
            'wra_record',
            'completion_report',
            'pumping_test',
            'hydrogeological_survey',
            'government_dataset',
            'academic_publication',
            'contractor_record',
            'other'
        )
    ),

    CONSTRAINT evidence_source_name_check CHECK (
        LENGTH(TRIM(source_name)) > 0
    ),

    CONSTRAINT evidence_source_reference_check CHECK (
        LENGTH(TRIM(source_reference)) > 0
    ),

    CONSTRAINT evidence_review_check CHECK (
        review_status <> 'independently_verified'
        OR (
            reviewer IS NOT NULL
            AND LENGTH(TRIM(reviewer)) > 0
            AND reviewed_at IS NOT NULL
        )
    ),

    CONSTRAINT evidence_measurements_nonnegative CHECK (
        (reported_total_depth_m IS NULL OR reported_total_depth_m >= 0)
        AND (reported_yield_m3_hr IS NULL OR reported_yield_m3_hr >= 0)
        AND (reported_water_level_m IS NULL OR reported_water_level_m >= 0)
        AND (reported_static_water_level_m IS NULL OR reported_static_water_level_m >= 0)
        AND (reported_ec_us_cm IS NULL OR reported_ec_us_cm >= 0)
        AND (reported_tds_mg_l IS NULL OR reported_tds_mg_l >= 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_borehole_evidence_borehole
    ON borehole_evidence(borehole_id);

CREATE INDEX IF NOT EXISTS idx_borehole_evidence_status
    ON borehole_evidence(review_status);

CREATE INDEX IF NOT EXISTS idx_borehole_evidence_source_type
    ON borehole_evidence(source_type);

CREATE INDEX IF NOT EXISTS idx_borehole_evidence_source_reference
    ON borehole_evidence(source_reference);

COMMIT;
