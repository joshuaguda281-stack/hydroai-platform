import { Pool, PoolClient } from "pg";
import { User, Borehole, FaultLine, ProviderProfile, QuoteRequest, BoreholeEvidence, PlatformSetting, AdminAuditLog, WaterMeter, WaterMeterReading, ProviderAvailability, PermitTemplate, EmailSchedule } from "./store.js";

export interface PgStoreConfig {
  connectionString: string;
  ssl?: boolean | { rejectUnauthorized: boolean };
}

export class PgStore {
  private pool: Pool;
  private usePg: boolean = true;

  constructor(config: PgStoreConfig) {
    this.pool = new Pool({
      connectionString: config.connectionString,
      ssl: config.ssl ?? { rejectUnauthorized: false },
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    this.pool.on("error", (err) => {
      console.error("[PgStore] Unexpected pool error", err);
      this.usePg = false;
    });
  }

  async init(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await this.runMigrations(client);
      console.log("[PgStore] Database initialized");
    } catch (err) {
      console.error("[PgStore] Migration failed, falling back to file store", err);
      this.usePg = false;
    } finally {
      client.release();
    }
  }

  private async runMigrations(client: PoolClient): Promise<void> {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT,
        google_sub TEXT,
        role TEXT NOT NULL DEFAULT 'customer',
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS boreholes (
        id SERIAL PRIMARY KEY,
        site_code TEXT NOT NULL,
        area_name TEXT NOT NULL,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        total_depth_m DOUBLE PRECISION,
        yield_m3_hr DOUBLE PRECISION,
        is_successful BOOLEAN NOT NULL DEFAULT true,
        high_fluoride BOOLEAN NOT NULL DEFAULT false,
        provenance_status TEXT,
        source_name TEXT,
        source_reference TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS fault_lines (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        wkt_geometry TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS providers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id),
        business_name TEXT NOT NULL,
        contact_phone TEXT NOT NULL,
        county TEXT NOT NULL,
        service_areas TEXT[] NOT NULL DEFAULT '{}',
        services TEXT[] NOT NULL DEFAULT '{}',
        rigs_and_equipment TEXT,
        wra_licence_number TEXT,
        nca_registration_number TEXT,
        verification_status TEXT NOT NULL DEFAULT 'Pending',
        availability_status TEXT NOT NULL DEFAULT 'Available',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS quotes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        customer_id INTEGER NOT NULL REFERENCES users(id),
        customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        provider_id UUID NOT NULL REFERENCES providers(id),
        provider_name TEXT NOT NULL,
        area_label TEXT NOT NULL,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        parcel_id TEXT,
        target_depth_m INTEGER NOT NULL,
        water_use TEXT NOT NULL,
        include_permits BOOLEAN NOT NULL DEFAULT true,
        rate_per_m_kes INTEGER NOT NULL,
        estimated_drilling_kes INTEGER NOT NULL,
        quoted_total_kes INTEGER,
        site_notes TEXT,
        driller_notes TEXT,
        site_snapshot JSONB,
        field_logs JSONB DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'New',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS evidence (
        id SERIAL PRIMARY KEY,
        borehole_id INTEGER NOT NULL REFERENCES boreholes(id),
        source_type TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_reference TEXT NOT NULL,
        source_document_title TEXT,
        source_date TIMESTAMPTZ,
        reported_outcome BOOLEAN,
        reported_total_depth_m DOUBLE PRECISION,
        reported_yield_m3_hr DOUBLE PRECISION,
        reported_water_level_m DOUBLE PRECISION,
        reported_static_water_level_m DOUBLE PRECISION,
        reported_ec_us_cm DOUBLE PRECISION,
        reported_tds_mg_l DOUBLE PRECISION,
        review_status TEXT NOT NULL DEFAULT 'unreviewed',
        reviewer TEXT,
        reviewed_at TIMESTAMPTZ,
        review_notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        description TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        actor_user_id TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        before_data JSONB,
        after_data JSONB,
        summary TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        expires_at TIMESTAMPTZ NOT NULL
      );
      
      CREATE TABLE IF NOT EXISTS water_meters (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_user_id INTEGER NOT NULL REFERENCES users(id),
        name TEXT NOT NULL,
        location TEXT,
        daily_limit_liters INTEGER NOT NULL,
        tds_warning_threshold_mg_l INTEGER,
        ec_warning_threshold_us_cm INTEGER,
        device_key_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ
      );
      
      CREATE TABLE IF NOT EXISTS water_readings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        meter_id UUID NOT NULL REFERENCES water_meters(id),
        owner_user_id INTEGER NOT NULL REFERENCES users(id),
        recorded_at TIMESTAMPTZ NOT NULL,
        total_liters DOUBLE PRECISION NOT NULL,
        flow_lpm DOUBLE PRECISION,
        ec_us_cm DOUBLE PRECISION,
        tds_mg_l DOUBLE PRECISION,
        temperature_c DOUBLE PRECISION,
        source TEXT NOT NULL DEFAULT 'manual'
      );
      
      CREATE TABLE IF NOT EXISTS provider_availability (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider_id UUID NOT NULL REFERENCES providers(id),
        date DATE NOT NULL,
        status TEXT NOT NULL DEFAULT 'Available',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS permit_templates (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        county TEXT NOT NULL,
        permit_type TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        required_documents TEXT[] NOT NULL DEFAULT '{}',
        estimated_days INTEGER,
        fee_kes INTEGER,
        authority TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE TABLE IF NOT EXISTS email_schedules (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id),
        type TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT true,
        schedule_cron TEXT NOT NULL,
        last_sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      
      CREATE INDEX IF NOT EXISTS idx_boreholes_location ON boreholes (latitude, longitude);
      CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes (customer_id);
      CREATE INDEX IF NOT EXISTS idx_quotes_provider ON quotes (provider_id);
      CREATE INDEX IF NOT EXISTS idx_readings_meter ON water_readings (meter_id, recorded_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
    `);
  }

  isUsingPg(): boolean {
    return this.usePg;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  // User methods
  async findUserByEmail(email: string): Promise<User | null> {
    if (!this.usePg) return null;
    const res = await this.pool.query("SELECT * FROM users WHERE email = $1", [email.toLowerCase()]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserById(id: number): Promise<User | null> {
    if (!this.usePg) return null;
    const res = await this.pool.query("SELECT * FROM users WHERE id = $1", [id]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async findUserByGoogleSub(sub: string): Promise<User | null> {
    if (!this.usePg) return null;
    const res = await this.pool.query("SELECT * FROM users WHERE google_sub = $1", [sub]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async createUser(user: Omit<User, "id" | "created_at"> & { password_hash?: string }): Promise<User> {
    if (!this.usePg) throw new Error("PG not available");
    const res = await this.pool.query(
      `INSERT INTO users (name, email, password_hash, google_sub, role, is_active)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [user.name, user.email.toLowerCase(), user.password_hash || null, user.google_sub || null, user.role, user.is_active]
    );
    return this.mapUser(res.rows[0]);
  }

  async updateUserGoogleSub(userId: number, googleSub: string): Promise<void> {
    if (!this.usePg) return;
    await this.pool.query("UPDATE users SET google_sub = $1 WHERE id = $2", [googleSub, userId]);
  }

  private mapUser(row: any): User {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      password_hash: row.password_hash,
      google_sub: row.google_sub,
      role: row.role,
      is_active: row.is_active,
      created_at: row.created_at,
    };
  }

  // Session methods
  async createSession(userId: number, ttlHours: number = 168): Promise<string> {
    if (!this.usePg) throw new Error("PG not available");
    const crypto = await import("crypto");
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

    await this.pool.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (token_hash) DO UPDATE SET expires_at = $3`,
      [tokenHash, userId, expiresAt]
    );

    // Clean expired
    await this.pool.query("DELETE FROM sessions WHERE expires_at <= NOW()");
    return token;
  }

  async getUserByToken(token: string): Promise<User | null> {
    if (!this.usePg) return null;
    const crypto = await import("crypto");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const res = await this.pool.query(
      `SELECT u.* FROM users u
       JOIN sessions s ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.is_active`,
      [tokenHash]
    );
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  async deleteSession(token: string): Promise<void> {
    if (!this.usePg) return;
    const crypto = await import("crypto");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    await this.pool.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
  }

  // Placeholder methods - to be implemented as needed
  // The existing file-based store will be used as fallback
  // This is a minimal PG adapter for critical auth data
}