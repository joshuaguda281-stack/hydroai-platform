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

export function createStore() {
  const created = nowIso();

  const users = [
    {
      id: 1,
      name: "Platform Admin",
      email: "admin@hydroai.local",
      password_hash: hashPassword("HydroAdmin2026!"),
      role: "admin",
      is_active: true,
      created_at: created,
    },
    {
      id: 2,
      name: "Amina Wanjiku",
      email: "customer@hydroai.local",
      password_hash: hashPassword("CustomerPass2026!"),
      role: "customer",
      is_active: true,
      created_at: created,
    },
    {
      id: 3,
      name: "Rift Valley Drillers Ltd",
      email: "provider@hydroai.local",
      password_hash: hashPassword("ProviderPass2026!"),
      role: "provider",
      is_active: true,
      created_at: created,
    },
  ];

  const sessions = new Map();

  const boreholes = [
    { id: 1, site_code: "NRB-01", area_name: "Nairobi CBD / Upper Hill", latitude: -1.292, longitude: 36.817, total_depth_m: 195.0, yield_m3_hr: 4.5, is_successful: true, high_fluoride: false, created_at: created },
    { id: 2, site_code: "NRB-02", area_name: "Kilimani / Westlands", latitude: -1.275, longitude: 36.798, total_depth_m: 180.0, yield_m3_hr: 3.8, is_successful: true, high_fluoride: false, created_at: created },
    { id: 3, site_code: "NRB-03", area_name: "Karen / Langata", latitude: -1.32, longitude: 36.71, total_depth_m: 145.0, yield_m3_hr: 5.2, is_successful: true, high_fluoride: true, created_at: created },
    { id: 4, site_code: "KJD-01", area_name: "Kitengela / Athi Plains", latitude: -1.475, longitude: 36.958, total_depth_m: 240.0, yield_m3_hr: 2.4, is_successful: true, high_fluoride: true, created_at: created },
    { id: 5, site_code: "KJD-02", area_name: "Kajiado Dry Corridor", latitude: -1.852, longitude: 36.782, total_depth_m: 275.0, yield_m3_hr: 0.3, is_successful: false, high_fluoride: true, created_at: created },
    { id: 6, site_code: "MCK-01", area_name: "Machakos Valley", latitude: -1.517, longitude: 37.263, total_depth_m: 160.0, yield_m3_hr: 3.4, is_successful: true, high_fluoride: false, created_at: created },
    { id: 7, site_code: "MCK-02", area_name: "Machakos Uplands", latitude: -1.545, longitude: 37.29, total_depth_m: 210.0, yield_m3_hr: 0.4, is_successful: false, high_fluoride: false, created_at: created },
    { id: 8, site_code: "KSM-01", area_name: "Kisumu Basin", latitude: -0.0917, longitude: 34.768, total_depth_m: 115.0, yield_m3_hr: 6.0, is_successful: true, high_fluoride: false, created_at: created },
  ];

  const existingCodes = new Set(boreholes.map((b) => b.site_code));
  for (const row of loadCsvBoreholes()) {
    if (!existingCodes.has(row.site_code)) {
      boreholes.push({
        id: boreholes.length + 1,
        ...row,
        created_at: created,
      });
      existingCodes.add(row.site_code);
    }
  }

  const faultLines = [
    { id: 1, name: "Ngong-Rift Lineament", wkt_geometry: "LINESTRING(36.65 -1.38, 36.88 -1.18)", created_at: created },
    { id: 2, name: "Kajiado-Athi Fracture Zone", wkt_geometry: "LINESTRING(36.75 -1.85, 37.10 -1.55)", created_at: created },
    { id: 3, name: "Machakos Basement Shear Zone", wkt_geometry: "LINESTRING(37.15 -1.62, 37.38 -1.42)", created_at: created },
  ];

  const providerProfiles = [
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

  const quoteRequests = [];

  const boreholeEvidence = [
    {
      id: 1,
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
      id: 2,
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
      id: 3,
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

  const platformSettings = [
    {
      key: "search_radius_m",
      value: "10000",
      description: "Default PostGIS neighbor borehole search radius in meters",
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

  const auditLogs = [];

  const counters = {
    users: users.length,
    boreholes: boreholes.length,
    faultLines: faultLines.length,
    boreholeEvidence: boreholeEvidence.length,
    auditLogs: 0,
  };

  return {
    users,
    sessions,
    boreholes,
    faultLines,
    providerProfiles,
    quoteRequests,
    boreholeEvidence,
    platformSettings,
    auditLogs,
    counters,
  };
}
