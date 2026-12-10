import { signInWithPopup, signOut } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from "./firebase.js";

export const BOOTSTRAP_ADMIN_EMAIL = "joshuaguda281@gmail.com";

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const SOURCE_TYPES = new Set([
  "wra_record",
  "completion_report",
  "pumping_test",
  "hydrogeological_survey",
  "government_dataset",
  "academic_publication",
  "contractor_record",
  "other",
]);
const REVIEW_STATUSES = new Set([
  "unreviewed",
  "source_supported",
  "independently_verified",
  "rejected",
]);
const WATER_USES = new Set(["Domestic", "Irrigation", "Commercial"]);
const QUOTE_STATUSES = new Set(["New", "Contacted", "Site Visited", "Quoted", "Declined"]);
const VERIFICATION_STATUSES = new Set(["Pending", "Verified", "Rejected"]);
const AVAILABILITY_STATUSES = new Set(["Available", "Paused"]);

function sanitizeId(value, fallback = "item") {
  const cleaned = String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .slice(0, 128);
  if (cleaned && ID_REGEX.test(cleaned)) return cleaned;
  return fallback;
}

function generateId(prefix = "rec") {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return sanitizeId(raw, `${prefix}-${Date.now()}`);
}

function clampString(value, maxLen, fallback = "") {
  const str = String(value ?? "").trim();
  if (!str) return fallback;
  return str.slice(0, maxLen);
}

function formatTs(ts) {
  if (!ts) return "";
  if (typeof ts?.toDate === "function") {
    return ts.toDate().toISOString();
  }
  return String(ts);
}

function normalizeUserDoc(uid, data) {
  return {
    id: uid,
    uid,
    name: data.name || "HydroAI User",
    email: data.email || "",
    role: data.role || "customer",
    is_active: data.is_active !== false,
    created_at: formatTs(data.created_at),
    updated_at: formatTs(data.updated_at),
  };
}

let pendingRoleOverride = null;
const inFlightProfileMap = new Map();

export async function resolveUserProfileFromAuth(firebaseUser, preferredRole = null) {
  if (!firebaseUser) return null;
  const uid = firebaseUser.uid;
  if (inFlightProfileMap.has(uid)) {
    return inFlightProfileMap.get(uid);
  }

  const effectiveRole = preferredRole || pendingRoleOverride;
  const promise = (async () => {
    const userRef = doc(db, "users", uid);
    const email = clampString(firebaseUser.email || "", 254, "user@hydroai.local").toLowerCase();
    const isBootstrapAdmin =
      email === BOOTSTRAP_ADMIN_EMAIL && firebaseUser.emailVerified === true;

    let snap;
    try {
      snap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }

    if (!snap.exists()) {
      let targetRole = "customer";
      if (isBootstrapAdmin) {
        targetRole = "admin";
      } else if (effectiveRole === "provider") {
        targetRole = "provider";
      }

      const displayName = clampString(
        firebaseUser.displayName || email.split("@")[0] || "HydroAI User",
        100,
        "HydroAI User"
      );

      const payload = {
        uid,
        name: displayName,
        email,
        role: targetRole,
        is_active: true,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };

      try {
        await setDoc(userRef, payload);
        snap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
      }
    } else {
      const existing = snap.data();
      if (existing.is_active === false) {
        await signOut(auth);
        throw new Error("This account has been deactivated by an administrator.");
      }
      if (isBootstrapAdmin && existing.role !== "admin") {
        try {
          await updateDoc(userRef, {
            role: "admin",
            updated_at: serverTimestamp(),
          });
          snap = await getDoc(userRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        }
      }
    }

    const profile = normalizeUserDoc(uid, snap.data());

    if (profile.role !== "admin") {
      try {
        const adminSnap = await getDoc(doc(db, "admins", uid));
        if (adminSnap.exists()) {
          profile.role = "admin";
        }
      } catch {
        // Ignore if admin marker not present
      }
    }

    return profile;
  })().finally(() => {
    inFlightProfileMap.delete(uid);
    pendingRoleOverride = null;
  });

  inFlightProfileMap.set(uid, promise);
  return promise;
}

export async function signInWithGoogleRole(preferredRole = "customer") {
  pendingRoleOverride = preferredRole;
  try {
    const credential = await signInWithPopup(auth, googleProvider);
    if (!credential.user.emailVerified) {
      await signOut(auth);
      throw new Error("A verified Google email address is required to continue.");
    }
    return await resolveUserProfileFromAuth(credential.user, preferredRole);
  } catch (err) {
    pendingRoleOverride = null;
    throw err;
  }
}

export async function signOutAccount() {
  await signOut(auth);
}

export async function fetchPublicSettingsFromFirestore() {
  try {
    const q = query(collection(db, "platform_settings"), limit(50));
    const snap = await getDocs(q);
    const out = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (data?.key) out[data.key] = data.value;
    });
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "platform_settings");
  }
}

export async function fetchMyProviderProfile(uid) {
  if (!uid) return null;
  const path = `provider_profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, "provider_profiles", uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      ...data,
      created_at: formatTs(data.created_at),
      updated_at: formatTs(data.updated_at),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createMyProviderProfile(uid, payload) {
  if (!uid) throw new Error("Sign in required.");
  const serviceAreas = (Array.isArray(payload.service_areas) ? payload.service_areas : [])
    .map((s) => clampString(s, 100))
    .filter(Boolean)
    .slice(0, 30);
  const services = (Array.isArray(payload.services) ? payload.services : [])
    .map((s) => clampString(s, 100))
    .filter(Boolean)
    .slice(0, 30);

  if (!serviceAreas.length || !services.length) {
    throw new Error("Enter at least one service area and one service.");
  }

  const businessName = clampString(payload.business_name, 200);
  const contactPhone = clampString(payload.contact_phone, 30);
  const county = clampString(payload.county, 100);
  if (businessName.length < 2 || contactPhone.length < 7 || county.length < 2) {
    throw new Error("Business name, valid phone number, and county are required.");
  }

  const docData = {
    user_id: uid,
    business_name: businessName,
    contact_phone: contactPhone,
    county,
    service_areas: serviceAreas,
    services,
    rigs_and_equipment: clampString(payload.rigs_and_equipment, 1000),
    verification_status: "Pending",
    availability_status: "Available",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  const wra = clampString(payload.wra_licence_number, 100);
  if (wra) docData.wra_licence_number = wra;
  const nca = clampString(payload.nca_registration_number, 100);
  if (nca) docData.nca_registration_number = nca;

  const path = `provider_profiles/${uid}`;
  try {
    await setDoc(doc(db, "provider_profiles", uid), docData);
    const saved = await getDoc(doc(db, "provider_profiles", uid));
    const data = saved.data();
    return {
      id: saved.id,
      ...data,
      created_at: formatTs(data.created_at),
      updated_at: formatTs(data.updated_at),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchUserQuotesFromFirestore(user) {
  if (!user?.uid) return [];
  const colRef = collection(db, "quote_requests");
  let q;
  if (user.role === "admin") {
    q = query(colRef, limit(50));
  } else if (user.role === "provider") {
    q = query(colRef, where("provider_id", "==", user.uid), limit(50));
  } else {
    q = query(colRef, where("customer_id", "==", user.uid), limit(50));
  }

  try {
    const snap = await getDocs(q);
    const items = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      items.push({
        id: docSnap.id,
        ...data,
        created_at: formatTs(data.created_at),
        updated_at: formatTs(data.updated_at),
      });
    });
    items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "quote_requests");
  }
}

export async function createQuoteRequestInFirestore(user, payload) {
  if (!user?.uid) {
    const err = new Error("Authentication required.");
    err.status = 401;
    throw err;
  }

  const quoteId = generateId("quote");
  const targetDepthM = Math.min(1500, Math.max(1, Math.round(Number(payload.target_depth_m) || 120)));
  const ratePerMKes = Math.min(1000000, Math.max(1, Math.round(Number(payload.rate_per_m_kes) || 5000)));
  const lat = Math.min(90, Math.max(-90, Number(payload.latitude ?? -1.2921)));
  const lng = Math.min(180, Math.max(-180, Number(payload.longitude ?? 36.8219)));
  const waterUse = WATER_USES.has(payload.water_use) ? payload.water_use : "Domestic";

  const docData = {
    customer_id: user.uid,
    customer_name: clampString(user.name, 100, "HydroAI Customer"),
    customer_email: clampString(user.email || auth.currentUser?.email, 254, "customer@hydroai.local"),
    provider_id: sanitizeId(payload.provider_id, "ridgeway"),
    provider_name: clampString(payload.provider_name, 200, "Drilling Provider"),
    area_label: clampString(payload.area_label, 250, "Selected site"),
    latitude: lat,
    longitude: lng,
    target_depth_m: targetDepthM,
    water_use: waterUse,
    include_permits: Boolean(payload.include_permits ?? true),
    rate_per_m_kes: ratePerMKes,
    estimated_drilling_kes: Math.round(targetDepthM * ratePerMKes),
    status: "New",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  const parcelId = clampString(payload.parcel_id, 120);
  if (parcelId) docData.parcel_id = parcelId;
  const siteNotes = clampString(payload.site_notes, 1000);
  if (siteNotes) docData.site_notes = siteNotes;

  const path = `quote_requests/${quoteId}`;
  try {
    await setDoc(doc(db, "quote_requests", quoteId), docData);
    const snap = await getDoc(doc(db, "quote_requests", quoteId));
    const data = snap.data();
    return {
      id: snap.id,
      ...data,
      created_at: formatTs(data.created_at),
      updated_at: formatTs(data.updated_at),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateQuoteStatusInFirestore(quoteId, nextStatus, extra = {}) {
  const safeStatus = QUOTE_STATUSES.has(nextStatus) ? nextStatus : "Contacted";
  const path = `quote_requests/${quoteId}`;
  const patch = {
    status: safeStatus,
    updated_at: serverTimestamp(),
  };
  if (extra.quoted_total_kes !== undefined && extra.quoted_total_kes !== null && extra.quoted_total_kes !== "") {
    patch.quoted_total_kes = Math.max(0, Number(extra.quoted_total_kes));
  }
  if (extra.driller_notes !== undefined && extra.driller_notes !== null && String(extra.driller_notes).trim()) {
    patch.driller_notes = clampString(extra.driller_notes, 1000);
  }

  try {
    await updateDoc(doc(db, "quote_requests", quoteId), patch);
    const snap = await getDoc(doc(db, "quote_requests", quoteId));
    const data = snap.data();
    return {
      id: snap.id,
      ...data,
      created_at: formatTs(data.created_at),
      updated_at: formatTs(data.updated_at),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchEvidenceSummaryFromFirestore() {
  try {
    const q = query(collection(db, "borehole_evidence"), limit(200));
    const snap = await getDocs(q);
    const distinctBoreholes = new Set();
    let total = 0;
    let unreviewed = 0;
    let sourceSupported = 0;
    let verified = 0;
    let rejected = 0;

    snap.forEach((docSnap) => {
      const data = docSnap.data();
      total += 1;
      if (data.borehole_id) distinctBoreholes.add(String(data.borehole_id));
      if (data.review_status === "unreviewed") unreviewed += 1;
      else if (data.review_status === "source_supported") sourceSupported += 1;
      else if (data.review_status === "independently_verified") verified += 1;
      else if (data.review_status === "rejected") rejected += 1;
    });

    return {
      total_evidence: total,
      boreholes_with_evidence: distinctBoreholes.size,
      unreviewed,
      source_supported: sourceSupported,
      independently_verified: verified,
      rejected,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "borehole_evidence");
  }
}

export async function fetchBoreholeEvidenceFromFirestore(boreholeId) {
  const cleanId = sanitizeId(String(boreholeId), "");
  if (!cleanId) return [];
  try {
    const q = query(
      collection(db, "borehole_evidence"),
      where("borehole_id", "==", cleanId),
      limit(50)
    );
    const snap = await getDocs(q);
    const rows = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      rows.push({
        id: docSnap.id,
        ...data,
        created_at: formatTs(data.created_at),
        updated_at: formatTs(data.updated_at),
      });
    });
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "borehole_evidence");
  }
}

export async function fetchEvidenceRegistryCatalogFromFirestore() {
  try {
    const [evSnap, bhSnap] = await Promise.all([
      getDocs(query(collection(db, "borehole_evidence"), limit(150))),
      getDocs(query(collection(db, "boreholes"), limit(150))),
    ]);

    const evidence = [];
    evSnap.forEach((docSnap) => {
      const data = docSnap.data();
      evidence.push({
        id: docSnap.id,
        ...data,
        created_at: formatTs(data.created_at),
        updated_at: formatTs(data.updated_at),
      });
    });

    const boreholes = [];
    bhSnap.forEach((docSnap) => {
      const data = docSnap.data();
      boreholes.push({
        id: docSnap.id,
        ...data,
        created_at: formatTs(data.created_at),
        updated_at: formatTs(data.updated_at),
      });
    });

    return { evidence, boreholes };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "borehole_evidence");
  }
}

// --- Admin Portal Data Layer ---

export const ADMIN_MODEL_REGISTRY = {
  users: {
    label: "Users & Accounts",
    singular: "User",
    group: "Authentication & Access",
    collectionName: "users",
    pk: "id",
    editable: true,
    creatable: false,
    searchable: ["name", "email", "role"],
    filters: {
      role: ["customer", "provider", "admin"],
      is_active: ["true", "false"],
    },
    fields: [
      { name: "id", label: "UID", type: "text", readOnly: true },
      { name: "name", label: "Full Name", type: "text", required: true },
      { name: "email", label: "Email", type: "email", required: true },
      { name: "role", label: "Role", type: "select", options: ["customer", "provider", "admin"], required: true },
      { name: "is_active", label: "Active", type: "boolean", default: true },
      { name: "created_at", label: "Created", type: "datetime", readOnly: true },
    ],
    bulk_actions: ["activate", "deactivate", "delete"],
  },
  boreholes: {
    label: "Boreholes",
    singular: "Borehole",
    group: "Hydrogeology & Spatial Data",
    collectionName: "boreholes",
    pk: "id",
    editable: true,
    creatable: true,
    searchable: ["site_code", "area_name"],
    filters: {
      is_successful: ["true", "false"],
      high_fluoride: ["true", "false"],
    },
    fields: [
      { name: "id", label: "ID", type: "text", readOnly: true },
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
    collectionName: "fault_lines",
    pk: "id",
    editable: true,
    creatable: true,
    searchable: ["name", "wkt_geometry"],
    filters: {},
    fields: [
      { name: "id", label: "ID", type: "text", readOnly: true },
      { name: "name", label: "Lineament Name", type: "text", required: true },
      { name: "wkt_geometry", label: "WKT LINESTRING", type: "text", required: true },
    ],
    bulk_actions: ["delete"],
  },
  providers: {
    label: "Drilling Providers",
    singular: "Provider",
    group: "Marketplace & Operations",
    collectionName: "provider_profiles",
    pk: "id",
    editable: true,
    creatable: false,
    searchable: ["business_name", "county", "contact_phone", "wra_licence_number"],
    filters: {
      verification_status: ["Pending", "Verified", "Rejected"],
      availability_status: ["Available", "Paused"],
    },
    fields: [
      { name: "id", label: "Provider ID", type: "text", readOnly: true },
      { name: "user_id", label: "User UID", type: "text", readOnly: true },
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
    collectionName: "quote_requests",
    pk: "id",
    editable: true,
    creatable: false,
    searchable: ["customer_name", "customer_email", "provider_name", "area_label"],
    filters: {
      status: ["New", "Contacted", "Site Visited", "Quoted", "Declined"],
      water_use: ["Domestic", "Irrigation", "Commercial"],
    },
    fields: [
      { name: "id", label: "Quote ID", type: "text", readOnly: true },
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
    collectionName: "borehole_evidence",
    pk: "id",
    editable: true,
    creatable: true,
    searchable: ["source_name", "source_reference", "source_document_title", "reviewer"],
    filters: {
      review_status: ["unreviewed", "source_supported", "independently_verified", "rejected"],
    },
    fields: [
      { name: "id", label: "ID", type: "text", readOnly: true },
      { name: "borehole_id", label: "Borehole ID", type: "text", required: true },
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
    collectionName: "platform_settings",
    pk: "key",
    editable: true,
    creatable: true,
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
    collectionName: "admin_audit_logs",
    pk: "id",
    editable: false,
    creatable: false,
    searchable: ["actor_email", "action", "entity_type", "entity_id"],
    filters: {
      action: ["CREATE", "UPDATE", "DELETE", "BULK"],
    },
    fields: [
      { name: "id", label: "ID", type: "text", readOnly: true },
      { name: "actor_email", label: "Actor", type: "text", readOnly: true },
      { name: "action", label: "Action", type: "text", readOnly: true },
      { name: "entity_type", label: "Model", type: "text", readOnly: true },
      { name: "entity_id", label: "Record ID", type: "text", readOnly: true },
      { name: "created_at", label: "Timestamp", type: "datetime", readOnly: true },
    ],
    bulk_actions: [],
  },
};

async function writeAdminAuditLog(actorUser, action, entityType, entityId, summary = "") {
  const actorUid = auth.currentUser?.uid || actorUser?.uid;
  const actorEmail = auth.currentUser?.email || actorUser?.email;
  if (!actorUid || !actorEmail) return;

  const logId = generateId("audit");
  const docData = {
    actor_user_id: sanitizeId(actorUid, "admin"),
    actor_email: clampString(actorEmail, 254, "admin@hydroai.local"),
    action,
    entity_type: clampString(entityType, 80, "unknown"),
    entity_id: clampString(String(entityId ?? ""), 128),
    created_at: serverTimestamp(),
  };
  if (summary) {
    docData.summary = clampString(summary, 1000);
  }
  try {
    await setDoc(doc(db, "admin_audit_logs", logId), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `admin_audit_logs/${logId}`);
  }
}

export async function fetchAdminOverviewFromFirestore() {
  const counts = {};
  const models = [];
  let recentActions = [];
  let settings = [];
  let isSeeded = false;

  for (const [key, meta] of Object.entries(ADMIN_MODEL_REGISTRY)) {
    try {
      const snap = await getDocs(query(collection(db, meta.collectionName), limit(100)));
      counts[key] = snap.size;
      models.push({
        name: key,
        label: meta.label,
        singular: meta.singular,
        group: meta.group,
        count: snap.size,
        editable: meta.editable,
        creatable: meta.creatable,
      });

      if (key === "audit_logs") {
        const logs = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          logs.push({
            id: docSnap.id,
            ...d,
            created_at: formatTs(d.created_at),
          });
        });
        logs.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        recentActions = logs.slice(0, 12);
      }

      if (key === "settings") {
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (docSnap.id === "seed_v1") isSeeded = true;
          settings.push({
            ...d,
            updated_at: formatTs(d.updated_at),
          });
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, meta.collectionName);
    }
  }

  return {
    storage_mode: "firestore",
    is_seeded: isSeeded,
    models,
    counts,
    recent_actions: recentActions,
    settings,
  };
}

export async function fetchAdminModelFromFirestore(modelName, searchTerm = "", activeFilters = {}) {
  const meta = ADMIN_MODEL_REGISTRY[modelName];
  if (!meta) throw new Error(`Unknown model '${modelName}'.`);

  let snap;
  try {
    snap = await getDocs(query(collection(db, meta.collectionName), limit(100)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, meta.collectionName);
  }

  let items = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    items.push({
      id: docSnap.id,
      ...data,
      created_at: formatTs(data.created_at),
      updated_at: formatTs(data.updated_at),
    });
  });

  const q = String(searchTerm || "").trim().toLowerCase();
  if (q) {
    items = items.filter((row) =>
      meta.searchable.some((col) => String(row[col] ?? "").toLowerCase().includes(q))
    );
  }

  const firstFilter = Object.entries(activeFilters || {}).find(([, v]) => v);
  if (firstFilter) {
    const [fKey, fVal] = firstFilter;
    if (["is_active", "is_successful", "high_fluoride"].includes(fKey)) {
      const expected = String(fVal).toLowerCase() === "true";
      items = items.filter((row) => Boolean(row[fKey]) === expected);
    } else {
      items = items.filter((row) => String(row[fKey]) === fVal);
    }
  }

  items.sort((a, b) =>
    String(b.created_at || b.updated_at || b[meta.pk] || "").localeCompare(
      String(a.created_at || a.updated_at || a[meta.pk] || "")
    )
  );

  return { model: modelName, meta, total: items.length, items };
}

function coerceBool(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return Boolean(val);
  return ["1", "true", "yes", "on"].includes(String(val).trim().toLowerCase());
}

export async function createAdminRecordInFirestore(modelName, values, actorUser) {
  const meta = ADMIN_MODEL_REGISTRY[modelName];
  if (!meta || !meta.creatable) {
    throw new Error(`Creating records in '${modelName}' is not supported.`);
  }

  let docId = generateId(modelName);
  let docData;

  if (modelName === "boreholes") {
    const lat = Math.min(90, Math.max(-90, Number(values.latitude)));
    const lng = Math.min(180, Math.max(-180, Number(values.longitude)));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error("Valid latitude and longitude are required.");
    }
    docData = {
      site_code: clampString(values.site_code, 80, "BH-NEW"),
      area_name: clampString(values.area_name, 150, "Kenya Site"),
      latitude: lat,
      longitude: lng,
      is_successful: values.is_successful === undefined ? true : coerceBool(values.is_successful),
      high_fluoride: values.high_fluoride === undefined ? false : coerceBool(values.high_fluoride),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (values.total_depth_m !== undefined && values.total_depth_m !== null && values.total_depth_m !== "") {
      docData.total_depth_m = Math.min(2000, Math.max(0, Number(values.total_depth_m)));
    }
    if (values.yield_m3_hr !== undefined && values.yield_m3_hr !== null && values.yield_m3_hr !== "") {
      docData.yield_m3_hr = Math.min(5000, Math.max(0, Number(values.yield_m3_hr)));
    }
  } else if (modelName === "fault_lines") {
    const wkt = clampString(values.wkt_geometry, 2000);
    if (wkt.length < 10) throw new Error("WKT LINESTRING must be at least 10 characters.");
    docData = {
      name: clampString(values.name, 150, "Lineament"),
      wkt_geometry: wkt,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
  } else if (modelName === "evidence") {
    const bhId = sanitizeId(values.borehole_id, "");
    if (!bhId) throw new Error("Valid borehole ID is required.");
    const srcType = SOURCE_TYPES.has(values.source_type) ? values.source_type : "wra_record";
    const revStatus = REVIEW_STATUSES.has(values.review_status) ? values.review_status : "unreviewed";
    docData = {
      borehole_id: bhId,
      source_type: srcType,
      source_name: clampString(values.source_name, 255, "WRA Record"),
      source_reference: clampString(values.source_reference, 255, "REF-001"),
      review_status: revStatus,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    };
    if (values.reported_total_depth_m !== undefined && values.reported_total_depth_m !== null && values.reported_total_depth_m !== "") {
      docData.reported_total_depth_m = Math.max(0, Number(values.reported_total_depth_m));
    }
    if (values.reported_yield_m3_hr !== undefined && values.reported_yield_m3_hr !== null && values.reported_yield_m3_hr !== "") {
      docData.reported_yield_m3_hr = Math.max(0, Number(values.reported_yield_m3_hr));
    }
    if (values.review_notes) {
      docData.review_notes = clampString(values.review_notes, 1000);
    }
    if (actorUser?.email) {
      docData.reviewer = clampString(actorUser.email, 254);
    }
  } else if (modelName === "settings") {
    const key = sanitizeId(values.key, "");
    if (!key) throw new Error("Setting key must contain only letters, numbers, underscores, or hyphens.");
    docId = key;
    docData = {
      key,
      value: clampString(values.value ?? "", 500),
      description: clampString(values.description ?? "", 500),
      updated_at: serverTimestamp(),
    };
  } else {
    throw new Error(`Unsupported model creation: ${modelName}`);
  }

  const path = `${meta.collectionName}/${docId}`;
  try {
    await setDoc(doc(db, meta.collectionName, docId), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  await writeAdminAuditLog(actorUser, "CREATE", modelName, docId, `Created ${modelName} ${docId}`);
  return { id: docId, ...docData };
}

export async function updateAdminRecordInFirestore(modelName, pkValue, values, actorUser) {
  const meta = ADMIN_MODEL_REGISTRY[modelName];
  if (!meta || !meta.editable) throw new Error(`Model '${modelName}' is read-only.`);
  const docId = String(pkValue);
  const path = `${meta.collectionName}/${docId}`;
  const patch = { updated_at: serverTimestamp() };

  if (modelName === "users") {
    if (values.name !== undefined) patch.name = clampString(values.name, 100, "HydroAI User");
    if (values.email !== undefined) patch.email = clampString(values.email, 254);
    if (["customer", "provider", "admin"].includes(values.role)) patch.role = values.role;
    if (values.is_active !== undefined) patch.is_active = coerceBool(values.is_active);
  } else if (modelName === "boreholes") {
    if (values.site_code !== undefined) patch.site_code = clampString(values.site_code, 80);
    if (values.area_name !== undefined) patch.area_name = clampString(values.area_name, 150);
    if (values.latitude !== undefined) patch.latitude = Math.min(90, Math.max(-90, Number(values.latitude)));
    if (values.longitude !== undefined) patch.longitude = Math.min(180, Math.max(-180, Number(values.longitude)));
    if (values.total_depth_m !== undefined && values.total_depth_m !== null && values.total_depth_m !== "") {
      patch.total_depth_m = Math.min(2000, Math.max(0, Number(values.total_depth_m)));
    }
    if (values.yield_m3_hr !== undefined && values.yield_m3_hr !== null && values.yield_m3_hr !== "") {
      patch.yield_m3_hr = Math.min(5000, Math.max(0, Number(values.yield_m3_hr)));
    }
    if (values.is_successful !== undefined) patch.is_successful = coerceBool(values.is_successful);
    if (values.high_fluoride !== undefined) patch.high_fluoride = coerceBool(values.high_fluoride);
  } else if (modelName === "fault_lines") {
    if (values.name !== undefined) patch.name = clampString(values.name, 150);
    if (values.wkt_geometry !== undefined) patch.wkt_geometry = clampString(values.wkt_geometry, 2000);
  } else if (modelName === "providers") {
    if (values.business_name !== undefined) patch.business_name = clampString(values.business_name, 200);
    if (values.contact_phone !== undefined) patch.contact_phone = clampString(values.contact_phone, 30);
    if (values.county !== undefined) patch.county = clampString(values.county, 100);
    if (values.rigs_and_equipment !== undefined) patch.rigs_and_equipment = clampString(values.rigs_and_equipment, 1000);
    if (values.wra_licence_number) patch.wra_licence_number = clampString(values.wra_licence_number, 100);
    if (values.nca_registration_number) patch.nca_registration_number = clampString(values.nca_registration_number, 100);
    if (VERIFICATION_STATUSES.has(values.verification_status)) patch.verification_status = values.verification_status;
    if (AVAILABILITY_STATUSES.has(values.availability_status)) patch.availability_status = values.availability_status;
  } else if (modelName === "quotes") {
    if (values.customer_name !== undefined) patch.customer_name = clampString(values.customer_name, 100);
    if (values.customer_email !== undefined) patch.customer_email = clampString(values.customer_email, 254);
    if (values.provider_name !== undefined) patch.provider_name = clampString(values.provider_name, 200);
    if (values.area_label !== undefined) patch.area_label = clampString(values.area_label, 250);
    if (values.target_depth_m !== undefined) patch.target_depth_m = Math.max(1, Number(values.target_depth_m));
    if (WATER_USES.has(values.water_use)) patch.water_use = values.water_use;
    if (values.estimated_drilling_kes !== undefined) patch.estimated_drilling_kes = Math.max(0, Number(values.estimated_drilling_kes));
    if (values.quoted_total_kes !== undefined && values.quoted_total_kes !== null && values.quoted_total_kes !== "") {
      patch.quoted_total_kes = Math.max(0, Number(values.quoted_total_kes));
    }
    if (QUOTE_STATUSES.has(values.status)) patch.status = values.status;
    if (values.driller_notes) patch.driller_notes = clampString(values.driller_notes, 1000);
  } else if (modelName === "evidence") {
    if (SOURCE_TYPES.has(values.source_type)) patch.source_type = values.source_type;
    if (values.source_name !== undefined) patch.source_name = clampString(values.source_name, 255);
    if (values.source_reference !== undefined) patch.source_reference = clampString(values.source_reference, 255);
    if (values.reported_total_depth_m !== undefined && values.reported_total_depth_m !== null && values.reported_total_depth_m !== "") {
      patch.reported_total_depth_m = Math.max(0, Number(values.reported_total_depth_m));
    }
    if (values.reported_yield_m3_hr !== undefined && values.reported_yield_m3_hr !== null && values.reported_yield_m3_hr !== "") {
      patch.reported_yield_m3_hr = Math.max(0, Number(values.reported_yield_m3_hr));
    }
    if (REVIEW_STATUSES.has(values.review_status)) patch.review_status = values.review_status;
    if (values.review_notes) patch.review_notes = clampString(values.review_notes, 1000);
    if (actorUser?.email) patch.reviewer = clampString(actorUser.email, 254);
  } else if (modelName === "settings") {
    patch.value = clampString(values.value ?? "", 500);
    patch.description = clampString(values.description ?? "", 500);
  }

  try {
    await updateDoc(doc(db, meta.collectionName, docId), patch);
    if (modelName === "users" && patch.role) {
      if (patch.role === "admin") {
        await setDoc(doc(db, "admins", docId), {
          uid: docId,
          email: clampString(values.email || "admin@hydroai.local", 254),
          created_at: serverTimestamp(),
        });
      } else {
        await deleteDoc(doc(db, "admins", docId)).catch(() => {});
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  await writeAdminAuditLog(actorUser, "UPDATE", modelName, docId, `Updated ${modelName} ${docId}`);
}

export async function deleteAdminRecordInFirestore(modelName, pkValue, actorUser) {
  const meta = ADMIN_MODEL_REGISTRY[modelName];
  if (!meta || !meta.editable) throw new Error(`Model '${modelName}' cannot be deleted.`);
  const docId = String(pkValue);
  if (modelName === "users" && docId === actorUser?.uid) {
    throw new Error("You cannot delete your own active admin account.");
  }
  const path = `${meta.collectionName}/${docId}`;
  try {
    await deleteDoc(doc(db, meta.collectionName, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
  await writeAdminAuditLog(actorUser, "DELETE", modelName, docId, `Deleted ${modelName} ${docId}`);
}

export async function runAdminBulkActionInFirestore(modelName, action, ids, actorUser) {
  const meta = ADMIN_MODEL_REGISTRY[modelName];
  if (!meta || !meta.editable) throw new Error(`Bulk action not supported for '${modelName}'.`);

  const targetIds = (Array.isArray(ids) ? ids.map(String) : []).filter(
    (id) => !(modelName === "users" && (action === "deactivate" || action === "delete") && id === actorUser?.uid)
  );
  if (!targetIds.length) return 0;

  let updated = 0;
  for (const id of targetIds) {
    const ref = doc(db, meta.collectionName, id);
    try {
      if (action === "delete") {
        await deleteDoc(ref);
        updated += 1;
      } else if (modelName === "users" && (action === "activate" || action === "deactivate")) {
        await updateDoc(ref, { is_active: action === "activate", updated_at: serverTimestamp() });
        updated += 1;
      } else if (modelName === "boreholes" && (action === "mark_successful" || action === "mark_dry")) {
        await updateDoc(ref, { is_successful: action === "mark_successful", updated_at: serverTimestamp() });
        updated += 1;
      } else if (modelName === "providers" && (action === "verify" || action === "reject")) {
        await updateDoc(ref, {
          verification_status: action === "verify" ? "Verified" : "Rejected",
          updated_at: serverTimestamp(),
        });
        updated += 1;
      } else if (modelName === "evidence" && (action === "verify" || action === "reject")) {
        await updateDoc(ref, {
          review_status: action === "verify" ? "independently_verified" : "rejected",
          reviewer: clampString(actorUser?.email || "admin@hydroai.local", 254),
          updated_at: serverTimestamp(),
        });
        updated += 1;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${meta.collectionName}/${id}`);
    }
  }

  await writeAdminAuditLog(
    actorUser,
    "BULK",
    modelName,
    targetIds.slice(0, 5).join(","),
    `Bulk ${action} on ${updated} record(s)`
  );
  return updated;
}

export async function seedSampleHydrogeologyInFirestore(actorUser) {
  const sentinelRef = doc(db, "platform_settings", "seed_v1");
  try {
    const existingSeed = await getDoc(sentinelRef);
    if (existingSeed.exists()) {
      return { seeded: false, message: "Sample dataset already initialized." };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, "platform_settings/seed_v1");
  }

  const batch = writeBatch(db);

  // 3 sample boreholes (IDs 1, 3, 5 matching EvidenceDashboard lookup)
  batch.set(doc(db, "boreholes", "1"), {
    site_code: "NRB-01",
    area_name: "Nairobi CBD / Upper Hill",
    latitude: -1.292,
    longitude: 36.817,
    total_depth_m: 195,
    yield_m3_hr: 4.5,
    is_successful: true,
    high_fluoride: false,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });
  batch.set(doc(db, "boreholes", "3"), {
    site_code: "NRB-03",
    area_name: "Karen / Langata",
    latitude: -1.32,
    longitude: 36.71,
    total_depth_m: 145,
    yield_m3_hr: 5.2,
    is_successful: true,
    high_fluoride: true,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });
  batch.set(doc(db, "boreholes", "5"), {
    site_code: "KJD-02",
    area_name: "Kajiado Dry Corridor",
    latitude: -1.852,
    longitude: 36.782,
    total_depth_m: 275,
    yield_m3_hr: 0.3,
    is_successful: false,
    high_fluoride: true,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  // 1 sample fault line
  batch.set(doc(db, "fault_lines", "fault-1"), {
    name: "Ngong-Rift Lineament",
    wkt_geometry: "LINESTRING(36.65 -1.38, 36.88 -1.18)",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  // 3 evidence records linked to boreholes 1, 3, 5 (existsAfter passes in same batch)
  batch.set(doc(db, "borehole_evidence", "ev-1"), {
    borehole_id: "1",
    source_type: "wra_record",
    source_name: "Water Resources Authority (WRA)",
    source_reference: "WRA-NRB-2024-019",
    source_document_title: "Upper Hill Completion Log",
    reported_outcome: true,
    reported_total_depth_m: 195,
    reported_yield_m3_hr: 4.5,
    review_status: "independently_verified",
    reviewer: clampString(actorUser?.email || BOOTSTRAP_ADMIN_EMAIL, 254),
    review_notes: "Verified against WRA borehole registry.",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });
  batch.set(doc(db, "borehole_evidence", "ev-2"), {
    borehole_id: "3",
    source_type: "pumping_test",
    source_name: "Karen Aquifer Consortium",
    source_reference: "PT-KRN-882",
    source_document_title: "24-Hour Constant Discharge Test",
    reported_outcome: true,
    reported_total_depth_m: 145,
    reported_yield_m3_hr: 5.2,
    review_status: "source_supported",
    review_notes: "Awaiting final fluoride lab cross-check.",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });
  batch.set(doc(db, "borehole_evidence", "ev-3"), {
    borehole_id: "5",
    source_type: "hydrogeological_survey",
    source_name: "Kajiado County Water Dept",
    source_reference: "KJD-SUR-041",
    source_document_title: "Dry Corridor Geophysical Report",
    reported_outcome: false,
    reported_total_depth_m: 275,
    reported_yield_m3_hr: 0.3,
    review_status: "unreviewed",
    review_notes: "Uploaded for admin QA review.",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  // 2 platform settings (announcement + seed sentinel)
  batch.set(doc(db, "platform_settings", "platform_announcement"), {
    key: "platform_announcement",
    value: "HydroAI v2.5 — Satellite & Subsurface AI Active",
    description: "Banner message shown across the platform",
    updated_at: serverTimestamp(),
  });
  batch.set(sentinelRef, {
    key: "seed_v1",
    value: "true",
    description: "One-time sample hydrogeology seed marker",
    updated_at: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "seed_batch");
  }

  await writeAdminAuditLog(actorUser, "CREATE", "seed_v1", "seed_v1", "Initialized 9 sample hydrogeology records");
  return { seeded: true, message: "Initialized sample boreholes, fault line, evidence, and settings." };
}
