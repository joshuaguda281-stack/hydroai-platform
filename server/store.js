import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = crypto.scryptSync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `scrypt$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
}

export function verifyPassword(password, storedHash) {
  try {
    const parts = String(storedHash).split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const salt = Buffer.from(parts[1], "hex");
    const expectedKey = Buffer.from(parts[2], "hex");
    const actualKey = crypto.scryptSync(password, salt, expectedKey.length, {
      N: 16384,
      r: 8,
      p: 1,
    });
    return (
      actualKey.length === expectedKey.length &&
      crypto.timingSafeEqual(actualKey, expectedKey)
    );
  } catch {
    return false;
  }
}

export function haversineDistanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function pointToLineStringDistanceM(lat, lon, wkt) {
  const match = String(wkt || "").match(/LINESTRING\s*\(([^)]+)\)/i);
  if (!match) return null;
  const pts = match[1]
    .split(",")
    .map((pair) => pair.trim().split(/\s+/).map(Number))
    .filter((coords) => coords.length >= 2 && coords.every(Number.isFinite));
  if (pts.length < 2) return null;

  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const mPerDegLat = 111320.0;
  const mPerDegLon = 111320.0 * cosLat;

  const toXY = (ptLon, ptLat) => [
    (ptLon - lon) * mPerDegLon,
    (ptLat - lat) * mPerDegLat,
  ];

  let minDist = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = toXY(pts[i][0], pts[i][1]);
    const [bx, by] = toXY(pts[i + 1][0], pts[i + 1][1]);
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lenSq));
    }
    const px = ax + t * dx;
    const py = ay + t * dy;
    const dist = Math.hypot(px, py);
    if (dist < minDist) minDist = dist;
  }

  return Number.isFinite(minDist) ? Math.round(minDist * 10) / 10 : null;
}

function loadCsvBoreholes() {
  const candidates = [
    path.join(ROOT_DIR, "data", "boreholes.csv"),
    path.join(ROOT_DIR, "frontend", "src", "data", "boreholes.csv"),
  ];
  for (const csvPath of candidates) {
    if (!fs.existsSync(csvPath)) continue;
    try {
      const text = fs.readFileSync(csvPath, "utf-8");
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) continue;
      const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
      const rows = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",").map((c) => c.trim());
        const obj = {};
        headers.forEach((h, idx) => {
          obj[h] = cols[idx];
        });
        const lat = parseFloat(obj.latitude);
        const lon = parseFloat(obj.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        rows.push({
          site_code: obj.site_code || `CSV-${i}`,
          area_name: obj.area_name || "Imported Site",
          latitude: lat,
          longitude: lon,
          total_depth_m: obj.total_depth_m ? parseFloat(obj.total_depth_m) : null,
          yield_m3_hr: obj.yield_m3_hr ? parseFloat(obj.yield_m3_hr) : null,
          is_successful: ["true", "1", "yes"].includes(
            String(obj.is_successful || "true").toLowerCase()
          ),
          high_fluoride: ["true", "1", "yes"].includes(
            String(obj.high_fluoride || "false").toLowerCase()
          ),
        });
      }
      return rows;
    } catch {
      // Ignore malformed CSV
    }
  }
  return [];
}

function nowIso() {
  return new Date().toISOString();
}

// --- Seed dataset builders (shared by the in-memory fallback and Postgres) ---

export function buildSeedUsers(created) {
  return [
    {
      name: "Platform Admin",
      email: "admin@hydroai.local",
      password_hash: hashPassword("HydroAdmin2026!"),
      google_sub: null,
      role: "admin",
      is_active: true,
      created_at: created,
    },
    {
      name: "Amina Wanjiku",
      email: "customer@hydroai.local",
      password_hash: hashPassword("CustomerPass2026!"),
      google_sub: null,
      role: "customer",
      is_active: true,
      created_at: created,
    },
    {
      name: "Rift Valley Drillers Ltd",
      email: "provider@hydroai.local",
      password_hash: hashPassword("ProviderPass2026!"),
      google_sub: null,
      role: "provider",
      is_active: true,
      created_at: created,
    },
  ];
}

export function buildSeedBoreholes(created) {
  const boreholes = [
    { site_code: "NRB-01", area_name: "Nairobi CBD / Upper Hill", latitude: -1.292, longitude: 36.817, total_depth_m: 195.0, yield_m3_hr: 4.5, is_successful: true, high_fluoride: false },
    { site_code: "NRB-02", area_name: "Kilimani / Westlands", latitude: -1.275, longitude: 36.798, total_depth_m: 180.0, yield_m3_hr: 3.8, is_successful: true, high_fluoride: false },
    { site_code: "NRB-03", area_name: "Karen / Langata", latitude: -1.32, longitude: 36.71, total_depth_m: 145.0, yield_m3_hr: 5.2, is_successful: true, high_fluoride: true },
    { site_code: "KJD-01", area_name: "Kitengela / Athi Plains", latitude: -1.475, longitude: 36.958, total_depth_m: 240.0, yield_m3_hr: 2.4, is_successful: true, high_fluoride: true },
    { site_code: "KJD-02", area_name: "Kajiado Dry Corridor", latitude: -1.852, longitude: 36.782, total_depth_m: 275.0, yield_m3_hr: 0.3, is_successful: false, high_fluoride: true },
    { site_code: "MCK-01", area_name: "Machakos Valley", latitude: -1.517, longitude: 37.263, total_depth_m: 160.0, yield_m3_hr: 3.4, is_successful: true, high_fluoride: false },
    { site_code: "MCK-02", area_name: "Machakos Uplands", latitude: -1.545, longitude: 37.29, total_depth_m: 210.0, yield_m3_hr: 0.4, is_successful: false, high_fluoride: false },
    { site_code: "KSM-01", area_name: "Kisumu Basin", latitude: -0.0917, longitude: 34.768, total_depth_m: 115.0, yield_m3_hr: 6.0, is_successful: true, high_fluoride: false },
  ].map((row) => ({ ...row, created_at: created }));

  const existingCodes = new Set(boreholes.map((b) => b.site_code));
  for (const row of loadCsvBoreholes()) {
    if (!existingCodes.has(row.site_code)) {
      boreholes.push({ ...row, created_at: created });
      existingCodes.add(row.site_code);
    }
  }
  return boreholes;
}

export function buildSeedFaultLines(created) {
  return [
    { name: "Ngong-Rift Lineament", wkt_geometry: "LINESTRING(36.65 -1.38, 36.88 -1.18)", created_at: created },
    { name: "Kajiado-Athi Fracture Zone", wkt_geometry: "LINESTRING(36.75 -1.85, 37.10 -1.55)", created_at: created },
    { name: "Machakos Basement Shear Zone", wkt_geometry: "LINESTRING(37.15 -1.62, 37.38 -1.42)", created_at: created },
  ];
}

export function buildSeedProviderProfiles(created) {
  return [
    {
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
      created_at: created,
      updated_at: created,
    },
  ];
}

export function buildSeedBoreholeEvidence(created) {
  return [
    {
      borehole_id: 1,
      source_type: "wra_record",
      source_name: "Water Resources Authority (WRA)",
      source_reference: "WRA-NRB-2024-019",
      source_document_title: "Upper Hill Completion Log",
      source_date: null,
      reported_outcome: true,
      reported_total_depth_m: 195.0,
      reported_yield_m3_hr: 4.5,
      reported_water_level_m: null,
      reported_static_water_level_m: null,
      reported_ec_us_cm: null,
      reported_tds_mg_l: null,
      review_status: "independently_verified",
      reviewer: "admin@hydroai.local",
      reviewed_at: created,
      review_notes: "Verified against WRA borehole registry.",
      created_at: created,
    },
    {
      borehole_id: 3,
      source_type: "pumping_test",
      source_name: "Karen Aquifer Consortium",
      source_reference: "PT-KRN-882",
      source_document_title: "24-Hour Constant Discharge Test",
      source_date: null,
      reported_outcome: true,
      reported_total_depth_m: 145.0,
      reported_yield_m3_hr: 5.2,
      reported_water_level_m: null,
      reported_static_water_level_m: null,
      reported_ec_us_cm: null,
      reported_tds_mg_l: null,
      review_status: "source_supported",
      reviewer: null,
      reviewed_at: null,
      review_notes: "Awaiting final fluoride lab cross-check.",
      created_at: created,
    },
    {
      borehole_id: 5,
      source_type: "hydrogeological_survey",
      source_name: "Kajiado County Water Dept",
      source_reference: "KJD-SUR-041",
      source_document_title: "Dry Corridor Geophysical Report",
      source_date: null,
      reported_outcome: false,
      reported_total_depth_m: 275.0,
      reported_yield_m3_hr: 0.3,
      reported_water_level_m: null,
      reported_static_water_level_m: null,
      reported_ec_us_cm: null,
      reported_tds_mg_l: null,
      review_status: "unreviewed",
      reviewer: null,
      reviewed_at: null,
      review_notes: "Uploaded for admin QA review.",
      created_at: created,
    },
  ];
}

export function buildSeedPlatformSettings(created) {
  return [
    {
      key: "search_radius_m",
      value: "10000",
      description: "Default neighbor borehole search radius in meters",
      updated_at: created,
    },
    {
      key: "default_map_layer",
      value: "satellite",
      description: "Default map layer on desktop and mobile (satellite | street)",
      updated_at: created,
    },
    {
      key: "ai_confidence_threshold_pct",
      value: "65",
      description: "Minimum feasibility threshold for high-confidence siting badge",
      updated_at: created,
    },
    {
      key: "enable_public_signup",
      value: "true",
      description: "Allow new customer and provider registrations",
      updated_at: created,
    },
    {
      key: "enable_marketplace_quotes",
      value: "true",
      description: "Allow customers to submit drilling quote requests",
      updated_at: created,
    },
    {
      key: "maintenance_mode",
      value: "false",
      description: "Put public site into maintenance banner mode",
      updated_at: created,
    },
    {
      key: "platform_announcement",
      value: "HydroAI v2.5 — Satellite & Subsurface AI Active",
      description: "Banner message shown across the platform",
      updated_at: created,
    },
  ];
}

// Model registry shared by both store backends: maps admin model names to
// store array keys and primary keys, and describes how rows persist.
export const STORE_MODELS = {
  users: { arrayKey: "users", pk: "id", serial: true },
  boreholes: { arrayKey: "boreholes", pk: "id", serial: true },
  fault_lines: { arrayKey: "faultLines", pk: "id", serial: true },
  providers: { arrayKey: "providerProfiles", pk: "id", serial: false },
  quotes: { arrayKey: "quoteRequests", pk: "id", serial: false },
  evidence: { arrayKey: "boreholeEvidence", pk: "id", serial: true },
  settings: { arrayKey: "platformSettings", pk: "key", serial: false },
  audit_logs: { arrayKey: "auditLogs", pk: "id", serial: true },
};

function nextSerialId(store, model) {
  const counters = store.counters;
  switch (model) {
    case "users":
      counters.users += 1;
      return counters.users;
    case "boreholes":
      counters.boreholes += 1;
      return counters.boreholes;
    case "fault_lines":
      counters.faultLines += 1;
      return counters.faultLines;
    case "evidence":
      counters.boreholeEvidence += 1;
      return counters.boreholeEvidence;
    case "audit_logs":
      counters.auditLogs += 1;
      return counters.auditLogs;
    default:
      return crypto.randomUUID().slice(0, 8);
  }
}

// In-memory store: used when DATABASE_URL is absent so local development and
// CI smoke tests keep working without Postgres. Exposes the same persistence
// interface (insertRow/saveRow/deleteRow/createSession/dropSession) as the
// Postgres-backed store in postgres.js.
export function createStore() {
  const created = nowIso();

  const users = buildSeedUsers(created).map((u, idx) => ({ id: idx + 1, ...u }));
  const boreholes = buildSeedBoreholes(created).map((b, idx) => ({ id: idx + 1, ...b }));
  const faultLines = buildSeedFaultLines(created).map((f, idx) => ({ id: idx + 1, ...f }));
  const providerProfiles = buildSeedProviderProfiles(created);
  const boreholeEvidence = buildSeedBoreholeEvidence(created).map((e, idx) => ({ id: idx + 1, ...e }));
  const platformSettings = buildSeedPlatformSettings(created);

  const store = {
    mode: "in_memory_node",
    users,
    sessions: new Map(),
    boreholes,
    faultLines,
    providerProfiles,
    quoteRequests: [],
    boreholeEvidence,
    platformSettings,
    auditLogs: [],
    counters: {
      users: users.length,
      boreholes: boreholes.length,
      faultLines: faultLines.length,
      boreholeEvidence: boreholeEvidence.length,
      auditLogs: 0,
    },
  };

  const collectionFor = (model) => {
    const meta = STORE_MODELS[model];
    return meta ? store[meta.arrayKey] : null;
  };

  store.insertRow = (model, row) => {
    const collection = collectionFor(model);
    if (!collection) throw new Error(`Unknown store model '${model}'.`);
    const meta = STORE_MODELS[model];
    if (meta.pk === "key") {
      const existing = collection.find((r) => r.key === row.key);
      if (existing) {
        Object.assign(existing, row);
        return existing;
      }
      collection.push(row);
      return row;
    }
    if (meta.serial && row.id === undefined) {
      row.id = nextSerialId(store, model);
    }
    collection.push(row);
    return row;
  };

  store.saveRow = async () => {};

  store.deleteRow = async (model, pkValue) => {
    const collection = collectionFor(model);
    const meta = STORE_MODELS[model];
    if (!collection || !meta) return 0;
    const idx = collection.findIndex((r) => String(r[meta.pk]) === String(pkValue));
    if (idx === -1) return 0;
    collection.splice(idx, 1);
    return 1;
  };

  store.createSession = (userId) => {
    const now = Date.now();
    for (const [k, s] of store.sessions.entries()) {
      if (s.expiresAt <= now) store.sessions.delete(k);
    }
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    store.sessions.set(tokenHash, {
      userId,
      expiresAt: now + SESSION_TTL_MS,
    });
    return Promise.resolve(token);
  };

  store.dropSession = (tokenHash) => {
    store.sessions.delete(tokenHash);
    return Promise.resolve();
  };

  return store;
}

const SESSION_TTL_HOURS = Math.min(
  720,
  Math.max(1, Number(process.env.HYDROAI_SESSION_TTL_HOURS || 168))
);
const SESSION_TTL_MS = SESSION_TTL_HOURS * 3600 * 1000;
