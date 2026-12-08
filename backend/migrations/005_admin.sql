BEGIN;

-- Allow platform administrators without changing existing accounts.
ALTER TABLE hydroai_users
    DROP CONSTRAINT IF EXISTS hydroai_users_role_check;

ALTER TABLE hydroai_users
    ADD CONSTRAINT hydroai_users_role_check
    CHECK (role IN ('customer', 'provider', 'admin'));

-- Account suspension/deactivation support.
ALTER TABLE hydroai_users
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- Record privileged actions for accountability.
CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_user_id BIGINT REFERENCES hydroai_users(id) ON DELETE SET NULL,
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    before_data JSONB,
    after_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx
    ON admin_audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS admin_audit_logs_actor_idx
    ON admin_audit_logs(actor_user_id);

CREATE INDEX IF NOT EXISTS hydroai_users_role_active_idx
    ON hydroai_users(role, is_active);

COMMIT;
