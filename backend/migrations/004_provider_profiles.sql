CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS provider_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id BIGINT NOT NULL UNIQUE
        REFERENCES hydroai_users(id) ON DELETE CASCADE,

    business_name TEXT NOT NULL
        CHECK (length(trim(business_name)) BETWEEN 2 AND 200),

    contact_phone TEXT NOT NULL
        CHECK (length(trim(contact_phone)) BETWEEN 7 AND 30),

    county TEXT NOT NULL
        CHECK (length(trim(county)) BETWEEN 2 AND 100),

    service_areas TEXT[] NOT NULL DEFAULT '{}',
    services TEXT[] NOT NULL DEFAULT '{}',

    rigs_and_equipment TEXT NOT NULL DEFAULT '',
    wra_licence_number TEXT,
    nca_registration_number TEXT,

    verification_status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (verification_status IN ('Pending', 'Verified', 'Rejected')),

    availability_status TEXT NOT NULL DEFAULT 'Available'
        CHECK (availability_status IN ('Available', 'Paused')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provider_profiles_verification
    ON provider_profiles(verification_status);

CREATE INDEX IF NOT EXISTS idx_provider_profiles_county
    ON provider_profiles(county);
