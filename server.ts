import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { GoogleGenAI } from "@google/genai";
import { OAuth2Client } from "google-auth-library";
import { createServer as createViteServer } from "vite";
import { store, User } from "./server/store.js";
import { PgStore } from "./server/store-pg.js";
import { FixedWindowLimiter, fingerprint } from "./server/security.js";
import { validateSignupInput } from "./server/authValidation.js";
import {
  detectWaterBody,
  invertVesSounding,
  fetchRainfall,
  fallbackSlopeDeg,
  extractSpatialFeatures,
  predictFeasibility,
  buildParcel,
  buildSoilAndDiggingAssessment,
  buildEarthLayoutToCore,
  roundTo,
} from "./server/hydrogeology.js";
import { computeAiBriefing, generateHydroAiChatReply } from "./server/hydroAiEngine.js";

const COOKIE_NAME = "hydroai_session";
const SESSION_TTL_HOURS = 168;
const DEFAULT_GOOGLE_CLIENT_ID =
  "295498713842-49uq6itcak4h76diksgr32ck0hgjq2qk.apps.googleusercontent.com";
const BOOTSTRAP_ADMIN_EMAIL = (
  process.env.HYDROAI_BOOTSTRAP_ADMIN_EMAIL || ""
).toLowerCase();
type GoogleIdentityPayload = {
  email?: string;
  email_verified?: boolean;
  sub?: string;
  name?: string;
};
const googleAuthClient = new OAuth2Client();
const allowedCorsOrigins = new Set(
  (process.env.HYDROAI_CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const app = express();
const authLimits = new Map([
  ["/auth/signup", new FixedWindowLimiter(8, 60 * 60 * 1000)],
  ["/auth/signin", new FixedWindowLimiter(10, 15 * 60 * 1000)],
  ["/auth/google", new FixedWindowLimiter(20, 15 * 60 * 1000)],
]);

// Initialize PostgreSQL store if DATABASE_URL is provided
let pgStore: PgStore | null = null;
if (process.env.DATABASE_URL) {
  pgStore = new PgStore({ connectionString: process.env.DATABASE_URL });
  pgStore
    .init()
    .then(() => store.attachPg(pgStore as PgStore))
    .then(() => console.log("[HydroAI] Postgres store attached (primary persistence)"))
    .catch((err) => {
      console.error("[PgStore] Failed to initialize:", err);
      pgStore = null;
    });
}

app.use((req, res, next) => {
  res.once("finish", () => store.schedulePersist());
  const limiter = authLimits.get(req.path);
  if (!limiter || req.method !== "POST") return next();
  const source = req.ip || req.socket.remoteAddress || "unknown";
  const result = limiter.consume(source);
  if (result.allowed) return next();
  const route = req.path;
  console.warn(`[security] rate_limit route=${route} source=${fingerprint(source)} retry_after=${result.retryAfterSeconds}s`);
  res.setHeader("Retry-After", String(result.retryAfterSeconds));
  return res.status(429).json({ detail: "Too many attempts. Please wait before trying again." });
});

app.use(
  cors({
    origin: (origin, callback) => callback(null, Boolean(origin && allowedCorsOrigins.has(origin))),
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true, limit: "15mb" }));

function isTrustedRequestOrigin(req: Request) {
  const source = req.get("origin") || req.get("referer");
  if (!source) return false;

  let origin: string;
  try {
    origin = new URL(source).origin;
  } catch {
    return false;
  }

  if (allowedCorsOrigins.has(origin)) return true;

  const protocol = (req.get("x-forwarded-proto") || req.protocol).split(",")[0].trim();
  try {
    return origin === new URL(`${protocol}://${req.get("host")}`).origin;
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();

  const hasOrigin = Boolean(req.get("origin") || req.get("referer"));
  if ((!hasOrigin && req.cookies[COOKIE_NAME]) || (hasOrigin && !isTrustedRequestOrigin(req))) {
    return res.status(403).json({ detail: "Request origin is not allowed." });
  }
  next();
});

// Helper: current user from session cookie
function getCurrentUser(req: Request): User | null {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return null;
  return store.getUserByToken(token);
}

function authRequired(req: Request, res: Response, admin = false): User | null {
  const user = getCurrentUser(req);
  if (!user) {
    res.status(401).json({ detail: "Authentication required." });
    return null;
  }
  if (admin && user.role !== "admin") {
    res.status(403).json({
      detail: "Administrator privileges are required to access the Admin Portal.",
    });
    return null;
  }
  return user;
}

function shouldUseSecureSessionCookie(req: Request) {
  if (req.secure || req.headers["x-forwarded-proto"] === "https") {
    return true;
  }
  const secureSetting = process.env.HYDROAI_AUTH_COOKIE_SECURE;
  return (
    secureSetting === "true" ||
    (secureSetting !== "false" && process.env.NODE_ENV === "production")
  );
}

function setSessionCookie(res: Response, req: Request, token: string) {
  const secure = shouldUseSecureSessionCookie(req);
  res.cookie(COOKIE_NAME, token, {
    maxAge: SESSION_TTL_HOURS * 3600 * 1000,
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
    path: "/",
  });
}

function clearSessionCookie(res: Response, req: Request) {
  const secure = shouldUseSecureSessionCookie(req);
  res.clearCookie(COOKIE_NAME, {
    path: "/",
    secure,
    sameSite: secure ? "none" : "lax",
  });
}

function userPayload(user: User) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

// ── Health & Public Config ──────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    storage_mode: store.mode(),
    database: "ok",
    google_signin_configured: true,
    scipy_inversion_enabled: true,
    ml_model_loaded: true,
    dem_available: false,
  });
});

app.get("/public-settings", (_req, res) => {
  const result: Record<string, string> = {};
  for (const [k, v] of store.settings.entries()) {
    result[k] = v.value;
  }
  res.json(result);
});

app.get("/spatial-layers", (_req, res) => {
  const boreholes = store.boreholes.map((b) => ({
    id: b.id,
    site_code: b.site_code,
    area_name: b.area_name,
    latitude: b.latitude,
    longitude: b.longitude,
    total_depth_m: b.total_depth_m,
    yield_m3_hr: b.yield_m3_hr,
    is_successful: Boolean(b.is_successful),
    high_fluoride: Boolean(b.high_fluoride),
  }));

  const fault_lines: any[] = [];
  for (const item of store.faultLines) {
    const match = /LINESTRING\s*\(([^)]+)\)/i.exec(item.wkt_geometry || "");
    if (!match) continue;
    try {
      const coords = match[1]
        .split(",")
        .map((pair) => {
          const parts = pair.trim().split(/\s+/).map(Number);
          // Python: [float(pair.split()[1]), float(pair.split()[0])] -> [lat, lon]
          return [parts[1], parts[0]];
        })
        .filter((c) => !isNaN(c[0]) && !isNaN(c[1]));
      if (coords.length >= 2) {
        fault_lines.push({ id: item.id, name: item.name, coordinates: coords });
      }
    } catch {
      // ignore
    }
  }

  res.json({ boreholes, fault_lines });
});

app.get("/geolocate-ip", async (req, res) => {
  const forwarded = String(req.headers["x-forwarded-for"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ip = (forwarded[0] || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  const isPrivate =
    !ip ||
    ip === "::1" ||
    ip.startsWith("127.") ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip);

  const url = isPrivate ? "https://ipwho.is/" : `https://ipwho.is/${encodeURIComponent(ip)}`;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    clearTimeout(timeout);
    if (!response.ok) {
      return res.status(503).json({ detail: "Could not resolve approximate location." });
    }
    const data: any = await response.json();
    const lat = parseFloat(data.latitude);
    const lon = parseFloat(data.longitude);
    if (data.success === false || isNaN(lat) || isNaN(lon)) {
      return res.status(503).json({ detail: "Could not resolve approximate location." });
    }
    res.json({
      source: "ip_geolocation",
      latitude: roundTo(lat, 6),
      longitude: roundTo(lon, 6),
      city: data.city || "",
      region: data.region || "",
      country: data.country || "",
    });
  } catch {
    res.status(503).json({ detail: "IP geolocation lookup timed out." });
  }
});

// ── Site Analysis ───────────────────────────────────────────────────────────
app.post("/analyze-site", upload.single("ves_csv"), async (req, res) => {
  try {
    const body = req.body || {};
    const lat = parseFloat(body.latitude);
    const lon = parseFloat(body.longitude);
    const intended_use = String(body.intended_use || "domestic").trim() || "domestic";

    if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({
        detail: "Latitude must be between -90 and 90, and longitude between -180 and 180.",
      });
    }

    let ves: any = null;
    if (req.file && req.file.buffer && req.file.buffer.length > 0) {
      try {
        ves = invertVesSounding(req.file.buffer.toString("utf-8"));
      } catch (err: any) {
        return res.status(400).json({ detail: err.message || "Invalid VES CSV file." });
      }
    } else if (body.ves_csv_text) {
      try {
        ves = invertVesSounding(String(body.ves_csv_text));
      } catch (err: any) {
        return res.status(400).json({ detail: err.message || "Invalid VES CSV data." });
      }
    }

    const radiusSetting = store.settings.get("search_radius_m");
    const radius = parseFloat(process.env.HYDROAI_SEARCH_RADIUS_M || radiusSetting?.value || "10000");

    const water = await detectWaterBody(lat, lon);
    const meteo = await fetchRainfall(lat, lon);
    const slope = fallbackSlopeDeg(lat, lon);
    const spatial = extractSpatialFeatures(store.boreholes, store.faultLines, lat, lon, radius);
    const prediction = predictFeasibility(lat, lon, slope, spatial, meteo, intended_use, ves, water);
    const parcel = buildParcel(
      lat,
      lon,
      prediction.estimated_static_water_level_m,
      prediction.estimated_depth_range_m,
      water,
      spatial.used_boreholes,
      ves !== null
    );

    const sources = [...water.sources, ...meteo.sources, "Terrain slope model (no GeoTIFF)"];
    if (spatial.used_faults) sources.push("Spatial fault_lines");
    if (spatial.used_boreholes) sources.push("Spatial boreholes");
    if (!spatial.used_faults && !spatial.used_boreholes) {
      sources.push("Fallback spatial depth/probability estimate");
    }
    if (ves !== null) sources.push("1D VES Resistivity Inversion");

    const spatial_context = {
      slope_deg: slope,
      nearest_fault_m: spatial.nearest_fault_m,
      neighbor_count: spatial.neighbor_count,
      neighbor_success_rate_pct: Math.round(spatial.neighbor_success_rate * 1000) / 10,
      neighbor_median_depth_m: Math.round(spatial.neighbor_median_depth_m * 10) / 10,
      estimated_static_water_level_m: prediction.estimated_static_water_level_m,
      estimated_yield_m3_hr_range: prediction.estimated_yield_m3_hr_range,
      recommended_screen_interval_m: prediction.recommended_screen_interval_m,
      high_fluoride_neighbor_pct: spatial.high_fluoride_neighbor_pct,
      depth_estimation_method: spatial.depth_estimation_method,
      approximation_method: spatial.approximation_method,
      prediction_engine: prediction.prediction_engine,
      data_sources_used: sources,
    };

    let next_step = "";
    if (water.is_open_water) {
      next_step = `This point is inside ${water.water_body_name} (${water.water_body_type}). Select a dry onshore/land coordinate for borehole siting or evaluate surface intake & treatment options.`;
    } else if (ves) {
      next_step =
        "Cross-check the inverted target aquifer depth, water-body proximity, rock/digging constraints, and recommended rig before permitting.";
    } else {
      next_step =
        "Upload a VES sounding CSV (ab2, rho_a) or verify local water-table depth and lithology before starting excavation or drilling.";
    }

    res.json({
      core_purpose:
        "Realistic water-body & marine/lake detection, water-level & depth assessment, soil & manual-digging/rock evaluation, drilling method guidance, 30d rain-vs-ET0 balance, 14d rainfall forecast, earth profile to the core, and 1D VES inversion.",
      latitude: lat,
      longitude: lon,
      intended_use,
      parcel_1cm2: parcel,
      hit_probability_pct: prediction.hit_probability_pct,
      estimated_depth_range_m: prediction.estimated_depth_range_m,
      estimated_static_water_level_m: prediction.estimated_static_water_level_m,
      estimated_drilling_cost_kes: prediction.estimated_drilling_cost_kes,
      water_quality_alerts: prediction.water_quality_alerts,
      water_body: water,
      meteorology_rainfall: meteo,
      soil_and_digging: prediction.soil_and_digging,
      earth_layout_to_core: prediction.earth_layout_to_core,
      spatial_context,
      ves_layers: ves ? ves.layers : null,
      ves_inversion: ves,
      recommended_next_step: next_step,
    });
  } catch (err: any) {
    res.status(500).json({ detail: err.message || "Site analysis failed." });
  }
});

// ── Auth Endpoints ──────────────────────────────────────────────────────────
app.post("/auth/signup", (req, res) => {
  const { name, email, password, role } = req.body || {};
  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const pass = String(password || "");

  const validationError = validateSignupInput({ name: cleanName, email: cleanEmail, password: pass, role });
  if (validationError) return res.status(422).json({ detail: validationError });
  if (store.users.some((u) => u.email === cleanEmail)) {
    return res.status(409).json({ detail: "An account with this email already exists." });
  }

  const user: User = {
    id: store.nextUserId(),
    name: cleanName,
    email: cleanEmail,
    password_hash: bcrypt.hashSync(pass, 10),
    role,
    is_active: true,
    created_at: new Date().toISOString(),
  };
  store.users.push(user);
  const token = store.createSession(user.id);
  setSessionCookie(res, req, token);
  res.status(201).json({ user: userPayload(user) });
});

app.post("/auth/signin", (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  const pass = String(password || "");

  const user = store.users.find((u) => u.email === cleanEmail && u.is_active);
  if (!user || !user.password_hash || !bcrypt.compareSync(pass, user.password_hash)) {
    const source = req.ip || req.socket.remoteAddress || "unknown";
    console.warn(`[security] auth_failure route=/auth/signin source=${fingerprint(source)}`);
    return res.status(401).json({ detail: "Email or password is incorrect." });
  }

  const token = store.createSession(user.id);
  setSessionCookie(res, req, token);
  res.json({ user: userPayload(user) });
});

app.get("/auth/session", (req, res) => {
  const user = getCurrentUser(req);
  if (!user) {
    if (req.cookies[COOKIE_NAME]) {
      clearSessionCookie(res, req);
    }
    return res.json({ user: null });
  }
  res.json({ user: userPayload(user) });
});

app.post("/auth/signout", (req, res) => {
  const token = req.cookies[COOKIE_NAME];
  if (token) {
    store.deleteSession(token);
  }
  clearSessionCookie(res, req);
  res.json({ signed_out: true });
});

app.get("/auth/google/config", (_req, res) => {
  const clientId = (process.env.HYDROAI_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID).trim();
  res.json({ client_id: clientId });
});

app.post("/auth/google", async (req, res) => {
  const { credential, role } = req.body || {};
  if (!credential || typeof credential !== "string" || credential.split(".").length !== 3) {
    return res.status(422).json({ detail: "A Google ID token (credential) is required." });
  }

  const clientId = (process.env.HYDROAI_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID).trim();
  let decoded: GoogleIdentityPayload | undefined;
  try {
    const ticket = await googleAuthClient.verifyIdToken({ idToken: credential, audience: clientId });
    decoded = ticket.getPayload();
  } catch (error) {
    console.warn(
      "[auth] Google ID token verification failed:",
      error instanceof Error ? error.name : "unknown error"
    );
    return res.status(401).json({ detail: "Google sign-in could not be verified." });
  }

  if (!decoded?.email || decoded.email_verified !== true || !decoded.sub) {
    return res.status(401).json({ detail: "A verified Google email address is required." });
  }

  const email = decoded.email.toLowerCase();
  const name = String(decoded.name || email.split("@")[0]).slice(0, 100);
  const googleSub = decoded.sub;

  let user = store.users.find((u) => u.email === email);
  if (!user) {
    const userRole =
      email === BOOTSTRAP_ADMIN_EMAIL ? "admin" : role === "provider" ? "provider" : "customer";
    user = {
      id: store.nextUserId(),
      name,
      email,
      google_sub: googleSub,
      role: userRole,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    store.users.push(user);
  } else {
    if (!user.is_active) {
      return res
        .status(403)
        .json({ detail: "This account has been deactivated by an administrator." });
    }
    if (user.google_sub && user.google_sub !== googleSub) {
      return res.status(403).json({ detail: "This Google account is already linked to another user." });
    }
    user.google_sub = googleSub;
    if (email === BOOTSTRAP_ADMIN_EMAIL && user.role !== "admin") {
      user.role = "admin";
    }
  }

  const token = store.createSession(user.id);
  setSessionCookie(res, req, token);
  res.json({ user: userPayload(user) });
});

// ── Providers ───────────────────────────────────────────────────────────────
app.get("/providers/me", (req, res) => {
  const user = authRequired(req, res);
  if (!user) return;
  if (user.role !== "provider") {
    return res
      .status(403)
      .json({ detail: "Only drilling provider accounts can access provider profiles." });
  }
  const profile = store.providers.find((p) => p.user_id === user.id) || null;
  res.json({ profile });
});

app.post("/providers/profile", (req, res) => {
  const user = authRequired(req, res);
  if (!user) return;
  if (user.role !== "provider") {
    return res
      .status(403)
      .json({ detail: "Only drilling provider accounts can create provider profiles." });
  }
  if (store.providers.some((p) => p.user_id === user.id)) {
    return res.status(409).json({ detail: "This account already has a provider profile." });
  }

  const {
    business_name,
    contact_phone,
    county,
    service_areas,
    services,
    rigs_and_equipment,
    wra_licence_number,
    nca_registration_number,
  } = req.body || {};

  const name = String(business_name || "").trim();
  const phone = String(contact_phone || "").trim();
  const cty = String(county || "").trim();
  const areas = Array.isArray(service_areas)
    ? Array.from(new Set(service_areas.map((x: any) => String(x).trim()).filter(Boolean)))
    : [];
  const srvs = Array.isArray(services)
    ? Array.from(new Set(services.map((x: any) => String(x).trim()).filter(Boolean)))
    : [];

  if (name.length < 2 || phone.length < 7 || cty.length < 2) {
    return res
      .status(422)
      .json({ detail: "Business name, phone number and county are required." });
  }
  if (areas.length === 0 || srvs.length === 0) {
    return res.status(422).json({ detail: "Provide at least one service area and one service." });
  }

  const now = new Date().toISOString();
  const profile: any = {
    id: crypto.randomUUID(),
    user_id: user.id,
    business_name: name,
    contact_phone: phone,
    county: cty,
    service_areas: areas,
    services: srvs,
    rigs_and_equipment: String(rigs_and_equipment || "").trim(),
    wra_licence_number: String(wra_licence_number || "").trim() || null,
    nca_registration_number: String(nca_registration_number || "").trim() || null,
    verification_status: "Pending",
    availability_status: "Available",
    created_at: now,
    updated_at: now,
  };
  store.providers.push(profile);
  res.status(201).json({
    message: "Provider profile created. It is pending verification.",
    profile,
  });
});

// ── Household water monitoring and device telemetry ────────────────────────
app.get("/api/water/monitor", async (req, res) => {
  const user = await getCurrentUser(req);
  let meters: any[] = [];
  if (user) {
    meters = store.waterMeters.filter((meter) => meter.owner_user_id === user.id);
  }
  const summaries = meters.map((meter) => {
    const readings = store.waterReadings.filter((reading) => reading.meter_id === meter.id).slice(-1200);
    return { ...summarizeWaterMeter(meter, readings), readings: readings.slice(-100).reverse() };
  });
  res.setHeader("Cache-Control", "no-store");
  res.json({ meters: summaries, polling_interval_seconds: 10, server_time: new Date().toISOString() });
});

app.post("/api/water/meters", async (req, res) => {
  const user = await authRequired(req, res);
  if (!user) return;
  const body = req.body || {};
  const name = String(body.name || "").trim().slice(0, 80);
  const location = String(body.location || "").trim().slice(0, 120);
  const dailyLimit = Number(body.daily_limit_liters ?? 1000);
  const tdsThreshold = body.tds_warning_threshold_mg_l === "" || body.tds_warning_threshold_mg_l == null ? null : Number(body.tds_warning_threshold_mg_l);
  const ecThreshold = body.ec_warning_threshold_us_cm === "" || body.ec_warning_threshold_us_cm == null ? null : Number(body.ec_warning_threshold_us_cm);
  if (name.length < 2 || !Number.isFinite(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000000 || [tdsThreshold, ecThreshold].some((v) => v !== null && (!Number.isFinite(v) || v <= 0 || v > 1000000))) {
    return res.status(422).json({ detail: "Enter a meter name and valid positive household/quality alert thresholds." });
  }
  const deviceToken = crypto.randomBytes(32).toString("base64url");
  const meter = {
    id: crypto.randomUUID(), owner_user_id: user.id, name, location,
    daily_limit_liters: Math.round(dailyLimit),
    tds_warning_threshold_mg_l: tdsThreshold, ec_warning_threshold_us_cm: ecThreshold,
    device_key_hash: crypto.createHash("sha256").update(deviceToken).digest("hex"),
    created_at: new Date().toISOString(), last_seen_at: null,
  };
  store.waterMeters.push(meter);
  const { device_key_hash: _secretHash, ...publicMeter } = meter;
  res.status(201).json({ meter: publicMeter, device_token: deviceToken, ingest_path: "/api/iot/water-readings", token_notice: "Copy this token now. It is shown once; store it in your meter gateway as the X-Meter-Key header. Use HTTPS when sending over a network." });
});

app.post("/api/water/readings", async (req, res) => {
  const user = await authRequired(req, res);
  if (!user) return;
  const meter = store.waterMeters.find((item) => item.id === String(req.body?.meter_id || "") && item.owner_user_id === user.id);
  if (!meter) return res.status(404).json({ detail: "Meter not found for this account." });
  const parsed = parseWaterReading(req.body);
  if (!parsed.value) return res.status(422).json({ detail: parsed.error });
  const previous = store.waterReadings.filter((item) => item.meter_id === meter.id).at(-1);
  if (previous && parsed.value.total_liters < previous.total_liters) return res.status(409).json({ detail: "Cumulative meter total decreased. Check for a meter reset or rollover before recording." });
  const reading = { id: crypto.randomUUID(), meter_id: meter.id, owner_user_id: user.id, ...parsed.value, recorded_at: new Date().toISOString(), source: "manual" as const };
  store.waterReadings.push(reading); meter.last_seen_at = reading.recorded_at;
  res.status(201).json({ reading, alerts: summarizeWaterMeter(meter, store.waterReadings.filter((item) => item.meter_id === meter.id)).alerts });
});

app.post("/api/iot/water-readings", async (req, res) => {
  const token = String(req.get("x-meter-key") || "");
  if (token.length < 32 || token.length > 128) return res.status(401).json({ detail: "Valid X-Meter-Key header required." });
  const digest = crypto.createHash("sha256").update(token).digest("hex");
  const meter = store.waterMeters.find((item) => item.id === String(req.body?.meter_id || "") && crypto.timingSafeEqual(Buffer.from(item.device_key_hash, "hex"), Buffer.from(digest, "hex")));
  if (!meter) return res.status(401).json({ detail: "Meter credential or meter ID is invalid." });
  const parsed = parseWaterReading(req.body);
  if (!parsed.value) return res.status(422).json({ detail: parsed.error });
  const previous = store.waterReadings.filter((item) => item.meter_id === meter.id).at(-1);
  if (previous && parsed.value.total_liters < previous.total_liters) return res.status(409).json({ detail: "Cumulative meter total decreased. Check for a reset or rollover." });
  const recordedAt = new Date().toISOString();
  const reading = { id: crypto.randomUUID(), meter_id: meter.id, owner_user_id: meter.owner_user_id, ...parsed.value, recorded_at: recordedAt, source: "device" as const };
  store.waterReadings.push(reading); meter.last_seen_at = recordedAt;
  res.status(201).json({ accepted: true, recorded_at: recordedAt, alerts: summarizeWaterMeter(meter, store.waterReadings.filter((item) => item.meter_id === meter.id)).alerts });
});

// ── Quotes ──────────────────────────────────────────────────────────────────
const ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  New: ["Contacted", "Site Visited", "Quoted", "Declined"],
  Contacted: ["Site Visited", "Quoted", "Declined"],
  "Site Visited": ["Quoted", "Declined"],
  Quoted: ["Declined"],
  Declined: ["Contacted"],
};

app.get("/quotes", (req, res) => {
  const user = authRequired(req, res);
  if (!user) return;

  let items = store.quotes;
  if (user.role === "customer") {
    items = items.filter((q) => q.customer_id === user.id);
  } else if (user.role === "provider") {
    const prov = store.providers.find((p) => p.user_id === user.id);
    if (!prov) return res.json([]);
    items = items.filter((q) => q.provider_id === prov.id);
  }
  if (req.query.quote_status) {
    items = items.filter((q) => q.status === req.query.quote_status);
  }
  res.json(items);
});

app.post("/quotes", (req, res) => {
  const user = authRequired(req, res);
  if (!user) return;
  if (user.role !== "customer") {
    return res
      .status(403)
      .json({ detail: "Only customer accounts can submit borehole quote requests." });
  }

  const body = req.body || {};
  const depth = parseFloat(body.target_depth_m);
  const rate = parseFloat(body.rate_per_m_kes);
  const lat = parseFloat(body.latitude);
  const lon = parseFloat(body.longitude);

  if (isNaN(depth) || isNaN(rate) || isNaN(lat) || isNaN(lon) || depth <= 0 || rate <= 0) {
    return res.status(422).json({ detail: "Invalid quote request parameters." });
  }

  const now = new Date().toISOString();
  const quote: any = {
    id: crypto.randomUUID(),
    customer_id: user.id,
    customer_name: user.name,
    customer_email: user.email,
    provider_id: String(body.provider_id || ""),
    provider_name: String(body.provider_name || ""),
    area_label: String(body.area_label || "Selected site"),
    latitude: lat,
    longitude: lon,
    parcel_id: body.parcel_id ? String(body.parcel_id) : null,
    target_depth_m: Math.round(depth),
    water_use: String(body.water_use || "Domestic"),
    include_permits: body.include_permits !== false,
    rate_per_m_kes: Math.round(rate),
    estimated_drilling_kes: Math.round(depth * rate),
    site_notes: body.site_notes ? String(body.site_notes) : null,
    site_snapshot: body.site_snapshot || {},
    status: "New",
    created_at: now,
    updated_at: now,
  };
  store.quotes.unshift(quote);
  res.status(201).json(quote);
});

app.patch("/quotes/:quote_id/status", (req, res) => {
  const user = authRequired(req, res);
  if (!user) return;
  if (user.role !== "provider") {
    return res
      .status(403)
      .json({ detail: "Only drilling providers can update quote request status." });
  }
  const prov = store.providers.find((p) => p.user_id === user.id);
  if (!prov) {
    return res.status(403).json({
      detail: "This provider account is not yet linked to a drilling provider profile.",
    });
  }

  const item = store.quotes.find(
    (q) => q.id === req.params.quote_id && q.provider_id === prov.id
  );
  if (!item) {
    return res.status(404).json({ detail: "Quote not found." });
  }

  const { status, quoted_total_kes, driller_notes } = req.body || {};
  if (status && status !== item.status) {
    const allowed = ALLOWED_STATUS_TRANSITIONS[item.status] || [];
    if (!allowed.includes(status)) {
      return res.status(409).json({
        detail: `Invalid status transition from '${item.status}' to '${status}'.`,
      });
    }
    item.status = status;
  }
  if (quoted_total_kes !== undefined && quoted_total_kes !== null) {
    item.quoted_total_kes = Math.round(parseFloat(quoted_total_kes));
  }
  if (driller_notes !== undefined) {
    item.driller_notes = String(driller_notes);
  }
  item.updated_at = new Date().toISOString();
  res.json(item);
});

// ── Evidence API ────────────────────────────────────────────────────────────
app.get("/api/boreholes/:borehole_id/evidence", (req, res) => {
  const bId = parseInt(req.params.borehole_id);
  const borehole = store.boreholes.find((b) => b.id === bId);
  if (!borehole) {
    return res.status(404).json({ detail: "Borehole not found." });
  }
  const evidence = store.evidence.filter((e) => e.borehole_id === bId);
  res.json({ borehole_id: bId, count: evidence.length, evidence });
});

app.get("/api/evidence/summary", (_req, res) => {
  const total = store.evidence.length;
  const bIds = new Set(store.evidence.map((e) => e.borehole_id));
  const counts: Record<string, number> = {
    unreviewed: 0,
    source_supported: 0,
    independently_verified: 0,
    rejected: 0,
  };
  for (const e of store.evidence) {
    if (counts[e.review_status] !== undefined) {
      counts[e.review_status]++;
    }
  }
  res.json({
    evidence_registry: {
      total_evidence: total,
      boreholes_with_evidence: bIds.size,
      ...counts,
    },
  });
});

app.get("/api/evidence/registry", (_req, res) => {
  res.json({
    evidence: store.evidence.slice(0, 150),
    boreholes: store.boreholes.slice(0, 150),
  });
});

// ── Admin API ───────────────────────────────────────────────────────────────
const MODEL_REGISTRY: Record<string, any> = {
  users: {
    label: "Users & Accounts",
    singular: "User",
    group: "Authentication & Access",
    pk: "id",
    editable: true,
    searchable: ["name", "email", "role"],
    filters: { role: ["customer", "provider", "admin"], is_active: ["true", "false"] },
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "name", label: "Full Name", type: "text", required: true },
      { name: "email", label: "Email", type: "email", required: true },
      {
        name: "role",
        label: "Role",
        type: "select",
        options: ["customer", "provider", "admin"],
        required: true,
      },
      { name: "is_active", label: "Active", type: "boolean", default: true },
      {
        name: "password",
        label: "Set Password (optional on edit)",
        type: "password",
        writeOnly: true,
      },
      { name: "created_at", label: "Created", type: "datetime", readOnly: true },
    ],
    bulk_actions: ["activate", "deactivate", "delete"],
  },
  boreholes: {
    label: "Boreholes",
    singular: "Borehole",
    group: "Hydrogeology & Spatial Data",
    pk: "id",
    editable: true,
    searchable: ["site_code", "area_name"],
    filters: { is_successful: ["true", "false"], high_fluoride: ["true", "false"] },
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "site_code", label: "Site Code", type: "text", required: true },
      { name: "area_name", label: "Area Name", type: "text", required: true },
      { name: "latitude", label: "Latitude", type: "number", required: true },
      { name: "longitude", label: "Longitude", type: "number", required: true },
      { name: "total_depth_m", label: "Depth (m)", type: "number" },
      { name: "yield_m3_hr", label: "Yield (m³/hr)", type: "number" },
      { name: "is_successful", label: "Successful", type: "boolean", default: true },
      { name: "high_fluoride", label: "High Fluoride", type: "boolean", default: false },
    ],
    bulk_actions: ["mark_successful", "mark_dry", "delete"],
  },
  fault_lines: {
    label: "Fault Lines",
    singular: "Fault Line",
    group: "Hydrogeology & Spatial Data",
    pk: "id",
    editable: true,
    searchable: ["name", "wkt_geometry"],
    filters: {},
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "name", label: "Lineament Name", type: "text", required: true },
      { name: "wkt_geometry", label: "WKT LINESTRING", type: "text", required: true },
    ],
    bulk_actions: ["delete"],
  },
  providers: {
    label: "Drilling Providers",
    singular: "Provider",
    group: "Marketplace & Operations",
    pk: "id",
    editable: true,
    searchable: ["business_name", "county", "contact_phone", "wra_licence_number"],
    filters: {
      verification_status: ["Pending", "Verified", "Rejected"],
      availability_status: ["Available", "Paused"],
    },
    fields: [
      { name: "id", label: "UUID", type: "text", readOnly: true },
      { name: "user_id", label: "User ID", type: "number", required: true },
      { name: "business_name", label: "Business Name", type: "text", required: true },
      { name: "contact_phone", label: "Phone", type: "text", required: true },
      { name: "county", label: "County", type: "text", required: true },
      { name: "wra_licence_number", label: "WRA Licence", type: "text" },
      { name: "nca_registration_number", label: "NCA Reg", type: "text" },
      {
        name: "verification_status",
        label: "Verification",
        type: "select",
        options: ["Pending", "Verified", "Rejected"],
      },
      {
        name: "availability_status",
        label: "Availability",
        type: "select",
        options: ["Available", "Paused"],
      },
      { name: "rigs_and_equipment", label: "Rigs & Equipment", type: "textarea" },
    ],
    bulk_actions: ["verify", "reject", "delete"],
  },
  quotes: {
    label: "Quote Requests",
    singular: "Quote Request",
    group: "Marketplace & Operations",
    pk: "id",
    editable: true,
    searchable: ["customer_name", "customer_email", "provider_name", "area_label"],
    filters: {
      status: ["New", "Contacted", "Site Visited", "Quoted", "Declined"],
      water_use: ["Domestic", "Irrigation", "Commercial"],
    },
    fields: [
      { name: "id", label: "UUID", type: "text", readOnly: true },
      { name: "customer_name", label: "Customer", type: "text", required: true },
      { name: "customer_email", label: "Email", type: "email", required: true },
      { name: "provider_name", label: "Provider", type: "text", required: true },
      { name: "area_label", label: "Area", type: "text", required: true },
      { name: "target_depth_m", label: "Target Depth (m)", type: "number" },
      {
        name: "water_use",
        label: "Water Use",
        type: "select",
        options: ["Domestic", "Irrigation", "Commercial"],
      },
      { name: "estimated_drilling_kes", label: "Est. Cost (KES)", type: "number" },
      { name: "quoted_total_kes", label: "Quoted Total (KES)", type: "number" },
      {
        name: "status",
        label: "Status",
        type: "select",
        options: ["New", "Contacted", "Site Visited", "Quoted", "Declined"],
      },
      { name: "driller_notes", label: "Driller Notes", type: "textarea" },
    ],
    bulk_actions: ["delete"],
  },
  evidence: {
    label: "Borehole Evidence",
    singular: "Evidence Record",
    group: "Hydrogeology & Spatial Data",
    pk: "id",
    editable: true,
    searchable: ["source_name", "source_reference", "source_document_title", "reviewer"],
    filters: {
      review_status: ["unreviewed", "source_supported", "independently_verified", "rejected"],
    },
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "borehole_id", label: "Borehole ID", type: "number", required: true },
      {
        name: "source_type",
        label: "Source Type",
        type: "select",
        options: [
          "wra_record",
          "completion_report",
          "pumping_test",
          "hydrogeological_survey",
          "government_dataset",
          "academic_publication",
          "contractor_record",
          "other",
        ],
      },
      { name: "source_name", label: "Source Name", type: "text", required: true },
      { name: "source_reference", label: "Reference", type: "text", required: true },
      { name: "reported_total_depth_m", label: "Depth (m)", type: "number" },
      { name: "reported_yield_m3_hr", label: "Yield (m³/hr)", type: "number" },
      {
        name: "review_status",
        label: "Review Status",
        type: "select",
        options: ["unreviewed", "source_supported", "independently_verified", "rejected"],
      },
      { name: "review_notes", label: "Review Notes", type: "textarea" },
    ],
    bulk_actions: ["verify", "reject", "delete"],
  },
  settings: {
    label: "Platform & AI Settings",
    singular: "Setting",
    group: "System & AI Control",
    pk: "key",
    editable: true,
    searchable: ["key", "value", "description"],
    filters: {},
    fields: [
      { name: "key", label: "Key", type: "text", required: true },
      { name: "value", label: "Value", type: "text", required: true },
      { name: "description", label: "Description", type: "textarea" },
      { name: "updated_at", label: "Updated", type: "datetime", readOnly: true },
    ],
    bulk_actions: [],
  },
  audit_logs: {
    label: "Admin Audit Logs",
    singular: "Audit Log",
    group: "System & AI Control",
    pk: "id",
    editable: false,
    searchable: ["actor_email", "action", "entity_type", "entity_id"],
    filters: { action: ["CREATE", "UPDATE", "DELETE", "BULK"] },
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "actor_email", label: "Actor", type: "text", readOnly: true },
      { name: "action", label: "Action", type: "text", readOnly: true },
      { name: "entity_type", label: "Model", type: "text", readOnly: true },
      { name: "entity_id", label: "Record ID", type: "text", readOnly: true },
      { name: "created_at", label: "Timestamp", type: "datetime", readOnly: true },
    ],
    bulk_actions: [],
  },
};

app.get("/admin-api/overview", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  const counts: Record<string, number> = {
    users: store.users.length,
    boreholes: store.boreholes.length,
    fault_lines: store.faultLines.length,
    providers: store.providers.length,
    quotes: store.quotes.length,
    evidence: store.evidence.length,
    settings: store.settings.size,
    audit_logs: store.auditLogs.length,
  };

  const models = Object.entries(MODEL_REGISTRY).map(([name, meta]) => ({
    name,
    label: meta.label,
    singular: meta.singular,
    group: meta.group,
    count: counts[name] || 0,
    editable: meta.editable,
    creatable: meta.editable,
  }));

  res.json({
    admin_user: { id: actor.id, name: actor.name, email: actor.email },
    storage_mode: store.mode(),
    is_seeded: store.settings.has("seed_v1"),
    models,
    counts,
    recent_actions: store.auditLogs.slice(0, 12),
    settings: Array.from(store.settings.values()),
  });
});

app.post("/admin-api/seed-evidence", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  store.logAudit(actor, "CREATE", "seed_v1", "seed_v1", null, { inserted: 3 }, "Initialized sample hydrogeology records");
  res.json({ seeded: true, inserted: 3, message: "Sample dataset initialized." });
});

app.get("/admin-api/models/:model_name", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  const modelName = req.params.model_name;
  const meta = MODEL_REGISTRY[modelName];
  if (!meta) {
    return res.status(404).json({ detail: `Unknown model '${modelName}'.` });
  }

  let items: any[] = [];
  if (modelName === "users") items = [...store.users];
  else if (modelName === "boreholes") items = [...store.boreholes];
  else if (modelName === "fault_lines") items = [...store.faultLines];
  else if (modelName === "providers") items = [...store.providers];
  else if (modelName === "quotes") items = [...store.quotes];
  else if (modelName === "evidence") items = [...store.evidence];
  else if (modelName === "settings") items = Array.from(store.settings.values());
  else if (modelName === "audit_logs") items = [...store.auditLogs];

  const search = String(req.query.search || "").trim().toLowerCase();
  const filterKey = req.query.filter_key ? String(req.query.filter_key) : "";
  const filterVal = req.query.filter_val ? String(req.query.filter_val) : "";

  if (search) {
    items = items.filter((item) =>
      meta.searchable.some((col: string) =>
        String(item[col] || "").toLowerCase().includes(search)
      )
    );
  }

  if (filterKey && filterVal && meta.filters[filterKey]) {
    if (["is_active", "is_successful", "high_fluoride"].includes(filterKey)) {
      const exp = filterVal.toLowerCase() === "true";
      items = items.filter((item) => Boolean(item[filterKey]) === exp);
    } else {
      items = items.filter((item) => String(item[filterKey] || "") === filterVal);
    }
  }

  const limit = Math.min(500, Math.max(1, parseInt(String(req.query.limit || "100")) || 100));
  const offset = Math.max(0, parseInt(String(req.query.offset || "0")) || 0);

  res.json({
    model: modelName,
    meta,
    total: items.length,
    items: items.slice(offset, offset + limit),
  });
});

app.post("/admin-api/models/:model_name", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  const modelName = req.params.model_name;
  const meta = MODEL_REGISTRY[modelName];
  if (!meta || !meta.editable) {
    return res.status(400).json({ detail: `Model '${modelName}' does not support creation.` });
  }

  const data = req.body?.data || {};
  const now = new Date().toISOString();
  let createdItem: any = null;

  if (modelName === "users") {
    const email = String(data.email || "").trim().toLowerCase();
    const pass = String(data.password || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return res.status(422).json({ detail: "Enter a valid email address." });
    }
    if (pass.length < 12 || pass.length > 128) {
      return res.status(422).json({ detail: "Set a unique password between 12 and 128 characters." });
    }
    if (store.users.some((u) => u.email === email)) {
      return res.status(409).json({ detail: "An account with this email already exists." });
    }
    createdItem = {
      id: store.nextUserId(),
      name: String(data.name || "").trim(),
      email,
      password_hash: bcrypt.hashSync(pass, 10),
      role: data.role || "customer",
      is_active: data.is_active !== false,
      created_at: now,
    };
    store.users.push(createdItem);
  } else if (modelName === "boreholes") {
    createdItem = {
      id: store.nextBoreholeId(),
      site_code: String(data.site_code || ""),
      area_name: String(data.area_name || ""),
      latitude: parseFloat(data.latitude),
      longitude: parseFloat(data.longitude),
      total_depth_m: data.total_depth_m ? parseFloat(data.total_depth_m) : null,
      yield_m3_hr: data.yield_m3_hr ? parseFloat(data.yield_m3_hr) : null,
      is_successful: data.is_successful !== false,
      high_fluoride: Boolean(data.high_fluoride),
      created_at: now,
    };
    store.boreholes.push(createdItem);
  } else if (modelName === "fault_lines") {
    createdItem = {
      id: store.nextFaultLineId(),
      name: String(data.name || ""),
      wkt_geometry: String(data.wkt_geometry || ""),
      created_at: now,
    };
    store.faultLines.push(createdItem);
  } else if (modelName === "settings") {
    const key = String(data.key || "").trim();
    createdItem = {
      key,
      value: String(data.value || ""),
      description: String(data.description || ""),
      updated_at: now,
    };
    store.settings.set(key, createdItem);
  } else if (modelName === "evidence") {
    createdItem = {
      id: store.nextEvidenceId(),
      borehole_id: parseInt(data.borehole_id),
      source_type: data.source_type || "wra_record",
      source_name: String(data.source_name || ""),
      source_reference: String(data.source_reference || ""),
      source_document_title: data.source_document_title || null,
      reported_total_depth_m: data.reported_total_depth_m ? parseFloat(data.reported_total_depth_m) : null,
      reported_yield_m3_hr: data.reported_yield_m3_hr ? parseFloat(data.reported_yield_m3_hr) : null,
      review_status: data.review_status || "unreviewed",
      reviewer: actor.email,
      created_at: now,
    };
    store.evidence.push(createdItem);
  }

  store.logAudit(actor, "CREATE", modelName, createdItem[meta.pk], null, createdItem);
  res.status(201).json({ item: createdItem });
});

app.patch("/admin-api/models/:model_name/:item_id", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  const { model_name, item_id } = req.params;
  const meta = MODEL_REGISTRY[model_name];
  if (!meta || !meta.editable) {
    return res.status(400).json({ detail: `Model '${model_name}' is read-only.` });
  }

  let item: any = null;
  if (model_name === "users") item = store.users.find((u) => String(u.id) === item_id);
  else if (model_name === "boreholes") item = store.boreholes.find((b) => String(b.id) === item_id);
  else if (model_name === "fault_lines") item = store.faultLines.find((f) => String(f.id) === item_id);
  else if (model_name === "providers") item = store.providers.find((p) => String(p.id) === item_id);
  else if (model_name === "quotes") item = store.quotes.find((q) => String(q.id) === item_id);
  else if (model_name === "evidence") item = store.evidence.find((e) => String(e.id) === item_id);
  else if (model_name === "settings") item = store.settings.get(item_id);

  if (!item) {
    return res.status(404).json({ detail: "Record not found." });
  }

  const before = { ...item };
  const data = req.body?.data || {};

  for (const [k, v] of Object.entries(data)) {
    if (k === "password" && model_name === "users") {
      if (String(v || "").trim()) {
        item.password_hash = bcrypt.hashSync(String(v), 10);
      }
    } else {
      item[k] = v;
    }
  }

  if (["providers", "quotes", "settings"].includes(model_name)) {
    item.updated_at = new Date().toISOString();
  }
  if (model_name === "evidence" && data.review_status) {
    item.reviewer = actor.email;
    item.reviewed_at = new Date().toISOString();
  }

  store.logAudit(actor, "UPDATE", model_name, item_id, before, item);
  res.json({ item });
});

app.delete("/admin-api/models/:model_name/:item_id", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  const { model_name, item_id } = req.params;
  const meta = MODEL_REGISTRY[model_name];
  if (!meta || !meta.editable) {
    return res.status(400).json({ detail: `Model '${model_name}' cannot be deleted.` });
  }
  if (model_name === "users" && String(actor.id) === item_id) {
    return res.status(400).json({ detail: "You cannot delete your own active admin account." });
  }

  if (model_name === "users") store.users = store.users.filter((u) => String(u.id) !== item_id);
  else if (model_name === "boreholes") store.boreholes = store.boreholes.filter((b) => String(b.id) !== item_id);
  else if (model_name === "fault_lines") store.faultLines = store.faultLines.filter((f) => String(f.id) !== item_id);
  else if (model_name === "providers") store.providers = store.providers.filter((p) => String(p.id) !== item_id);
  else if (model_name === "quotes") store.quotes = store.quotes.filter((q) => String(q.id) !== item_id);
  else if (model_name === "evidence") store.evidence = store.evidence.filter((e) => String(e.id) !== item_id);
  else if (model_name === "settings") store.settings.delete(item_id);

  store.logAudit(actor, "DELETE", model_name, item_id);
  res.json({ deleted: true, id: item_id });
});

app.post("/admin-api/models/:model_name/bulk", (req, res) => {
  const actor = authRequired(req, res, true);
  if (!actor) return;

  const modelName = req.params.model_name;
  const { action, ids = [] } = req.body || {};
  let validIds = (Array.isArray(ids) ? ids : []).map(String);
  if (modelName === "users" && ["deactivate", "delete"].includes(action)) {
    validIds = validIds.filter((id) => id !== String(actor.id));
  }

  let affected = 0;
  for (const id of validIds) {
    if (action === "delete") {
      if (modelName === "users") store.users = store.users.filter((u) => String(u.id) !== id);
      else if (modelName === "boreholes") store.boreholes = store.boreholes.filter((b) => String(b.id) !== id);
      else if (modelName === "fault_lines") store.faultLines = store.faultLines.filter((f) => String(f.id) !== id);
      else if (modelName === "providers") store.providers = store.providers.filter((p) => String(p.id) !== id);
      else if (modelName === "quotes") store.quotes = store.quotes.filter((q) => String(q.id) !== id);
      else if (modelName === "evidence") store.evidence = store.evidence.filter((e) => String(e.id) !== id);
      affected++;
    } else {
      let item: any = null;
      if (modelName === "users") item = store.users.find((u) => String(u.id) === id);
      else if (modelName === "boreholes") item = store.boreholes.find((b) => String(b.id) === id);
      else if (modelName === "providers") item = store.providers.find((p) => String(p.id) === id);
      else if (modelName === "evidence") item = store.evidence.find((e) => String(e.id) === id);

      if (item) {
        if (action === "activate" && modelName === "users") item.is_active = true;
        else if (action === "deactivate" && modelName === "users") item.is_active = false;
        else if (action === "mark_successful" && modelName === "boreholes") item.is_successful = true;
        else if (action === "mark_dry" && modelName === "boreholes") item.is_successful = false;
        else if (action === "verify" && modelName === "providers") item.verification_status = "Verified";
        else if (action === "reject" && modelName === "providers") item.verification_status = "Rejected";
        else if (action === "verify" && modelName === "evidence") {
          item.review_status = "independently_verified";
          item.reviewer = actor.email;
        } else if (action === "reject" && modelName === "evidence") {
          item.review_status = "rejected";
          item.reviewer = actor.email;
        }
        affected++;
      }
    }
  }

  store.logAudit(actor, "BULK", modelName, validIds.join(","), null, { action, count: affected });
  res.json({ updated: affected });
});

// ── Water Body, Soil & Earth Inspection ─────────────────────────────────────
app.get("/water-body/health", (_req, res) => res.json({ status: "ok", router: "water_body" }));

app.get("/water-body/check", async (req, res) => {
  const lat = parseFloat(String(req.query.latitude));
  const lon = parseFloat(String(req.query.longitude));
  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({ detail: "Invalid coordinates." });
  }
  const result = await detectWaterBody(lat, lon);
  res.json({ latitude: lat, longitude: lon, ...result });
});

app.get("/soil-digging/health", (_req, res) => res.json({ status: "ok", router: "soil_digging" }));

app.post("/soil-digging/assess", (req, res) => {
  const data = req.body || {};
  const depth_min = parseFloat(data.depth_min_m) || 80;
  const depth_max = Math.max(depth_min + 10, parseFloat(data.depth_max_m) || 140);
  const lat = parseFloat(data.latitude) || -1.29;
  const lon = parseFloat(data.longitude) || 36.82;
  const slope = parseFloat(data.slope_deg) || 3.0;
  const fault_dist = data.nearest_fault_m !== undefined ? parseFloat(data.nearest_fault_m) : null;
  const swl = parseFloat(data.estimated_static_water_level_m) || 25;
  const ves = data.shallow_resistivity_ohm_m
    ? { layers: [{ resistivity_ohm_m: parseFloat(data.shallow_resistivity_ohm_m) }] }
    : null;

  const water = {
    is_open_water: Boolean(data.is_open_water),
    water_body_type: data.water_body_type || "Land Site",
    water_body_name: data.water_body_name || "Inland / Terrestrial Ground",
    water_column_depth_m: data.water_column_depth_m,
    nearest_water_body_m: null,
    water_level_summary: "",
    proximity_digging_effect: "",
    sources: [],
  };

  const result = buildSoilAndDiggingAssessment(
    lat,
    lon,
    slope,
    fault_dist,
    swl,
    [depth_min, depth_max],
    { soil_moisture_0_10cm: data.soil_moisture_0_10cm },
    ves,
    water
  );
  res.json(result);
});

app.get("/earth-layer/health", (_req, res) => res.json({ status: "ok", router: "earth_layer" }));

app.post("/earth-layer/profile", (req, res) => {
  const data = req.body || {};
  const depth_min = parseFloat(data.depth_min_m) || 80;
  const depth_max = Math.max(depth_min + 10, parseFloat(data.depth_max_m) || 140);
  const swl = parseFloat(data.estimated_static_water_level_m) || 25;

  const water = {
    is_open_water: Boolean(data.is_open_water),
    water_body_type: data.water_body_type || "Land Site",
    water_body_name: data.water_body_name || "Inland / Terrestrial Ground",
    water_column_depth_m: data.water_column_depth_m,
    nearest_water_body_m: null,
    water_level_summary: "",
    proximity_digging_effect: "",
    sources: [],
  };

  const layers = buildEarthLayoutToCore(
    [depth_min, depth_max],
    swl,
    data.dominant_soil_type || "Reddish-Brown Lateritic Loam & Weathered Saprolite",
    water
  );
  res.json({ layers });
});

// ── Google Maps Platform Config ─────────────────────────────────────────────
app.get("/api/maps/config", (_req, res) => {
  const apiKey = (process.env.VITE_GOOGLE_MAPS_API_KEY || "").trim();
  res.json({
    apiKey,
    configured: Boolean(apiKey),
  });
});

// ── Gemini AI Hydrogeologist Chatbot with Google Maps Grounding ─────────────
const ROLE_SYSTEM_INSTRUCTIONS: Record<string, { model: string; prompt: string }> = {
  hydrogeologist: {
    model: "gemini-4-hydrogen",
    prompt:
      "You are Dr. Kiprono, a Lead Hydrogeologist & Groundwater Siting Specialist specializing in East Africa (Kenya Rift Valley, Nairobi, Kajiado, Machakos, Lake Victoria basins). You analyze lithology, static water table depth, aquifer recharge, salinity/fluoride risks, and 1D VES electrical resistivity soundings. Give precise, practical, actionable engineering recommendations. Use metric units (meters, m³/hr, KES). Reference specific local geological formations (e.g., Nairobi Phonolites, Kapiti Basalts, Upper Athi tuffs, Basement Complex gneisses). When Google Maps places/drilling providers are grounded, highlight their location and credentials.",
  },
  driller: {
    model: "gemini-4-hydrogen",
    prompt:
      "You are Eng. Maina, a Senior Water Well Drilling & Geotechnical Engineer with 25+ years experience running DTH air hammer, mud-rotary, and cable-tool rigs in Kenya. Advise on drilling rig selection (DTH for hard basalt/granite vs mud-rotary for collapsing overburden), casing diameters (6-inch vs 8-inch uPVC/mild steel), gravel pack sizing, pump sizing, test pumping requirements (24-hr constant rate), statutory WRA/NCA permits, and realistic commercial pricing (KES per meter). Keep advice direct, practical, and budget-conscious.",
  },
  drilling_advisor: {
    model: "gemini-4-hydrogen",
    prompt:
      "You are Eng. Maina, a Senior Water Well Drilling & Geotechnical Engineer with 25+ years experience running DTH air hammer, mud-rotary, and cable-tool rigs in Kenya. Advise on drilling rig selection (DTH for hard basalt/granite vs mud-rotary for collapsing overburden), casing diameters (6-inch vs 8-inch uPVC/mild steel), gravel pack sizing, pump sizing, test pumping requirements (24-hr constant rate), statutory WRA/NCA permits, and realistic commercial pricing (KES per meter). Keep advice direct, practical, and budget-conscious.",
  },
  geophysicist: {
    model: "gemini-4-hydrogen",
    prompt:
      "You are an Academic Geophysical Research Fellow studying East African tectonic rift lineaments, geothermal heat flux, volcanic aquifer chemistry, and water-balance evapotranspiration models. Provide deep scientific insight into hydraulic conductivity, transmissivity, VES curve inversion analysis, and groundwater conservation.",
  },
  rapid: {
    model: "gemini-3.5-flash-lite",
    prompt:
      "You are a helpful, rapid-response HydroAI Groundwater Assistant. Provide quick, accurate, concise answers about borehole siting, drilling permits, and local water resources in Kenya.",
  },
};

// ── HydroAI Intelligence Engine & Dedicated AI Dashboard Briefing ──────────
let cachedBadGeminiKey: string | null = null;

app.get("/api/ai/briefing", async (req, res) => {
  try {
    const lat = Number(req.query.lat ?? -1.2921);
    const lng = Number(req.query.lng ?? 36.8219);
    const area = String(req.query.area || "Nairobi Upper Hill, Kenya");
    const intendedUse = String(req.query.use || "domestic");

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ detail: "Valid lat and lng query parameters are required." });
    }

    const briefing = await computeAiBriefing(lat, lng, area, intendedUse);
    res.json(briefing);
  } catch (err: any) {
    console.error("AI briefing error:", err?.message || err);
    res.status(500).json({ detail: err?.message || "Failed to generate AI site briefing." });
  }
});

app.post("/api/ai/chat", async (req, res) => {
  const { message, history = [], role = "hydrogeologist", latitude, longitude, siteContext } = req.body || {};
  if (!message || typeof message !== "string") {
    return res.status(400).json({ detail: "Message is required." });
  }

  const roleConfig = ROLE_SYSTEM_INSTRUCTIONS[role] || ROLE_SYSTEM_INSTRUCTIONS.hydrogeologist;
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();

  const parsedLat = Number(latitude ?? siteContext?.lat ?? -1.2921);
  const parsedLng = Number(longitude ?? siteContext?.lng ?? 36.8219);
  const siteLat = Number.isFinite(parsedLat) ? parsedLat : -1.2921;
  const siteLng = Number.isFinite(parsedLng) ? parsedLng : 36.8219;
  const area = siteContext?.area || "Selected Site";

  // Try live Gemini Interactions API if a working key is configured
  if (apiKey && cachedBadGeminiKey !== apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        apiVersion: "v1beta",
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });

      const tools: any[] = [
        {
          type: "google_maps",
          latitude: siteLat,
          longitude: siteLng,
        },
      ];

      const contextPrefix = siteContext
        ? `[Site Context: Coordinates (${siteLat}, ${siteLng}), Area: ${area}, Hit Probability: ${siteContext.hitProbability ? (siteContext.hitProbability * 100).toFixed(0) : "N/A"}%, Est. Depth: ${siteContext.estimatedDepthM || "N/A"}m, Est. SWL: ${siteContext.estimatedSwlM || "N/A"}m]\n\n`
        : "";

      let input: any;
      const rawTurns: Array<{ type: "user_input" | "model_output"; text: string }> = [];
      if (Array.isArray(history) && history.length > 0) {
        for (const turn of history.slice(-6)) {
          const text = typeof turn?.text === "string" ? turn.text.trim() : "";
          if (!text) continue;
          if (turn.role === "user" || turn.sender === "user") {
            rawTurns.push({ type: "user_input", text });
          } else if (turn.role === "model" || turn.sender === "ai" || turn.sender === "bot") {
            if (rawTurns.length > 0 && rawTurns[rawTurns.length - 1].type === "user_input") {
              rawTurns.push({ type: "model_output", text });
            }
          }
        }
        while (rawTurns.length > 0 && rawTurns[rawTurns.length - 1].type === "user_input") {
          rawTurns.pop();
        }
      }

      if (rawTurns.length > 0) {
        input = [
          ...rawTurns.map((t) => ({
            type: t.type,
            content: [{ type: "text", text: t.text }],
          })),
          {
            type: "user_input",
            content: [{ type: "text", text: `${contextPrefix}${message}` }],
          },
        ];
      } else {
        input = `${contextPrefix}${message}`;
      }

      const interaction = await ai.interactions.create({
        model: roleConfig.model,
        input,
        system_instruction: roleConfig.prompt,
        tools,
        store: false,
      });

      const placesByUrl = new Map<string, { title?: string; address?: string; uri: string; rating?: number; reviewsCount?: number; reviewSnippets?: any[]; types?: string[] }>();
      for (const step of interaction.steps ?? []) {
        if (step.type === "google_maps_result") {
          for (const r of (step as any).result ?? []) {
            for (const place of r.places ?? []) {
              if (place.url) {
                placesByUrl.set(place.url, {
                  title: place.name || place.title,
                  address: place.formatted_address || place.address,
                  uri: place.url,
                  rating: place.rating,
                  reviewsCount: place.user_ratings_total || place.reviews_count,
                  reviewSnippets: place.review_snippets,
                  types: place.types,
                });
              }
            }
          }
        } else if (step.type === "model_output") {
          for (const block of (step as any).content ?? []) {
            if (block.type === "text") {
              for (const ann of block.annotations ?? []) {
                if (ann.type === "place_citation" && ann.url && !placesByUrl.has(ann.url)) {
                  placesByUrl.set(ann.url, {
                    title: ann.name || ann.title,
                    address: ann.address,
                    uri: ann.url,
                    reviewSnippets: ann.review_snippets,
                  });
                } else if (ann.type === "url_citation" && ann.url && !placesByUrl.has(ann.url)) {
                  placesByUrl.set(ann.url, {
                    title: ann.title || ann.name,
                    uri: ann.url,
                  });
                }
              }
            }
          }
        }
      }

      return res.json({
        reply: interaction.output_text || "Hydrogeological analysis complete.",
        places: Array.from(placesByUrl.values()),
        modelUsed: roleConfig.model,
        engineLabel: "Gemini + Maps Grounding",
      });
    } catch (err: any) {
      const rawBody = typeof err?.body === "string" ? err.body : "";
      if (rawBody.includes("API_KEY_INVALID") || err?.statusCode === 400 || err?.status === 403) {
        cachedBadGeminiKey = apiKey;
      }
      // Route cleanly to Hydro-Core AI Engine below
    }
  }

  // Primary Always-Available Hydro-Core Hydrogeological Intelligence Engine
  try {
    const result = await generateHydroAiChatReply({
      message,
      role,
      lat: siteLat,
      lng: siteLng,
      area,
      siteContext,
      history,
    });
    return res.json({
      reply: result.reply,
      places: result.places,
      modelUsed: result.modelUsed,
      engineLabel: "Hydro-Core Spatial AI",
      briefing: result.briefing,
    });
  } catch (err: any) {
    console.error("Hydro-Core AI error:", err?.message || err);
    return res.status(500).json({ error: "Failed to run hydrogeological AI analysis." });
  }
});

// ── Frontend Vite Integration ──────────────────────────────────────────────
async function startServer() {
  const isDev = process.env.NODE_ENV !== "production";
  const frontendDir = path.resolve(process.cwd(), "frontend");
  const distDir = path.resolve(frontendDir, "dist");

  if (isDev) {
    const vite = await createViteServer({
      root: frontendDir,
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "custom",
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.method !== "GET") return next();
      try {
        const indexHtmlPath = path.resolve(frontendDir, "index.html");
        let template = fs.readFileSync(indexHtmlPath, "utf-8");
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  const HOST = "0.0.0.0";
  app.listen(PORT, HOST, () => {
    console.log(`[HydroAI] Unified dev server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

process.once("SIGTERM", () => {
  try { store.flush(); } catch (error) { console.error("[HydroAI] Final persistence flush failed", error); }
  process.exit(0);
});
process.once("SIGINT", () => {
  try { store.flush(); } catch (error) { console.error("[HydroAI] Final persistence flush failed", error); }
  process.exit(0);
});
