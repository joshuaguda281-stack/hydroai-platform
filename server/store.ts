import fs from "fs";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcryptjs";

export interface User {
  id: number;
  name: string;
  email: string;
  password_hash?: string;
  google_sub?: string | null;
  role: "customer" | "provider" | "admin";
  is_active: boolean;
  created_at: string;
}

export interface Borehole {
  id: number;
  site_code: string;
  area_name: string;
  latitude: number;
  longitude: number;
  total_depth_m: number | null;
  yield_m3_hr: number | null;
  is_successful: boolean;
  high_fluoride: boolean;
  created_at: string;
}

export interface FaultLine {
  id: number;
  name: string;
  wkt_geometry: string;
  created_at: string;
}

export interface ProviderProfile {
  id: string;
  user_id: number;
  business_name: string;
  contact_phone: string;
  county: string;
  service_areas: string[];
  services: string[];
  rigs_and_equipment: string;
  wra_licence_number?: string | null;
  nca_registration_number?: string | null;
  verification_status: "Pending" | "Verified" | "Rejected";
  availability_status: "Available" | "Paused";
  created_at: string;
  updated_at: string;
}

export interface QuoteRequest {
  id: string;
  customer_id: number;
  customer_name: string;
  customer_email: string;
  provider_id: string;
  provider_name: string;
  area_label: string;
  latitude: number;
  longitude: number;
  parcel_id?: string | null;
  target_depth_m: number;
  water_use: string;
  include_permits: boolean;
  rate_per_m_kes: number;
  estimated_drilling_kes: number;
  quoted_total_kes?: number | null;
  site_notes?: string | null;
  driller_notes?: string | null;
  site_snapshot: any;
  status: "New" | "Contacted" | "Site Visited" | "Quoted" | "Declined";
  created_at: string;
  updated_at: string;
}

export interface BoreholeEvidence {
  id: number;
  borehole_id: number;
  source_type: string;
  source_name: string;
  source_reference: string;
  source_document_title?: string | null;
  source_date?: string | null;
  reported_outcome?: boolean | null;
  reported_total_depth_m?: number | null;
  reported_yield_m3_hr?: number | null;
  reported_water_level_m?: number | null;
  reported_static_water_level_m?: number | null;
  reported_ec_us_cm?: number | null;
  reported_tds_mg_l?: number | null;
  review_status: "unreviewed" | "source_supported" | "independently_verified" | "rejected";
  reviewer?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  created_at: string;
}

export interface PlatformSetting {
  key: string;
  value: string;
  description: string;
  updated_at: string;
}

export interface AdminAuditLog {
  id: number;
  actor_user_id: string;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  before_data?: string | null;
  after_data?: string | null;
  summary?: string | null;
  created_at: string;
}

export interface AuthSession {
  token_hash: string;
  user_id: number;
  expires_at: string;
}

export class InMemoryStore {
  users: User[] = [];
  boreholes: Borehole[] = [];
  faultLines: FaultLine[] = [];
  providers: ProviderProfile[] = [];
  quotes: QuoteRequest[] = [];
  evidence: BoreholeEvidence[] = [];
  settings: Map<string, PlatformSetting> = new Map();
  auditLogs: AdminAuditLog[] = [];
  sessions: Map<string, AuthSession> = new Map();
  waterMeters: WaterMeter[] = [];
  waterReadings: WaterMeterReading[] = [];

  private userSeq = 1;
  private boreholeSeq = 1;
  private faultLineSeq = 1;
  private evidenceSeq = 1;
  private auditLogSeq = 1;
  private persistTimer: NodeJS.Timeout | null = null;
  private readonly persistencePath: string;

  constructor() {
    this.seed();
    this.persistencePath = process.env.HYDROAI_DATA_FILE || path.resolve(process.cwd(), "persisted/platform-store.json");
    // Postgres is the source of truth when DATABASE_URL is set; only restore
    // the JSON snapshot when no database is configured.
    if (!process.env.DATABASE_URL) this.restore();
  }

  private restore() {
    if (!fs.existsSync(this.persistencePath)) return;
    let snapshot: any;
    try {
      snapshot = JSON.parse(fs.readFileSync(this.persistencePath, "utf8"));
    } catch (error) {
      throw new Error(`Persistent store at ${this.persistencePath} is unreadable; refusing to start without its data. ${String(error)}`);
    }
    if (snapshot?.version !== 1 || !snapshot.data || !Array.isArray(snapshot.data.users)) {
      throw new Error(`Persistent store at ${this.persistencePath} has an unsupported or invalid format.`);
    }
    for (const key of ["users", "boreholes", "faultLines", "providers", "quotes", "evidence", "auditLogs", "waterMeters", "waterReadings"] as const) {
      if (Array.isArray(snapshot.data[key])) (this as any)[key] = snapshot.data[key];
    }
    this.settings = new Map(Array.isArray(snapshot.data.settings) ? snapshot.data.settings : []);
    this.sessions = new Map(Array.isArray(snapshot.data.sessions) ? snapshot.data.sessions : []);
    this.userSeq = Math.max(1, Number(snapshot.sequences?.user) || 1, ...this.users.map((x) => x.id + 1));
    this.boreholeSeq = Math.max(1, Number(snapshot.sequences?.borehole) || 1, ...this.boreholes.map((x) => x.id + 1));
    this.faultLineSeq = Math.max(1, Number(snapshot.sequences?.faultLine) || 1, ...this.faultLines.map((x) => x.id + 1));
    this.evidenceSeq = Math.max(1, Number(snapshot.sequences?.evidence) || 1, ...this.evidence.map((x) => x.id + 1));
    this.auditLogSeq = Math.max(1, Number(snapshot.sequences?.auditLog) || 1, ...this.auditLogs.map((x) => x.id + 1));
  }

  private pgBackend: { hydrate(): Promise<any>; sync(data: any): Promise<void> } | null = null;
  private pgReady = false;

  async attachPg(pg: { hydrate(): Promise<any>; sync(data: any): Promise<void> }): Promise<void> {
    this.pgBackend = pg;
    const snapshot = await pg.hydrate();
    // Capture freshly seeded bcrypt hashes before any Postgres rows win the
    // per-collection merge so legacy non-bcrypt rows can be repaired.
    const seededHashes = new Map<string, string | undefined>();
    for (const user of this.users) {
      if (user.password_hash && user.password_hash.startsWith("$2")) {
        seededHashes.set(user.email, user.password_hash);
      }
    }
    if (snapshot && snapshot.empty !== true) {
      // Merge per collection: Postgres rows win where the table has data;
      // seeded/current rows fill any collection Postgres does not have yet.
      const pick = <T>(pgRows: T[] | undefined, current: T[]): T[] =>
        Array.isArray(pgRows) && pgRows.length > 0 ? pgRows : current;
      this.users = pick(snapshot.users, this.users).map((user) => {
        const seededHash = seededHashes.get(user.email);
        if (seededHash && user.password_hash && !user.password_hash.startsWith("$2")) {
          return { ...user, password_hash: seededHash };
        }
        return user;
      });
      this.boreholes = pick(snapshot.boreholes, this.boreholes);
      this.faultLines = pick(snapshot.faultLines, this.faultLines);
      this.providers = pick(snapshot.providers, this.providers);
      this.quotes = pick(snapshot.quotes, this.quotes);
      this.evidence = pick(snapshot.evidence, this.evidence);
      this.auditLogs = pick(snapshot.auditLogs, this.auditLogs);
      this.waterMeters = pick(snapshot.waterMeters, this.waterMeters);
      this.waterReadings = pick(snapshot.waterReadings, this.waterReadings);
      const mergedSettings = new Map<string, PlatformSetting>(
        Array.isArray(snapshot.settings) ? snapshot.settings : []
      );
      for (const [key, value] of this.settings.entries()) {
        if (!mergedSettings.has(key)) mergedSettings.set(key, value);
      }
      this.settings = mergedSettings;
      // Merge live sessions so restarts keep users signed in.
      for (const [hash, sess] of Array.isArray(snapshot.sessions) ? snapshot.sessions : []) {
        if (!this.sessions.has(hash)) this.sessions.set(hash, sess);
      }
      this.userSeq = Math.max(1, ...this.users.map((x) => x.id + 1));
      this.boreholeSeq = Math.max(1, ...this.boreholes.map((x) => x.id + 1));
      this.faultLineSeq = Math.max(1, ...this.faultLines.map((x) => x.id + 1));
      this.evidenceSeq = Math.max(1, ...this.evidence.map((x) => x.id + 1));
      this.auditLogSeq = Math.max(1, ...this.auditLogs.map((x) => x.id + 1));
    }
    this.pgReady = true;
    this.schedulePersist();
  }

  mode(): "postgres" | "atomic_json_file" {
    return this.pgReady ? "postgres" : "atomic_json_file";
  }

  schedulePersist() {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      try { this.flush(); } catch (error) { console.error("[HydroAI] Persistent store write failed", error); }
    }, 150);
    this.persistTimer.unref();
  }

  flush() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    const data = {
      users: this.users, boreholes: this.boreholes, faultLines: this.faultLines, providers: this.providers,
      quotes: this.quotes, evidence: this.evidence, settings: Array.from(this.settings.entries()),
      auditLogs: this.auditLogs, sessions: Array.from(this.sessions.entries()),
      waterMeters: this.waterMeters, waterReadings: this.waterReadings,
    };
    const snapshot = { version: 1, savedAt: new Date().toISOString(), data, sequences: {
      user: this.userSeq, borehole: this.boreholeSeq, faultLine: this.faultLineSeq, evidence: this.evidenceSeq, auditLog: this.auditLogSeq,
    } };
    fs.mkdirSync(path.dirname(this.persistencePath), { recursive: true, mode: 0o700 });
    const tempPath = `${this.persistencePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(snapshot), { mode: 0o600 });
    fs.renameSync(tempPath, this.persistencePath);
    try { fs.chmodSync(this.persistencePath, 0o600); } catch { /* best effort on non-POSIX filesystems */ }
    if (this.pgReady && this.pgBackend) {
      this.pgBackend.sync(data).catch((error) => {
        console.error("[HydroAI] Postgres write-through sync failed", error);
      });
    }
  }

  hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
  }

  createSession(userId: number, ttlHours = 168): string {
    // clean expired
    const nowIso = new Date().toISOString();
    for (const [hash, sess] of this.sessions.entries()) {
      if (sess.expires_at <= nowIso) {
        this.sessions.delete(hash);
      }
    }
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
    this.sessions.set(tokenHash, {
      token_hash: tokenHash,
      user_id: userId,
      expires_at: expiresAt,
    });
    return token;
  }

  deleteSession(token: string) {
    const hash = this.hashToken(token);
    this.sessions.delete(hash);
  }

  getUserByToken(token: string): User | null {
    if (!token) return null;
    const hash = this.hashToken(token);
    const sess = this.sessions.get(hash);
    if (!sess) return null;
    if (sess.expires_at <= new Date().toISOString()) {
      this.sessions.delete(hash);
      return null;
    }
    const user = this.users.find((u) => u.id === sess.user_id && u.is_active);
    return user || null;
  }

  logAudit(
    actor: { id: number | string; email: string },
    action: string,
    entityType: string,
    entityId: string | number | null,
    before: any = null,
    after: any = null,
    summary: string | null = null
  ) {
    this.auditLogs.unshift({
      id: this.auditLogSeq++,
      actor_user_id: String(actor.id),
      actor_email: actor.email,
      action,
      entity_type: entityType,
      entity_id: entityId !== null ? String(entityId) : null,
      before_data: before ? JSON.stringify(before) : null,
      after_data: after ? JSON.stringify(after) : null,
      summary: summary || null,
      created_at: new Date().toISOString(),
    });
    if (this.auditLogs.length > 500) {
      this.auditLogs.pop();
    }
  }

  private seed() {
    const now = new Date().toISOString();

    // 1. Users
    const isDevelopment = process.env.NODE_ENV !== "production";
    const configuredAdminEmail = process.env.HYDROAI_BOOTSTRAP_LOGIN_EMAIL
      ?.trim()
      .toLowerCase();
    const configuredAdminPassword = process.env.HYDROAI_BOOTSTRAP_LOGIN_PASSWORD;

    if (Boolean(configuredAdminEmail) !== Boolean(configuredAdminPassword)) {
      throw new Error(
        "HYDROAI_BOOTSTRAP_LOGIN_EMAIL and HYDROAI_BOOTSTRAP_LOGIN_PASSWORD must be set together."
      );
    }

    const adminEmail =
      configuredAdminEmail || (isDevelopment ? "admin@hydroai.local" : undefined);
    const adminPassword =
      configuredAdminPassword || (isDevelopment ? "HydroAdmin2026!" : undefined);

    if (adminEmail && adminPassword) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) {
        throw new Error("HYDROAI_BOOTSTRAP_LOGIN_EMAIL must be a valid email address.");
      }
      if (adminPassword.length < 12 || adminPassword.length > 128) {
        throw new Error("Bootstrap admin password must be between 12 and 128 characters.");
      }

      this.users.push({
        id: this.userSeq++,
        name: "Platform Admin",
        email: adminEmail,
        password_hash: bcrypt.hashSync(adminPassword, 10),
        role: "admin",
        is_active: true,
        created_at: now,
      });
    }

    const seedDemoDataset =
      isDevelopment || process.env.HYDROAI_SEED_DEMO_DATA === "true";
    if (seedDemoDataset && process.env.HYDROAI_SEED_DEMO_DATA !== "false") {
      this.users.push(
        {
          id: this.userSeq++,
          name: "Amina Wanjiku",
          email: "customer@hydroai.local",
          password_hash: bcrypt.hashSync("CustomerPass2026!", 10),
          role: "customer",
          is_active: true,
          created_at: now,
        },
        {
          id: this.userSeq++,
          name: "Rift Valley Drillers Ltd",
          email: "provider@hydroai.local",
          password_hash: bcrypt.hashSync("ProviderPass2026!", 10),
          role: "provider",
          is_active: true,
          created_at: now,
        }
      );
    }

    // 2. Initial Boreholes
    const initialBoreholes: [string, string, number, number, number, number, boolean, boolean][] = [
      ["NRB-01", "Nairobi CBD / Upper Hill", -1.292, 36.817, 195.0, 4.5, true, false],
      ["NRB-02", "Kilimani / Westlands", -1.275, 36.798, 180.0, 3.8, true, false],
      ["NRB-03", "Karen / Langata", -1.32, 36.71, 145.0, 5.2, true, true],
      ["KJD-01", "Kitengela / Athi Plains", -1.475, 36.958, 240.0, 2.4, true, true],
      ["KJD-02", "Kajiado Dry Corridor", -1.852, 36.782, 275.0, 0.3, false, true],
      ["MCK-01", "Machakos Valley", -1.517, 37.263, 160.0, 3.4, true, false],
      ["MCK-02", "Machakos Uplands", -1.545, 37.29, 210.0, 0.4, false, false],
      ["KSM-01", "Kisumu Basin", -0.0917, 34.768, 115.0, 6.0, true, false],
    ];

    for (const [code, area, lat, lon, depth, yieldM3, success, fluoride] of initialBoreholes) {
      this.boreholes.push({
        id: this.boreholeSeq++,
        site_code: code,
        area_name: area,
        latitude: lat,
        longitude: lon,
        total_depth_m: depth,
        yield_m3_hr: yieldM3,
        is_successful: success,
        high_fluoride: fluoride,
        created_at: now,
      });
    }

    // Load CSV boreholes
    const csvPaths = [
      path.resolve(process.cwd(), "data/boreholes.csv"),
      path.resolve(process.cwd(), "frontend/src/data/boreholes.csv"),
    ];
    for (const p of csvPaths) {
      if (fs.existsSync(p)) {
        try {
          const raw = fs.readFileSync(p, "utf-8");
          const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (lines.length > 1) {
            const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
            const siteIdx = headers.indexOf("site_code");
            const areaIdx = headers.indexOf("area_name");
            const latIdx = headers.indexOf("latitude");
            const lonIdx = headers.indexOf("longitude");
            const depthIdx = headers.indexOf("total_depth_m");
            const yieldIdx = headers.indexOf("yield_m3_hr");
            const succIdx = headers.indexOf("is_successful");
            const fluorIdx = headers.indexOf("high_fluoride");

            for (let i = 1; i < lines.length; i++) {
              const cols = lines[i].split(",").map((c) => c.trim());
              const code = (siteIdx >= 0 ? cols[siteIdx] : "") || `CSV-${i}`;
              if (this.boreholes.some((b) => b.site_code === code)) continue;
              const lat = parseFloat(cols[latIdx]);
              const lon = parseFloat(cols[lonIdx]);
              if (isNaN(lat) || isNaN(lon)) continue;

              this.boreholes.push({
                id: this.boreholeSeq++,
                site_code: code,
                area_name: (areaIdx >= 0 ? cols[areaIdx] : "") || "Imported Site",
                latitude: lat,
                longitude: lon,
                total_depth_m: depthIdx >= 0 && cols[depthIdx] ? parseFloat(cols[depthIdx]) : null,
                yield_m3_hr: yieldIdx >= 0 && cols[yieldIdx] ? parseFloat(cols[yieldIdx]) : null,
                is_successful: succIdx >= 0 ? cols[succIdx].toLowerCase() === "true" || cols[succIdx] === "1" : true,
                high_fluoride: fluorIdx >= 0 ? cols[fluorIdx].toLowerCase() === "true" || cols[fluorIdx] === "1" : false,
                created_at: now,
              });
            }
          }
        } catch {
          // ignore parsing error
        }
        break;
      }
    }

    // 3. Fault lines
    const initialFaults = [
      ["Ngong-Rift Lineament", "LINESTRING(36.65 -1.38, 36.88 -1.18)"],
      ["Kajiado-Athi Fracture Zone", "LINESTRING(36.75 -1.85, 37.10 -1.55)"],
      ["Machakos Basement Shear Zone", "LINESTRING(37.15 -1.62, 37.38 -1.42)"],
    ];
    for (const [name, geom] of initialFaults) {
      this.faultLines.push({
        id: this.faultLineSeq++,
        name,
        wkt_geometry: geom,
        created_at: now,
      });
    }

    // 4. Provider profile
    if (seedDemoDataset && process.env.HYDROAI_SEED_DEMO_DATA !== "false") {
      this.providers.push({
        id: crypto.randomUUID(),
        user_id: 3,
        business_name: "Rift Valley HydroDrillers Ltd",
        contact_phone: "+254 712 345 678",
        county: "Nairobi",
        service_areas: ["Nairobi", "Kajiado", "Kiambu", "Machakos"],
        services: [
          "Hydrogeological Survey",
          "Rotary Drilling",
          "Test Pumping",
          "Solar Pump Installation",
        ],
        rigs_and_equipment:
          "2x Atlas Copco DTH Rigs (up to 350m), Terrameter SAS 4000 VES",
        wra_licence_number: "WRA/DRL/0421",
        nca_registration_number: "NCA-4/W/88912",
        verification_status: "Verified",
        availability_status: "Available",
        created_at: now,
        updated_at: now,
      });
    }

    // 5. Borehole evidence
    const initialEvidence: [number, string, string, string, string, boolean, number, number, "unreviewed" | "source_supported" | "independently_verified" | "rejected", string | null, string][] = [
      [
        1,
        "wra_record",
        "Water Resources Authority (WRA)",
        "WRA-NRB-2024-019",
        "Upper Hill Completion Log",
        true,
        195.0,
        4.5,
        "independently_verified",
        "admin@hydroai.local",
        "Verified against WRA borehole registry.",
      ],
      [
        3,
        "pumping_test",
        "Karen Aquifer Consortium",
        "PT-KRN-882",
        "24-Hour Constant Discharge Test",
        true,
        145.0,
        5.2,
        "source_supported",
        null,
        "Awaiting final fluoride lab cross-check.",
      ],
      [
        5,
        "hydrogeological_survey",
        "Kajiado County Water Dept",
        "KJD-SUR-041",
        "Dry Corridor Geophysical Report",
        false,
        275.0,
        0.3,
        "unreviewed",
        null,
        "Uploaded for admin QA review.",
      ],
    ];

    for (const [boreholeId, kind, source, ref, title, outcome, depth, yieldVal, status, reviewer, notes] of initialEvidence) {
      this.evidence.push({
        id: this.evidenceSeq++,
        borehole_id: boreholeId,
        source_type: kind,
        source_name: source,
        source_reference: ref,
        source_document_title: title,
        reported_outcome: outcome,
        reported_total_depth_m: depth,
        reported_yield_m3_hr: yieldVal,
        review_status: status,
        reviewer,
        reviewed_at: status === "independently_verified" ? now : null,
        review_notes: notes,
        created_at: now,
      });
    }

    // 6. Platform settings
    const settingsRows: [string, string, string][] = [
      ["search_radius_m", "10000", "Default neighbor borehole search radius in meters"],
      ["default_map_layer", "satellite", "Default map layer on desktop and mobile (satellite | street)"],
      ["ai_confidence_threshold_pct", "65", "Minimum feasibility threshold for high-confidence siting badge"],
      ["enable_public_signup", "true", "Allow new customer and provider registrations"],
      ["enable_marketplace_quotes", "true", "Allow customers to submit drilling quote requests"],
      ["maintenance_mode", "false", "Put public site into maintenance banner mode"],
      ["platform_announcement", "HydroAI v2.5 — Satellite & Subsurface AI Active", "Banner message shown across the platform"],
      ["seed_v1", "true", "One-time sample hydrogeology seed marker"],
    ];

    for (const [key, val, desc] of settingsRows) {
      this.settings.set(key, {
        key,
        value: val,
        description: desc,
        updated_at: now,
      });
    }
  }

  // Next sequences
  nextUserId() {
    return this.userSeq++;
  }
  nextBoreholeId() {
    return this.boreholeSeq++;
  }
  nextFaultLineId() {
    return this.faultLineSeq++;
  }
  nextEvidenceId() {
    return this.evidenceSeq++;
  }
}

export const store = new InMemoryStore();
