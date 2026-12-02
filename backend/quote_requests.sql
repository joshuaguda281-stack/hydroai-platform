CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS quote_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    area_label TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90.0 AND 90.0),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180.0 AND 180.0),
    parcel_id TEXT,
    target_depth_m INTEGER NOT NULL CHECK (target_depth_m > 0 AND target_depth_m <= 2000),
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

CREATE INDEX IF NOT EXISTS idx_quote_requests_customer_created
    ON quote_requests (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_quote_requests_provider_status
    ON quote_requests (provider_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_quote_requests_snapshot_gin
    ON quote_requests USING GIN (site_snapshot jsonb_path_ops);

CREATE OR REPLACE FUNCTION touch_quote_requests_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_quote_requests_updated_at ON quote_requests;
CREATE TRIGGER trg_quote_requests_updated_at
BEFORE UPDATE ON quote_requests
FOR EACH ROW
EXECUTE FUNCTION touch_quote_requests_updated_at();