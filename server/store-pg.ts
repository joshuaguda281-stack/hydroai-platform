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
    const wantsSsl =
      config.ssl === true ||
      (typeof process.env.HYDROAI_PG_SSL === "string" && process.env.HYDROAI_PG_SSL.toLowerCase() === "true");
    this.pool = new Pool({
      connectionString: config.connectionString,
      ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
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
      console.error("[PgStore] Migration failed", err);
      this.usePg = false;
      throw err;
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
        provider_id TEXT NOT NULL DEFAULT '',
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
      ALTER TABLE quotes DROP CONSTRAINT IF EXISTS quotes_provider_id_fkey;
      ALTER TABLE quotes ALTER COLUMN provider_id TYPE TEXT;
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

  // ── Full-store hydration & write-through sync ──────────────────────────────
  private iso(value: any): string | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    return String(value);
  }

  async hydrate(): Promise<any> {
    const read = async (table: string) => (await this.pool.query(`SELECT * FROM ${table}`)).rows;
    const [users, boreholes, faultLines, providers, quotes, evidence, settingsRows, auditLogs, sessionRows, waterMeters, waterReadings] =
      await Promise.all([
        read("users"), read("boreholes"), read("fault_lines"), read("providers"), read("quotes"),
        read("evidence"), read("settings"), read("audit_logs"), read("sessions"),
        read("water_meters"), read("water_readings"),
      ]);
    const fix = (row: any) => {
      const out: any = { ...row };
      for (const key of Object.keys(out)) {
        if (out[key] instanceof Date) out[key] = out[key].toISOString();
      }
      if (typeof out.site_snapshot === "string") {
        try { out.site_snapshot = JSON.parse(out.site_snapshot); } catch { out.site_snapshot = {}; }
      }
      return out;
    };
    const hasRows = (rows: any[]) => Array.isArray(rows) && rows.length > 0;
    const sessions = sessionRows.map((row: any) => [row.token_hash, {
      token_hash: row.token_hash,
      user_id: Number(row.user_id),
      expires_at: this.iso(row.expires_at) as string,
    }]);
    const settings = settingsRows.map((row: any) => [row.key, {
      key: row.key,
      value: String(row.value ?? ""),
      description: String(row.description ?? ""),
      updated_at: this.iso(row.updated_at) as string,
    }]);
    return {
      empty: !hasRows(users) && !hasRows(boreholes) && !hasRows(settingsRows),
      users: users.map(fix),
      boreholes: boreholes.map(fix),
      faultLines: faultLines.map(fix),
      providers: providers.map(fix),
      quotes: quotes.map(fix),
      evidence: evidence.map(fix),
      auditLogs: auditLogs.map(fix),
      sessions,
      settings,
      waterMeters: waterMeters.map(fix),
      waterReadings: waterReadings.map(fix),
    };
  }

  async sync(data: {
    users: any[]; boreholes: any[]; faultLines: any[]; providers: any[];
    quotes: any[]; evidence: any[]; settings: [string, any][]; auditLogs: any[];
    sessions: [string, any][]; waterMeters: any[]; waterReadings: any[];
  }): Promise<void> {
    const client = await this.pool.connect();
    const j = (value: any) => (value === undefined || value === null ? null : JSON.stringify(value));
    try {
      await client.query("BEGIN");
      for (const u of data.users) {
        await client.query(
          `INSERT INTO users (id,name,email,password_hash,google_sub,role,is_active,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,email=EXCLUDED.email,
             password_hash=EXCLUDED.password_hash,google_sub=EXCLUDED.google_sub,
             role=EXCLUDED.role,is_active=EXCLUDED.is_active`,
          [u.id, u.name, u.email, u.password_hash ?? null, u.google_sub ?? null, u.role, u.is_active !== false, u.created_at]
        );
      }
      for (const b of data.boreholes) {
        await client.query(
          `INSERT INTO boreholes (id,site_code,area_name,latitude,longitude,total_depth_m,yield_m3_hr,is_successful,high_fluoride,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (id) DO UPDATE SET site_code=EXCLUDED.site_code,area_name=EXCLUDED.area_name,
             latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,total_depth_m=EXCLUDED.total_depth_m,
             yield_m3_hr=EXCLUDED.yield_m3_hr,is_successful=EXCLUDED.is_successful,high_fluoride=EXCLUDED.high_fluoride`,
          [b.id, b.site_code, b.area_name, b.latitude, b.longitude, b.total_depth_m ?? null, b.yield_m3_hr ?? null,
           b.is_successful !== false, b.high_fluoride === true, b.created_at]
        );
      }
      for (const f of data.faultLines) {
        await client.query(
          `INSERT INTO fault_lines (id,name,wkt_geometry,created_at) VALUES ($1,$2,$3,$4)
           ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,wkt_geometry=EXCLUDED.wkt_geometry`,
          [f.id, f.name, f.wkt_geometry, f.created_at]
        );
      }
      for (const pr of data.providers) {
        await client.query(
          `INSERT INTO providers (id,user_id,business_name,contact_phone,county,service_areas,services,
             rigs_and_equipment,wra_licence_number,nca_registration_number,verification_status,
             availability_status,created_at,updated_at)
           VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (id) DO UPDATE SET user_id=EXCLUDED.user_id,business_name=EXCLUDED.business_name,
             contact_phone=EXCLUDED.contact_phone,county=EXCLUDED.county,service_areas=EXCLUDED.service_areas,
             services=EXCLUDED.services,rigs_and_equipment=EXCLUDED.rigs_and_equipment,
             wra_licence_number=EXCLUDED.wra_licence_number,nca_registration_number=EXCLUDED.nca_registration_number,
             verification_status=EXCLUDED.verification_status,availability_status=EXCLUDED.availability_status,
             updated_at=EXCLUDED.updated_at`,
          [pr.id, pr.user_id, pr.business_name, pr.contact_phone, pr.county,
           pr.service_areas ?? [], pr.services ?? [], pr.rigs_and_equipment ?? "",
           pr.wra_licence_number ?? null, pr.nca_registration_number ?? null,
           pr.verification_status ?? "Pending", pr.availability_status ?? "Available",
           pr.created_at, pr.updated_at ?? pr.created_at]
        );
      }
      for (const q of data.quotes) {
        await client.query(
          `INSERT INTO quotes (id,customer_id,customer_name,customer_email,provider_id,provider_name,
             area_label,latitude,longitude,parcel_id,target_depth_m,water_use,include_permits,
             rate_per_m_kes,estimated_drilling_kes,quoted_total_kes,site_notes,driller_notes,
             site_snapshot,status,created_at,updated_at)
           VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
           ON CONFLICT (id) DO UPDATE SET customer_name=EXCLUDED.customer_name,
             customer_email=EXCLUDED.customer_email,provider_name=EXCLUDED.provider_name,
             area_label=EXCLUDED.area_label,target_depth_m=EXCLUDED.target_depth_m,
             water_use=EXCLUDED.water_use,include_permits=EXCLUDED.include_permits,
             rate_per_m_kes=EXCLUDED.rate_per_m_kes,estimated_drilling_kes=EXCLUDED.estimated_drilling_kes,
             quoted_total_kes=EXCLUDED.quoted_total_kes,site_notes=EXCLUDED.site_notes,
             driller_notes=EXCLUDED.driller_notes,site_snapshot=EXCLUDED.site_snapshot,
             status=EXCLUDED.status,updated_at=EXCLUDED.updated_at`,
          [q.id, q.customer_id, q.customer_name, q.customer_email, String(q.provider_id ?? ""),
           q.provider_name ?? "", q.area_label ?? "", q.latitude, q.longitude, q.parcel_id ?? null,
           q.target_depth_m, q.water_use ?? "Domestic", q.include_permits !== false,
           q.rate_per_m_kes, q.estimated_drilling_kes, q.quoted_total_kes ?? null,
           q.site_notes ?? null, q.driller_notes ?? null, j(q.site_snapshot ?? {}) ?? "{}",
           q.status ?? "New", q.created_at, q.updated_at ?? q.created_at]
        );
      }
      for (const e of data.evidence) {
        await client.query(
          `INSERT INTO evidence (id,borehole_id,source_type,source_name,source_reference,
             source_document_title,source_date,reported_outcome,reported_total_depth_m,
             reported_yield_m3_hr,reported_water_level_m,reported_static_water_level_m,
             reported_ec_us_cm,reported_tds_mg_l,review_status,reviewer,reviewed_at,
             review_notes,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
           ON CONFLICT (id) DO UPDATE SET source_type=EXCLUDED.source_type,source_name=EXCLUDED.source_name,
             source_reference=EXCLUDED.source_reference,reported_outcome=EXCLUDED.reported_outcome,
             reported_total_depth_m=EXCLUDED.reported_total_depth_m,reported_yield_m3_hr=EXCLUDED.reported_yield_m3_hr,
             review_status=EXCLUDED.review_status,reviewer=EXCLUDED.reviewer,reviewed_at=EXCLUDED.reviewed_at,
             review_notes=EXCLUDED.review_notes`,
          [e.id, e.borehole_id, e.source_type ?? "other", e.source_name, e.source_reference,
           e.source_document_title ?? null, e.source_date ?? null, e.reported_outcome ?? null,
           e.reported_total_depth_m ?? null, e.reported_yield_m3_hr ?? null,
           e.reported_water_level_m ?? null, e.reported_static_water_level_m ?? null,
           e.reported_ec_us_cm ?? null, e.reported_tds_mg_l ?? null,
           e.review_status ?? "unreviewed", e.reviewer ?? null, e.reviewed_at ?? null,
           e.review_notes ?? null, e.created_at]
        );
      }
      for (const [, setting] of data.settings) {
        await client.query(
          `INSERT INTO settings (key,value,description,updated_at) VALUES ($1,$2,$3,$4)
           ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,description=EXCLUDED.description,
             updated_at=EXCLUDED.updated_at`,
          [setting.key, setting.value, setting.description ?? "", setting.updated_at]
        );
      }
      for (const log of data.auditLogs) {
        await client.query(
          `INSERT INTO audit_logs (id,actor_user_id,actor_email,action,entity_type,entity_id,
             before_data,after_data,summary,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (id) DO UPDATE SET actor_email=EXCLUDED.actor_email,action=EXCLUDED.action,
             entity_type=EXCLUDED.entity_type,entity_id=EXCLUDED.entity_id,summary=EXCLUDED.summary`,
          [log.id, String(log.actor_user_id), log.actor_email, log.action, log.entity_type,
           log.entity_id ?? null, j(log.before_data), j(log.after_data), log.summary ?? null, log.created_at]
        );
      }
      for (const [, sess] of data.sessions) {
        await client.query(
          `INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,$3)
           ON CONFLICT (token_hash) DO NOTHING`,
          [sess.token_hash, sess.user_id, sess.expires_at]
        );
      }
      for (const m of data.waterMeters) {
        await client.query(
          `INSERT INTO water_meters (id,owner_user_id,name,location,daily_limit_liters,
             tds_warning_threshold_mg_l,ec_warning_threshold_us_cm,device_key_hash,created_at,last_seen_at)
           VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,location=EXCLUDED.location,
             daily_limit_liters=EXCLUDED.daily_limit_liters,last_seen_at=EXCLUDED.last_seen_at`,
          [m.id, m.owner_user_id, m.name, m.location ?? null, m.daily_limit_liters,
           m.tds_warning_threshold_mg_l ?? null, m.ec_warning_threshold_us_cm ?? null,
           m.device_key_hash, m.created_at, m.last_seen_at ?? null]
        );
      }
      for (const r of data.waterReadings) {
        await client.query(
          `INSERT INTO water_readings (id,meter_id,owner_user_id,recorded_at,total_liters,
             flow_lpm,ec_us_cm,tds_mg_l,temperature_c,source)
           VALUES ($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (id) DO NOTHING`,
          [r.id, r.meter_id, r.owner_user_id, r.recorded_at, r.total_liters,
           r.flow_lpm ?? null, r.ec_us_cm ?? null, r.tds_mg_l ?? null,
           r.temperature_c ?? null, r.source ?? "manual"]
        );
      }
      await client.query("DELETE FROM sessions WHERE expires_at <= NOW()");
      for (const [table, seqName] of [
        ["users", "user"], ["boreholes", "borehole"], ["fault_lines", "fault_line"],
        ["evidence", "evidence"], ["audit_logs", "audit_log"],
      ] as const) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'),
             GREATEST((SELECT COALESCE(MAX(id), 1) FROM ${table}), 1), true)`,
          [table]
        );
        void seqName;
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}