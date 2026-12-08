CREATE TABLE IF NOT EXISTS quote_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id BIGINT NOT NULL REFERENCES hydroai_users(id) ON DELETE RESTRICT,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    area_label TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    parcel_id TEXT,
    target_depth_m INTEGER NOT NULL CHECK (target_depth_m > 0),
    water_use TEXT NOT NULL CHECK (water_use IN ('Domestic', 'Irrigation', 'Commercial')),
    include_permits BOOLEAN NOT NULL DEFAULT TRUE,
    rate_per_m_kes INTEGER NOT NULL CHECK (rate_per_m_kes > 0),
    estimated_drilling_kes BIGINT NOT NULL CHECK (estimated_drilling_kes >= 0),
    quoted_total_kes BIGINT,
    site_notes TEXT,
    driller_notes TEXT,
    site_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'New'
        CHECK (status IN ('New', 'Contacted', 'Site Visited', 'Quoted', 'Declined')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS quote_requests_customer_id_idx
    ON quote_requests(customer_id);

CREATE INDEX IF NOT EXISTS quote_requests_provider_id_idx
    ON quote_requests(provider_id);

CREATE INDEX IF NOT EXISTS quote_requests_created_at_idx
    ON quote_requests(created_at DESC);
