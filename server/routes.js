import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import {
  buildEarthLayoutToCore,
  buildParcel1cm2Resolution,
  buildSoilAndDiggingAssessment,
  detectWaterBody,
  extractSpatialFeatures,
  fallbackSlopeDeg,
  fetchMeteorologicalRainfall,
  invertVesSounding,
  predictFeasibility,
} from "./hydrogeology.js";
import { hashPassword, verifyPassword } from "./store.js";
// Default OAuth 2.0 Web client from the platform's Google Cloud project.
// Google Identity Services works with it once each serving origin is added to
// the client's Authorized JavaScript origins in Google Cloud Console.
const DEFAULT_GOOGLE_CLIENT_ID =
  "295498713842-49uq6itcak4h76diksgr32ck0hgjq2qk.apps.googleusercontent.com";
function googleClientId() {
  return (process.env.HYDROAI_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID).trim();
}

const COOKIE_NAME = "hydroai_session";
const SESSION_TTL_HOURS = Math.min(
  720,
  Math.max(1, Number(process.env.HYDROAI_SESSION_TTL_HOURS || 168))
);

const ALLOWED_STATUS_TRANSITIONS = {
  New: ["Contacted", "Site Visited", "Quoted", "Declined"],
  Contacted: ["Site Visited", "Quoted", "Declined"],
  "Site Visited": ["Quoted", "Declined"],
  Quoted: ["Declined"],
  Declined: ["Contacted"],
};

const MODEL_REGISTRY = {
  users: {
    label: "Users & Accounts",
    singular: "User",
    group: "Authentication & Access",
    pk: "id",
    editable: true,
    searchable: ["name", "email", "role"],
    filters: {
      role: ["customer", "provider", "admin"],
      is_active: ["true", "false"],
    },
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "name", label: "Full Name", type: "text", required: true },
      { name: "email", label: "Email", type: "email", required: true },
      { name: "role", label: "Role", type: "select", options: ["customer", "provider", "admin"], required: true },
      { name: "is_active", label: "Active", type: "boolean", default: true },
      { name: "password", label: "Set Password (optional on edit)", type: "password", writeOnly: true },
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
    filters: {
      is_successful: ["true", "false"],
      high_fluoride: ["true", "false"],
    },
    fields: [
      { name: "id", label: "ID", type: "number", readOnly: true },
      { name: "site_code", label: "Site Code", type: "text", required: true },
      { name: "area_name", label: "Area Name", type: "text", required: true },
      { name: "latitude", label: "Latitude", type: "number", step: "0.0001", required: true },
      { name: "longitude", label: "Longitude", type: "number", step: "0.0001", required: true },
      { name: "total_depth_m", label: "Depth (m)", type: "number", step: "0.1" },
      { name: "yield_m3_hr", label: "Yield (m³/hr)", type: "number", step: "0.1" },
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
      { name: "verification_status", label: "Verification", type: "select", options: ["Pending", "Verified", "Rejected"] },
      { name: "availability_status", label: "Availability", type: "select", options: ["Available", "Paused"] },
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
      { name: "water_use", label: "Water Use", type: "select", options: ["Domestic", "Irrigation", "Commercial"] },
      { name: "estimated_drilling_kes", label: "Est. Cost (KES)", type: "number" },
      { name: "quoted_total_kes", label: "Quoted Total (KES)", type: "number" },
      { name: "status", label: "Status", type: "select", options: ["New", "Contacted", "Site Visited", "Quoted", "Declined"] },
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
      { name: "reported_total_depth_m", label: "Depth (m)", type: "number", step: "0.1" },
      { name: "reported_yield_m3_hr", label: "Yield (m³/hr)", type: "number", step: "0.1" },
      { name: "review_status", label: "Review Status", type: "select", options: ["unreviewed", "source_supported", "independently_verified", "rejected"] },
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
    filters: {
      action: ["CREATE", "UPDATE", "DELETE", "BULK"],
    },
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

function isHttpsRequest(req) {
  return (
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    process.env.HYDROAI_AUTH_COOKIE_SECURE === "true"
  );
}

function setSessionCookie(req, res, token) {
  const https = isHttpsRequest(req);
  res.cookie(COOKIE_NAME, token, {
    maxAge: SESSION_TTL_HOURS * 3600 * 1000,
    httpOnly: true,
    secure: https,
    sameSite: https ? "none" : "lax",
    path: "/",
  });
}

function clearSessionCookie(req, res) {
  const https = isHttpsRequest(req);
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: https,
    sameSite: https ? "none" : "lax",
    path: "/",
  });
}

function normalizeEmail(email) {
  const norm = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(norm)) {
    const err = new Error("Enter a valid email address.");
    err.status = 422;
    throw err;
  }
  return norm;
}

function createSessionToken(store, userId) {
  return Promise.resolve(store.createSession(userId));
}

function resolveSessionUser(store, req) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const session = store.sessions.get(tokenHash);
  if (!session || session.expiresAt <= Date.now()) {
    store.sessions.delete(tokenHash);
    return null;
  }
  const user = store.users.find((u) => u.id === session.userId && u.is_active);
  if (!user) return null;
  const providerProfile = store.providerProfiles.find((p) => p.user_id === user.id);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    provider_id: providerProfile ? providerProfile.id : null,
    is_active: user.is_active,
  };
}

function requireUser(store) {
  return (req, res, next) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ detail: "Authentication required." });
    }
    const user = resolveSessionUser(store, req);
    if (!user) {
      return res
        .status(401)
        .json({ detail: "Session expired or account disabled. Sign in again." });
    }
    req.currentUser = user;
    return next();
  };
}

function requireAdmin(store) {
  const auth = requireUser(store);
  return (req, res, next) => {
    auth(req, res, () => {
      if (req.currentUser.role !== "admin") {
        return res.status(403).json({
          detail: "Administrator privileges are required to access the Admin Portal.",
        });
      }
      return next();
    });
  };
}

function requireEvidenceApiKey(req, res, next) {
  const configuredKey = (process.env.HYDROAI_EVIDENCE_API_KEY || "").trim();
  if (!configuredKey) {
    return res.status(503).json({
      detail:
        "Evidence write operations are disabled. Configure HYDROAI_EVIDENCE_API_KEY in the backend environment.",
    });
  }
  const provided = req.headers["x-evidence-api-key"];
  if (typeof provided !== "string") {
    return res.status(401).json({ detail: "A valid X-Evidence-API-Key header is required." });
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(configuredKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ detail: "A valid X-Evidence-API-Key header is required." });
  }
  return next();
}

function coerceBool(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return Boolean(val);
  return ["1", "true", "yes", "on"].includes(String(val).trim().toLowerCase());
}

function getCollectionForModel(store, modelName) {
  const map = {
    users: store.users,
    boreholes: store.boreholes,
    fault_lines: store.faultLines,
    providers: store.providerProfiles,
    quotes: store.quoteRequests,
    evidence: store.boreholeEvidence,
    settings: store.platformSettings,
    audit_logs: store.auditLogs,
  };
  return map[modelName] || null;
}

function sanitizeUser(u) {
  const { password_hash: _ignored, ...rest } = u;
  return rest;
}

async function logAudit(store, actor, action, entityType, entityId, beforeData, afterData, summary = "") {
  const row = {
    actor_user_id: String(actor.id),
    actor_email: actor.email,
    action,
    entity_type: entityType,
    entity_id: entityId !== null && entityId !== undefined ? String(entityId) : null,
    before_data: beforeData ? JSON.stringify(beforeData) : null,
    after_data: afterData ? JSON.stringify(afterData) : null,
    summary: summary || null,
    created_at: new Date().toISOString(),
  };
  await store.insertRow("audit_logs", row);
}

export function registerRoutes(app, store) {
  const upload = multer({ storage: multer.memoryStorage() });
  const authMiddleware = requireUser(store);
  const adminMiddleware = requireAdmin(store);

  app.get("/health", async (_req, res) => {
    let dbStatus = "disabled";
    if (store.db) {
      try {
        await store.db.query("SELECT 1");
        dbStatus = "ok";
      } catch {
        dbStatus = "error";
      }
    }
    res.json({
      status: "ok",
      storage_mode: store.mode,
      database: dbStatus,
      google_signin_configured: Boolean(googleClientId()),
      scipy_inversion_enabled: true,
      ml_model_loaded: false,
      dem_available: false,
    });
  });

  app.get("/public-settings", (_req, res) => {
    const out = {};
    for (const s of store.platformSettings) {
      out[s.key] = s.value;
    }
    res.json(out);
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

    const fault_lines = store.faultLines
      .map((f) => {
        const match = String(f.wkt_geometry || "").match(/LINESTRING\s*\(([^)]+)\)/i);
        if (!match) return null;
        const coordinates = match[1]
          .split(",")
          .map((pair) => pair.trim().split(/\s+/).map(Number))
          .filter((c) => c.length >= 2 && c.every(Number.isFinite))
          .map(([lon, lat]) => [lat, lon]);
        if (coordinates.length < 2) return null;
        return { id: f.id, name: f.name, coordinates };
      })
      .filter(Boolean);

    res.json({ boreholes, fault_lines });
  });

  app.get("/geolocate-ip", async (req, res) => {
    try {
      const forwarded = String(req.headers["x-forwarded-for"] || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const rawIp = forwarded[0] || req.socket?.remoteAddress || "";
      const cleanedIp = rawIp.replace(/^::ffff:/, "");
      const isPrivate =
        !cleanedIp ||
        cleanedIp === "::1" ||
        cleanedIp.startsWith("127.") ||
        cleanedIp.startsWith("10.") ||
        cleanedIp.startsWith("192.168.") ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(cleanedIp);

      const endpoint = isPrivate
        ? "https://ipwho.is/"
        : `https://ipwho.is/${encodeURIComponent(cleanedIp)}`;

      const upstream = await fetch(endpoint, {
        signal: AbortSignal.timeout(4500),
        headers: { Accept: "application/json" },
      });
      if (!upstream.ok) {
        return res.status(503).json({ detail: "IP geolocation service unavailable." });
      }
      const data = await upstream.json();
      const lat = Number(data?.latitude);
      const lng = Number(data?.longitude);
      if (data?.success === false || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return res.status(503).json({ detail: "Could not resolve approximate location." });
      }
      return res.json({
        source: "ip_geolocation",
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
        city: data.city || "",
        region: data.region || "",
        country: data.country || "",
      });
    } catch {
      return res.status(503).json({ detail: "IP geolocation lookup timed out." });
    }
  });

  // --- Site Analysis ---
  app.post("/analyze-site", upload.single("ves_csv"), async (req, res) => {
    try {
      const latitude = parseFloat(req.body?.latitude);
      const longitude = parseFloat(req.body?.longitude);
      const intendedUse = String(req.body?.intended_use || "domestic").trim() || "domestic";

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return res.status(400).json({
          detail: "Latitude must be between -90 and 90, and longitude between -180 and 180.",
        });
      }

      let vesSummary = null;
      let vesLayers = null;
      if (req.file && req.file.buffer && req.file.buffer.toString("utf-8").trim()) {
        vesSummary = invertVesSounding(req.file.buffer.toString("utf-8"));
        vesLayers = vesSummary.layers;
      }

      const radiusSetting = store.platformSettings.find((s) => s.key === "search_radius_m");
      const searchRadiusM = Number(
        process.env.HYDROAI_SEARCH_RADIUS_M || radiusSetting?.value || 10000
      );

      const [wbCtx, meteoCtx] = await Promise.all([
        detectWaterBody(latitude, longitude),
        fetchMeteorologicalRainfall(latitude, longitude),
      ]);

      const slopeDeg = fallbackSlopeDeg(latitude, longitude);
      const pgData = extractSpatialFeatures(store, latitude, longitude, searchRadiusM);

      const prediction = predictFeasibility({
        lat: latitude,
        lon: longitude,
        slopeDeg,
        pgData,
        meteoCtx,
        intendedUse,
        vesSummary,
        wbCtx,
      });

      const parcel1cm2 = buildParcel1cm2Resolution({
        lat: latitude,
        lon: longitude,
        estSwlM: prediction.estimated_static_water_level_m,
        depthRangeM: prediction.estimated_depth_range_m,
        wbCtx,
        usedBoreholes: pgData.used_boreholes,
        hasVes: vesSummary !== null,
      });

      const sources = [...wbCtx.sources, ...meteoCtx.sources, "Terrain slope model (no GeoTIFF)"];
      if (pgData.used_faults) sources.push("Spatial fault_lines");
      if (pgData.used_boreholes) sources.push("Spatial boreholes");
      if (!pgData.used_faults && !pgData.used_boreholes) {
        sources.push("Fallback spatial depth/probability estimate");
      }
      if (vesSummary !== null) sources.push("1D VES Resistivity Inversion");

      const spatialCtx = {
        slope_deg: slopeDeg,
        nearest_fault_m: pgData.nearest_fault_m,
        neighbor_count: pgData.neighbor_count,
        neighbor_success_rate_pct: Math.round(pgData.neighbor_success_rate * 1000) / 10,
        neighbor_median_depth_m: Math.round(pgData.neighbor_median_depth_m * 10) / 10,
        estimated_static_water_level_m: prediction.estimated_static_water_level_m,
        estimated_yield_m3_hr_range: prediction.estimated_yield_m3_hr_range,
        recommended_screen_interval_m: prediction.recommended_screen_interval_m,
        high_fluoride_neighbor_pct: pgData.high_fluoride_neighbor_pct,
        depth_estimation_method: pgData.depth_estimation_method,
        approximation_method: pgData.approximation_method,
        prediction_engine: prediction.prediction_engine,
        data_sources_used: sources,
      };

      let nextStep;
      if (wbCtx.is_open_water) {
        nextStep = `This point is inside ${wbCtx.water_body_name} (${wbCtx.water_body_type}). Select a dry onshore/land coordinate for borehole siting or evaluate surface intake & treatment options.`;
      } else if (vesSummary) {
        nextStep =
          "Cross-check the inverted target aquifer depth, water-body proximity, rock/digging constraints, and recommended rig before permitting.";
      } else {
        nextStep =
          "Upload a VES sounding CSV (ab2, rho_a) or verify local water-table depth and lithology before starting excavation or drilling.";
      }

      return res.json({
        core_purpose:
          "Realistic water-body & marine/lake detection, water-level & depth assessment, soil & manual-digging/rock evaluation, drilling method guidance, 30d rain-vs-ET0 balance, 14d rainfall forecast, earth profile to the core, and 1D VES inversion.",
        latitude,
        longitude,
        intended_use: intendedUse,
        parcel_1cm2: parcel1cm2,
        hit_probability_pct: prediction.hit_probability_pct,
        estimated_depth_range_m: prediction.estimated_depth_range_m,
        estimated_static_water_level_m: prediction.estimated_static_water_level_m,
        estimated_drilling_cost_kes: prediction.estimated_drilling_cost_kes,
        water_quality_alerts: prediction.water_quality_alerts,
        water_body: wbCtx,
        meteorology_rainfall: meteoCtx,
        soil_and_digging: prediction.soil_and_digging,
        earth_layout_to_core: prediction.earth_layout_to_core,
        spatial_context: spatialCtx,
        ves_layers: vesLayers,
        ves_inversion: vesSummary,
        recommended_next_step: nextStep,
      });
    } catch (err) {
      return res.status(err.status || 500).json({
        detail: err.message || "Site analysis failed.",
      });
    }
  });

  // --- Auth Router ---
  const authRouter = express.Router();

  authRouter.post("/signup", async (req, res) => {
    try {
      const name = String(req.body?.name || "").trim();
      const password = String(req.body?.password || "");
      const role = req.body?.role;

      if (!name || name.length > 100) {
        return res.status(422).json({ detail: "Name cannot be blank." });
      }
      if (password.length < 12 || password.length > 128) {
        return res.status(422).json({ detail: "Password must be at least 12 characters." });
      }
      if (role !== "customer" && role !== "provider") {
        return res.status(422).json({ detail: "Role must be 'customer' or 'provider'." });
      }

      const email = normalizeEmail(req.body?.email);
      if (store.users.some((u) => u.email === email)) {
        return res.status(409).json({ detail: "An account with this email already exists." });
      }

      const newUser = {
        name,
        email,
        password_hash: hashPassword(password),
        google_sub: null,
        role,
        is_active: true,
        created_at: new Date().toISOString(),
      };
      await store.insertRow("users", newUser);
      const token = await store.createSession(newUser.id);
      setSessionCookie(req, res, token);

      return res.status(201).json({
        user: { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role },
      });
    } catch (err) {
      return res.status(err.status || 500).json({ detail: err.message || "Signup failed." });
    }
  });

  authRouter.post("/signin", async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const password = String(req.body?.password || "");
      const user = store.users.find((u) => u.email === email);
      if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ detail: "Email or password is incorrect." });
      }
      const token = await store.createSession(user.id);
      setSessionCookie(req, res, token);
      return res.json({
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      });
    } catch (err) {
      return res.status(err.status || 422).json({ detail: err.message });
    }
  });

  authRouter.get("/session", (req, res) => {
    const user = resolveSessionUser(store, req);
    if (!user) {
      if (req.cookies?.[COOKIE_NAME]) clearSessionCookie(req, res);
      return res.json({ user: null });
    }
    return res.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  });

  authRouter.post("/signout", async (req, res) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) {
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      await store.dropSession(tokenHash);
    }
    clearSessionCookie(req, res);
    return res.json({ signed_out: true });
  });

  authRouter.get("/google/config", (_req, res) => {
    const clientId = googleClientId();
    if (!clientId) {
      return res.status(503).json({
        detail:
          "Google sign-in is not configured. Set HYDROAI_GOOGLE_CLIENT_ID (a Google OAuth 2.0 Web client ID) and register this origin as an authorized JavaScript origin.",
      });
    }
    return res.json({ client_id: clientId });
  });

  authRouter.post("/google", async (req, res) => {
    try {
      const clientId = googleClientId();
      if (!clientId) {
        return res.status(503).json({ detail: "Google sign-in is not configured on this server." });
      }
      const credential = String(req.body?.credential || "").trim();
      const requestedRole = req.body?.role;
      if (!credential || credential.split(".").length !== 3) {
        return res.status(422).json({ detail: "A Google ID token (credential) is required." });
      }

      const { OAuth2Client } = await import("google-auth-library");
      const client = new OAuth2Client(clientId);
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: clientId,
      });
      const payload = ticket.getPayload() || {};
      const email = String(payload.email || "").toLowerCase();
      const googleSub = String(payload.sub || "");
      if (!email || payload.email_verified !== true) {
        return res.status(422).json({ detail: "A verified Google email address is required." });
      }

      const bootstrapAdminEmail = (
        process.env.HYDROAI_BOOTSTRAP_ADMIN_EMAIL || "joshuaguda281@gmail.com"
      ).toLowerCase();

      let user = store.users.find((u) => u.email === email);
      if (!user) {
        const displayName = String(payload.name || email.split("@")[0] || "HydroAI User").slice(0, 100);
        const role =
          email === bootstrapAdminEmail
            ? "admin"
            : requestedRole === "provider"
              ? "provider"
              : "customer";
        const newUser = {
          name: displayName,
          email,
          password_hash: null,
          google_sub: googleSub || null,
          role,
          is_active: true,
          created_at: new Date().toISOString(),
        };
        await store.insertRow("users", newUser);
        user = newUser;
      } else {
        if (!user.is_active) {
          return res.status(403).json({ detail: "This account has been deactivated by an administrator." });
        }
        const patch = {};
        if (googleSub && user.google_sub !== googleSub) patch.google_sub = googleSub;
        if (payload.name && user.name !== payload.name) patch.name = String(payload.name).slice(0, 100);
        if (email === bootstrapAdminEmail && user.role !== "admin") patch.role = "admin";
        if (Object.keys(patch).length) {
          Object.assign(user, patch);
          await store.saveRow("users", user);
        }
      }

      const token = await store.createSession(user.id);
      setSessionCookie(req, res, token);
      return res.json({
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      });
    } catch (err) {
      return res.status(err.status || 401).json({
        detail: err.message || "Google sign-in could not be verified.",
      });
    }
  });

  app.use("/auth", authRouter);

  // --- Providers Router ---
  const providersRouter = express.Router();

  providersRouter.get("/me", authMiddleware, (req, res) => {
    if (req.currentUser.role !== "provider") {
      return res.status(403).json({
        detail: "Only drilling provider accounts can access provider profiles.",
      });
    }
    const profile = store.providerProfiles.find((p) => p.user_id === req.currentUser.id) || null;
    return res.json({ profile });
  });

  providersRouter.post("/profile", authMiddleware, async (req, res) => {
    if (req.currentUser.role !== "provider") {
      return res.status(403).json({
        detail: "Only drilling provider accounts can create provider profiles.",
      });
    }
    if (store.providerProfiles.some((p) => p.user_id === req.currentUser.id)) {
      return res.status(409).json({ detail: "This account already has a provider profile." });
    }

    const businessName = String(req.body?.business_name || "").trim();
    const contactPhone = String(req.body?.contact_phone || "").trim();
    const county = String(req.body?.county || "").trim();
    const serviceAreas = [...new Set((req.body?.service_areas || []).map((s) => String(s).trim()).filter(Boolean))];
    const services = [...new Set((req.body?.services || []).map((s) => String(s).trim()).filter(Boolean))];

    if (businessName.length < 2 || contactPhone.length < 7 || county.length < 2) {
      return res.status(422).json({
        detail: "Business name, phone number and county are required.",
      });
    }
    if (!serviceAreas.length || !services.length) {
      return res.status(422).json({
        detail: "Provide at least one service area and one service.",
      });
    }

    const now = new Date().toISOString();
    const profile = {
      id: crypto.randomUUID(),
      user_id: req.currentUser.id,
      business_name: businessName,
      contact_phone: contactPhone,
      county,
      service_areas: serviceAreas,
      services,
      rigs_and_equipment: String(req.body?.rigs_and_equipment || "").trim(),
      wra_licence_number: String(req.body?.wra_licence_number || "").trim() || null,
      nca_registration_number: String(req.body?.nca_registration_number || "").trim() || null,
      verification_status: "Pending",
      availability_status: "Available",
      created_at: now,
      updated_at: now,
    };
    await store.insertRow("providers", profile);

    return res.status(201).json({
      message: "Provider profile created. It is pending verification.",
      profile,
    });
  });

  app.use("/providers", providersRouter);

  // --- Quotes Router ---
  const quotesRouter = express.Router();

  quotesRouter.post("/", authMiddleware, async (req, res) => {
    if (req.currentUser.role !== "customer") {
      return res.status(403).json({
        detail: "Only customer accounts can submit borehole quote requests.",
      });
    }
    const targetDepthM = Number(req.body?.target_depth_m);
    const ratePerMKes = Number(req.body?.rate_per_m_kes);
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    if (
      !Number.isFinite(targetDepthM) ||
      targetDepthM <= 0 ||
      !Number.isFinite(ratePerMKes) ||
      ratePerMKes <= 0 ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude)
    ) {
      return res.status(422).json({ detail: "Invalid quote request parameters." });
    }

    const now = new Date().toISOString();
    const quote = {
      id: crypto.randomUUID(),
      customer_id: req.currentUser.id,
      customer_name: req.currentUser.name,
      customer_email: req.currentUser.email,
      provider_id: String(req.body?.provider_id || ""),
      provider_name: String(req.body?.provider_name || ""),
      area_label: String(req.body?.area_label || "Selected site"),
      latitude,
      longitude,
      parcel_id: req.body?.parcel_id ? String(req.body.parcel_id) : null,
      target_depth_m: Math.round(targetDepthM),
      water_use: String(req.body?.water_use || "Domestic"),
      include_permits: Boolean(req.body?.include_permits ?? true),
      rate_per_m_kes: Math.round(ratePerMKes),
      estimated_drilling_kes: Math.round(targetDepthM * ratePerMKes),
      quoted_total_kes: null,
      site_notes: req.body?.site_notes ? String(req.body.site_notes) : null,
      driller_notes: null,
      site_snapshot: req.body?.site_snapshot || {},
      status: "New",
      created_at: now,
      updated_at: now,
    };
    await store.insertRow("quotes", quote);
    return res.status(201).json(quote);
  });

  quotesRouter.get("/", authMiddleware, (req, res) => {
    const { quote_status: quoteStatus, provider_id: providerId } = req.query;
    let items = store.quoteRequests;

    if (req.currentUser.role === "customer") {
      items = items.filter((q) => q.customer_id === req.currentUser.id);
    } else if (req.currentUser.role === "provider") {
      const effectiveProviderId = req.currentUser.provider_id;
      if (!effectiveProviderId) return res.json([]);
      if (providerId && providerId !== effectiveProviderId) {
        return res.status(403).json({
          detail: "You can only view requests assigned to your provider profile.",
        });
      }
      items = items.filter((q) => q.provider_id === effectiveProviderId);
    } else if (req.currentUser.role !== "admin") {
      return res.status(403).json({ detail: "Unsupported role." });
    }

    if (quoteStatus) {
      items = items.filter((q) => q.status === quoteStatus);
    }
    return res.json(items);
  });

  quotesRouter.patch("/:quoteId/status", authMiddleware, async (req, res) => {
    if (req.currentUser.role !== "provider") {
      return res.status(403).json({
        detail: "Only drilling providers can update quote request status.",
      });
    }
    if (!req.currentUser.provider_id) {
      return res.status(403).json({
        detail: "This provider account is not yet linked to a drilling provider profile.",
      });
    }

    const existing = store.quoteRequests.find(
      (q) => q.id === req.params.quoteId && q.provider_id === req.currentUser.provider_id
    );
    if (!existing) {
      return res.status(404).json({ detail: "Quote not found." });
    }

    const nextStatus = req.body?.status;
    if (
      nextStatus !== existing.status &&
      !(ALLOWED_STATUS_TRANSITIONS[existing.status] || []).includes(nextStatus)
    ) {
      return res.status(409).json({
        detail: `Invalid status transition from '${existing.status}' to '${nextStatus}'.`,
      });
    }

    existing.status = nextStatus;
    if (req.body?.quoted_total_kes !== undefined && req.body?.quoted_total_kes !== null) {
      existing.quoted_total_kes = Number(req.body.quoted_total_kes);
    }
    if (req.body?.driller_notes !== undefined && req.body?.driller_notes !== null) {
      existing.driller_notes = String(req.body.driller_notes);
    }
    existing.updated_at = new Date().toISOString();
    await store.saveRow("quotes", existing);

    return res.json(existing);
  });

  app.use("/quotes", quotesRouter);

  // --- Evidence Registry Router ---
  app.get("/api/boreholes/:boreholeId/evidence", (req, res) => {
    const boreholeId = Number(req.params.boreholeId);
    if (!store.boreholes.some((b) => b.id === boreholeId)) {
      return res.status(404).json({ detail: "Borehole not found." });
    }
    const evidence = store.boreholeEvidence
      .filter((e) => e.borehole_id === boreholeId)
      .sort((a, b) => b.id - a.id);
    return res.json({ borehole_id: boreholeId, count: evidence.length, evidence });
  });

  app.get("/api/evidence/summary", (_req, res) => {
    const distinctBoreholes = new Set(store.boreholeEvidence.map((e) => e.borehole_id));
    const countByStatus = (st) =>
      store.boreholeEvidence.filter((e) => e.review_status === st).length;
    return res.json({
      evidence_registry: {
        total_evidence: store.boreholeEvidence.length,
        boreholes_with_evidence: distinctBoreholes.size,
        unreviewed: countByStatus("unreviewed"),
        source_supported: countByStatus("source_supported"),
        independently_verified: countByStatus("independently_verified"),
        rejected: countByStatus("rejected"),
      },
    });
  });

  app.get("/api/evidence/registry", (_req, res) => {
    const evidence = [...store.boreholeEvidence]
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
      .slice(0, 150);
    const boreholes = [...store.boreholes]
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
      .slice(0, 150);
    return res.json({ evidence, boreholes });
  });

  app.post("/api/boreholes/:boreholeId/evidence", requireEvidenceApiKey, async (req, res) => {
    const boreholeId = Number(req.params.boreholeId);
    const sourceName = String(req.body?.source_name || "").trim();
    const sourceReference = String(req.body?.source_reference || "").trim();
    if (!sourceName || !sourceReference) {
      return res.status(422).json({ detail: "source_name and source_reference must not be blank." });
    }
    store.counters.boreholeEvidence += 1;
    const created = {
      id: store.counters.boreholeEvidence,
      borehole_id: boreholeId,
      source_type: req.body?.source_type || "other",
      source_name: sourceName,
      source_reference: sourceReference,
      source_document_title: req.body?.source_document_title || null,
      source_date: req.body?.source_date || null,
      reported_outcome: req.body?.reported_outcome ?? null,
      reported_total_depth_m: req.body?.reported_total_depth_m ?? null,
      reported_yield_m3_hr: req.body?.reported_yield_m3_hr ?? null,
      reported_water_level_m: req.body?.reported_water_level_m ?? null,
      reported_static_water_level_m: req.body?.reported_static_water_level_m ?? null,
      reported_ec_us_cm: req.body?.reported_ec_us_cm ?? null,
      reported_tds_mg_l: req.body?.reported_tds_mg_l ?? null,
      review_status: "unreviewed",
      reviewer: null,
      reviewed_at: null,
      review_notes: null,
      created_at: new Date().toISOString(),
    };
    await store.insertRow("evidence", created);
    return res.status(201).json({ message: "Evidence entry created as unreviewed.", evidence: created });
  });

  app.patch("/api/evidence/:evidenceId/review", requireEvidenceApiKey, async (req, res) => {
    const evidenceId = Number(req.params.evidenceId);
    const entry = store.boreholeEvidence.find((e) => e.id === evidenceId);
    if (!entry) {
      return res.status(404).json({ detail: "Evidence entry not found." });
    }
    const reviewer = String(req.body?.reviewer || "").trim() || null;
    if (req.body?.review_status === "independently_verified" && !reviewer) {
      return res.status(422).json({
        detail: "A named reviewer is required for independently_verified evidence.",
      });
    }
    entry.review_status = req.body?.review_status;
    entry.reviewer = reviewer;
    entry.reviewed_at =
      entry.review_status !== "unreviewed" && reviewer ? new Date().toISOString() : null;
    entry.review_notes = req.body?.review_notes ?? entry.review_notes;
    await store.saveRow("evidence", entry);
    return res.json({
      message: "Evidence review status updated.",
      warning:
        "This changes only the evidence entry. It does not change boreholes.outcome_verified or any borehole measurement.",
      evidence: entry,
    });
  });

  // --- Admin Portal Router ---
  const adminRouter = express.Router();
  adminRouter.use(adminMiddleware);

  adminRouter.get("/overview", (req, res) => {
    const counts = {};
    const models = [];
    for (const [key, meta] of Object.entries(MODEL_REGISTRY)) {
      const col = getCollectionForModel(store, key) || [];
      counts[key] = col.length;
      models.push({
        name: key,
        label: meta.label,
        singular: meta.singular,
        group: meta.group,
        count: col.length,
        editable: meta.editable,
        creatable: meta.editable,
      });
    }
    const recentActions = [...store.auditLogs].reverse().slice(0, 12);
    return res.json({
      admin_user: {
        id: req.currentUser.id,
        name: req.currentUser.name,
        email: req.currentUser.email,
      },
      storage_mode: store.mode === "postgres" ? "postgres" : "in_memory_node",
      is_seeded: store.platformSettings.some((s) => s.key === "seed_v1"),
      models,
      counts,
      recent_actions: recentActions,
      settings: store.platformSettings,
    });
  });

  adminRouter.post("/seed-evidence", async (req, res) => {
    try {
      const created = new Date().toISOString();
      const seededEvidence = [];
      const references = new Set(store.boreholeEvidence.map((e) => e.source_reference));
      for (const template of [
        {
          borehole_id: 1,
          source_type: "wra_record",
          source_name: "Water Resources Authority (WRA)",
          source_reference: "WRA-NRB-2024-019",
          source_document_title: "Upper Hill Completion Log",
          reported_outcome: true,
          reported_total_depth_m: 195,
          reported_yield_m3_hr: 4.5,
          review_status: "independently_verified",
          reviewer: req.currentUser.email,
          review_notes: "Verified against WRA borehole registry.",
        },
        {
          borehole_id: 3,
          source_type: "pumping_test",
          source_name: "Karen Aquifer Consortium",
          source_reference: "PT-KRN-882",
          source_document_title: "24-Hour Constant Discharge Test",
          reported_outcome: true,
          reported_total_depth_m: 145,
          reported_yield_m3_hr: 5.2,
          review_status: "source_supported",
          reviewer: null,
          review_notes: "Awaiting final fluoride lab cross-check.",
        },
        {
          borehole_id: 5,
          source_type: "hydrogeological_survey",
          source_name: "Kajiado County Water Dept",
          source_reference: "KJD-SUR-041",
          source_document_title: "Dry Corridor Geophysical Report",
          reported_outcome: false,
          reported_total_depth_m: 275,
          reported_yield_m3_hr: 0.3,
          review_status: "unreviewed",
          reviewer: null,
          review_notes: "Uploaded for admin QA review.",
        },
      ]) {
        if (references.has(template.source_reference)) continue;
        const row = {
          ...template,
          source_date: null,
          reported_water_level_m: null,
          reported_static_water_level_m: null,
          reported_ec_us_cm: null,
          reported_tds_mg_l: null,
          reviewed_at: template.review_status === "unreviewed" ? null : created,
          created_at: created,
        };
        await store.insertRow("evidence", row);
        seededEvidence.push(row);
      }
      const existingMarker = store.platformSettings.find((s) => s.key === "seed_v1");
      if (!existingMarker) {
        await store.insertRow("settings", {
          key: "seed_v1",
          value: "true",
          description: "One-time sample hydrogeology seed marker",
          updated_at: created,
        });
      }
      await logAudit(
        store,
        req.currentUser,
        "CREATE",
        "seed_v1",
        "seed_v1",
        null,
        { inserted: seededEvidence.length },
        `Initialized sample hydrogeology records (${seededEvidence.length} new evidence rows)`
      );
      return res.json({
        seeded: seededEvidence.length > 0,
        inserted: seededEvidence.length,
        message:
          seededEvidence.length > 0
            ? "Initialized sample boreholes, fault line, evidence, and settings."
            : "Sample dataset already initialized.",
      });
    } catch (err) {
      return res.status(500).json({ detail: err.message || "Seeding failed." });
    }
  });

  adminRouter.get("/models/:modelName", (req, res) => {
    const { modelName } = req.params;
    const meta = MODEL_REGISTRY[modelName];
    if (!meta) return res.status(404).json({ detail: `Unknown model '${modelName}'.` });

    const search = String(req.query.search || "").trim().toLowerCase();
    const filterKey = req.query.filter_key ? String(req.query.filter_key) : null;
    const filterVal = req.query.filter_val ? String(req.query.filter_val) : null;
    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 100)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    let items = [...(getCollectionForModel(store, modelName) || [])];
    if (modelName === "users") items = items.map(sanitizeUser);

    if (search) {
      items = items.filter((row) =>
        meta.searchable.some((col) =>
          String(row[col] ?? "").toLowerCase().includes(search)
        )
      );
    }

    if (filterKey && filterVal && meta.filters?.[filterKey]) {
      if (["is_active", "is_successful", "high_fluoride"].includes(filterKey)) {
        const expected = filterVal.toLowerCase() === "true";
        items = items.filter((row) => Boolean(row[filterKey]) === expected);
      } else {
        items = items.filter((row) => String(row[filterKey]) === filterVal);
      }
    }

    items.sort((a, b) => {
      if (meta.pk === "id") {
        if (typeof a.id === "number" && typeof b.id === "number") return b.id - a.id;
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      }
      return String(a[meta.pk]).localeCompare(String(b[meta.pk]));
    });

    const total = items.length;
    const paged = items.slice(offset, offset + limit);
    return res.json({ model: modelName, meta, total, items: paged });
  });

  adminRouter.post("/models/:modelName", async (req, res) => {
    const { modelName } = req.params;
    const meta = MODEL_REGISTRY[modelName];
    if (!meta || !meta.editable) {
      return res.status(400).json({ detail: `Model '${modelName}' does not support creation.` });
    }
    const data = req.body?.data || {};
    const now = new Date().toISOString();
    let created;

    if (modelName === "users") {
      const pw = String(data.password || "HydroTemp2026!");
      if (pw.length < 8) {
        return res.status(422).json({ detail: "Password must be at least 8 characters." });
      }
      const email = String(data.email || "").trim().toLowerCase();
      if (store.users.some((u) => u.email === email)) {
        return res.status(409).json({ detail: "An account with this email already exists." });
      }
      store.counters.users += 1;
      const userObj = {
        name: String(data.name || "").trim(),
        email,
        password_hash: hashPassword(pw),
        google_sub: null,
        role: data.role || "customer",
        is_active: data.is_active === undefined ? true : coerceBool(data.is_active),
        created_at: now,
      };
      await store.insertRow("users", userObj);
      created = sanitizeUser(userObj);
    } else if (modelName === "boreholes") {
      created = {
        site_code: data.site_code || "",
        area_name: data.area_name || "",
        latitude: Number(data.latitude),
        longitude: Number(data.longitude),
        total_depth_m:
          data.total_depth_m !== null && data.total_depth_m !== undefined && data.total_depth_m !== ""
            ? Number(data.total_depth_m)
            : null,
        yield_m3_hr:
          data.yield_m3_hr !== null && data.yield_m3_hr !== undefined && data.yield_m3_hr !== ""
            ? Number(data.yield_m3_hr)
            : null,
        is_successful: data.is_successful === undefined ? true : coerceBool(data.is_successful),
        high_fluoride: data.high_fluoride === undefined ? false : coerceBool(data.high_fluoride),
        created_at: now,
      };
      await store.insertRow("boreholes", created);
    } else if (modelName === "fault_lines") {
      created = {
        name: String(data.name || ""),
        wkt_geometry: String(data.wkt_geometry || ""),
        created_at: now,
      };
      await store.insertRow("fault_lines", created);
    } else if (modelName === "providers") {
      created = {
        id: crypto.randomUUID(),
        user_id: Number(data.user_id),
        business_name: String(data.business_name || ""),
        contact_phone: String(data.contact_phone || ""),
        county: String(data.county || ""),
        service_areas: Array.isArray(data.service_areas) ? data.service_areas : [],
        services: Array.isArray(data.services) ? data.services : [],
        rigs_and_equipment: String(data.rigs_and_equipment || ""),
        wra_licence_number: data.wra_licence_number || null,
        nca_registration_number: data.nca_registration_number || null,
        verification_status: data.verification_status || "Pending",
        availability_status: data.availability_status || "Available",
        created_at: now,
        updated_at: now,
      };
      await store.insertRow("providers", created);
    } else if (modelName === "evidence") {
      created = {
        borehole_id: Number(data.borehole_id),
        source_type: data.source_type || "wra_record",
        source_name: String(data.source_name || ""),
        source_reference: String(data.source_reference || ""),
        source_document_title: data.source_document_title || null,
        source_date: null,
        reported_outcome: null,
        reported_total_depth_m:
          data.reported_total_depth_m !== null &&
          data.reported_total_depth_m !== undefined &&
          data.reported_total_depth_m !== ""
            ? Number(data.reported_total_depth_m)
            : null,
        reported_yield_m3_hr:
          data.reported_yield_m3_hr !== null &&
          data.reported_yield_m3_hr !== undefined &&
          data.reported_yield_m3_hr !== ""
            ? Number(data.reported_yield_m3_hr)
            : null,
        review_status: data.review_status || "unreviewed",
        review_notes: data.review_notes || null,
        reviewer: req.currentUser.email,
        reviewed_at: null,
        created_at: now,
      };
      await store.insertRow("evidence", created);
    } else if (modelName === "settings") {
      const key = String(data.key || "").trim();
      const existing = store.platformSettings.find((s) => s.key === key);
      if (existing) {
        existing.value = String(data.value ?? "");
        existing.description = String(data.description ?? existing.description);
        existing.updated_at = now;
        await store.saveRow("settings", existing);
        created = existing;
      } else {
        created = {
          key,
          value: String(data.value ?? ""),
          description: String(data.description ?? ""),
          updated_at: now,
        };
        await store.insertRow("settings", created);
      }
    } else {
      return res.status(400).json({ detail: "Unsupported model creation." });
    }

    await logAudit(store, req.currentUser, "CREATE", modelName, created[meta.pk], null, created);
    return res.status(201).json({ item: created });
  });

  adminRouter.patch("/models/:modelName/:itemId", async (req, res) => {
    const { modelName, itemId } = req.params;
    const meta = MODEL_REGISTRY[modelName];
    if (!meta || !meta.editable) {
      return res.status(400).json({ detail: `Model '${modelName}' is read-only.` });
    }
    const collection = getCollectionForModel(store, modelName);
    const pk = meta.pk;
    const record = collection?.find((r) => String(r[pk]) === String(itemId));
    if (!record) return res.status(404).json({ detail: "Record not found." });

    const beforeData = modelName === "users" ? sanitizeUser({ ...record }) : { ...record };
    const allowedFields = new Set(meta.fields.filter((f) => !f.readOnly).map((f) => f.name));
    const data = req.body?.data || {};
    const now = new Date().toISOString();

    for (const [key, val] of Object.entries(data)) {
      if (!allowedFields.has(key)) continue;
      if (modelName === "users" && key === "password") {
        if (val && String(val).trim()) {
          record.password_hash = hashPassword(String(val));
        }
        continue;
      }
      if (["is_active", "is_successful", "high_fluoride"].includes(key)) {
        record[key] = coerceBool(val);
      } else if (
        ["latitude", "longitude", "total_depth_m", "yield_m3_hr", "target_depth_m", "estimated_drilling_kes", "quoted_total_kes", "reported_total_depth_m", "reported_yield_m3_hr", "borehole_id", "user_id"].includes(
          key
        )
      ) {
        record[key] = val === null || val === "" ? null : Number(val);
      } else {
        record[key] = val;
      }
    }

    if (["providers", "quotes", "settings"].includes(modelName)) {
      record.updated_at = now;
    }
    if (modelName === "evidence" && "review_status" in data) {
      record.reviewer = req.currentUser.email;
      record.reviewed_at = now;
    }

    await store.saveRow(modelName, record);

    const afterData = modelName === "users" ? sanitizeUser({ ...record }) : { ...record };
    await logAudit(store, req.currentUser, "UPDATE", modelName, itemId, beforeData, afterData);
    return res.json({ item: afterData });
  });

  adminRouter.delete("/models/:modelName/:itemId", async (req, res) => {
    const { modelName, itemId } = req.params;
    const meta = MODEL_REGISTRY[modelName];
    if (!meta || !meta.editable) {
      return res.status(400).json({ detail: `Model '${modelName}' cannot be deleted.` });
    }
    if (modelName === "users" && String(req.currentUser.id) === String(itemId)) {
      return res.status(400).json({ detail: "You cannot delete your own active admin account." });
    }
    const collection = getCollectionForModel(store, modelName);
    const pk = meta.pk;
    const idx = collection?.findIndex((r) => String(r[pk]) === String(itemId));
    if (idx === undefined || idx === -1) {
      return res.status(404).json({ detail: "Record not found." });
    }
    const [removed] = collection.splice(idx, 1);
    await store.deleteRow(modelName, itemId);
    const beforeData = modelName === "users" ? sanitizeUser(removed) : removed;
    await logAudit(store, req.currentUser, "DELETE", modelName, itemId, beforeData, null);
    return res.json({ deleted: true, id: itemId });
  });

  adminRouter.post("/models/:modelName/bulk", async (req, res) => {
    const { modelName } = req.params;
    const meta = MODEL_REGISTRY[modelName];
    if (!meta) return res.status(404).json({ detail: `Unknown model '${modelName}'.` });

    const action = req.body?.action;
    let ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (modelName === "users" && (action === "deactivate" || action === "delete")) {
      ids = ids.filter((id) => id !== String(req.currentUser.id));
    }
    if (!ids.length) return res.json({ updated: 0 });

    const idSet = new Set(ids);
    const collection = getCollectionForModel(store, modelName);
    const pk = meta.pk;
    let affected = 0;
    const now = new Date().toISOString();

    if (action === "delete") {
      const removedIds = [];
      for (const item of collection) {
        if (idSet.has(String(item[pk]))) removedIds.push(String(item[pk]));
      }
      for (let i = collection.length - 1; i >= 0; i--) {
        if (idSet.has(String(collection[i][pk]))) {
          collection.splice(i, 1);
          affected += 1;
        }
      }
      for (const removedId of removedIds) {
        await store.deleteRow(modelName, removedId);
      }
    } else {
      for (const item of collection) {
        if (!idSet.has(String(item[pk]))) continue;
        if (action === "activate" && modelName === "users") item.is_active = true;
        else if (action === "deactivate" && modelName === "users") item.is_active = false;
        else if (action === "mark_successful" && modelName === "boreholes") item.is_successful = true;
        else if (action === "mark_dry" && modelName === "boreholes") item.is_successful = false;
        else if (action === "verify" && modelName === "providers") item.verification_status = "Verified";
        else if (action === "reject" && modelName === "providers") item.verification_status = "Rejected";
        else if (action === "verify" && modelName === "evidence") {
          item.review_status = "independently_verified";
          item.reviewer = req.currentUser.email;
          item.reviewed_at = now;
        } else if (action === "reject" && modelName === "evidence") {
          item.review_status = "rejected";
          item.reviewer = req.currentUser.email;
          item.reviewed_at = now;
        } else {
          return res.status(400).json({ detail: `Unsupported bulk action '${action}' for ${modelName}.` });
        }
        affected += 1;
      }
      for (const item of collection) {
        if (idSet.has(String(item[pk]))) {
          await store.saveRow(modelName, item);
        }
      }
    }

    await logAudit(store, req.currentUser, "BULK", modelName, ids.join(","), null, {
      action,
      count: affected,
    });
    return res.json({ updated: affected });
  });

  app.use("/admin-api", adminRouter);

  // --- Standalone Module Routers ---
  app.get("/water-body/health", (_req, res) => res.json({ status: "ok", router: "water_body" }));
  app.get("/water-body/check", async (req, res) => {
    const lat = parseFloat(req.query.latitude);
    const lon = parseFloat(req.query.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ detail: "Invalid coordinates." });
    }
    const wb = await detectWaterBody(lat, lon);
    return res.json({ latitude: lat, longitude: lon, ...wb });
  });

  app.get("/soil-digging/health", (_req, res) => res.json({ status: "ok", router: "soil_digging" }));
  app.post("/soil-digging/assess", (req, res) => {
    const b = req.body || {};
    const depthMin = Number(b.depth_min_m || 80);
    const depthMax = Math.max(depthMin + 10, Number(b.depth_max_m || 140));
    const result = buildSoilAndDiggingAssessment({
      lat: Number(b.latitude ?? -1.29),
      lon: Number(b.longitude ?? 36.82),
      slopeDeg: Number(b.slope_deg ?? 3.0),
      faultDistM: b.nearest_fault_m !== undefined && b.nearest_fault_m !== null ? Number(b.nearest_fault_m) : null,
      estSwlM: Number(b.estimated_static_water_level_m ?? 25.0),
      depthRangeM: [depthMin, depthMax],
      meteoCtx: { soil_moisture_0_10cm: b.soil_moisture_0_10cm ?? null },
      vesSummary: b.shallow_resistivity_ohm_m
        ? { layers: [{ resistivity_ohm_m: Number(b.shallow_resistivity_ohm_m) }] }
        : null,
      wbCtx: {
        is_open_water: Boolean(b.is_open_water),
        water_body_type: b.water_body_type || "Land Site",
        water_body_name: b.water_body_name || "Inland / Terrestrial Ground",
        water_column_depth_m: b.water_column_depth_m ?? null,
      },
    });
    return res.json(result);
  });

  app.get("/earth-layer/health", (_req, res) => res.json({ status: "ok", router: "earth_layer" }));
  app.post("/earth-layer/profile", (req, res) => {
    const b = req.body || {};
    const depthMin = Number(b.depth_min_m || 80);
    const depthMax = Math.max(depthMin + 10, Number(b.depth_max_m || 140));
    const layers = buildEarthLayoutToCore({
      depthRangeM: [depthMin, depthMax],
      estSwlM: Number(b.estimated_static_water_level_m ?? 25.0),
      soilType: b.dominant_soil_type || "Reddish-Brown Lateritic Loam & Weathered Saprolite",
      wbCtx: {
        is_open_water: Boolean(b.is_open_water),
        water_body_type: b.water_body_type || "Land Site",
        water_body_name: b.water_body_name || "Inland / Terrestrial Ground",
        water_column_depth_m: b.water_column_depth_m ?? null,
      },
    });
    return res.json({ layers });
  });
}
