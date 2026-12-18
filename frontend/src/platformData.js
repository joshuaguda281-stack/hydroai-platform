// Platform data & account layer.
// All persistence and authentication now flows through the HydroAI Django
// backend (Postgres-backed). This module keeps the export names the React
// components already use, so swapping Firestore for the platform API needed
// no component-side data-call changes.

import { getApiBaseUrl } from "./apiConfig.js";

export const BOOTSTRAP_ADMIN_EMAIL = "joshuaguda281@gmail.com";

function apiBase() {
  return getApiBaseUrl();
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${apiBase()}${path}`, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const detail =
      payload?.detail ||
      payload?.message ||
      (res.status === 401
        ? "Authentication required."
        : `Request failed (${res.status}).`);
    const err = new Error(String(detail));
    err.status = res.status;
    throw err;
  }
  return payload;
}

function normalizeProfile(user) {
  if (!user) return null;
  const id = String(user.id ?? user.uid ?? "");
  return {
    id,
    uid: id,
    name: user.name || "HydroAI User",
    email: user.email || "",
    role: user.role || "customer",
    is_active: user.is_active !== false,
    created_at: user.created_at || "",
    updated_at: user.updated_at || "",
  };
}

// --- Session / account ------------------------------------------------------

export async function fetchSessionUserProfile() {
  const data = await apiFetch("/auth/session");
  return normalizeProfile(data?.user);
}

export async function signOutAccount() {
  await apiFetch("/auth/signout", { method: "POST" });
}

// --- Email/password accounts ------------------------------------------------

export async function signUpWithEmailAccount({ name, email, password, role = "customer" }) {
  const data = await apiFetch("/auth/signup", {
    method: "POST",
    body: JSON.stringify({ name, email, password, role }),
  });
  return normalizeProfile(data?.user);
}

export async function signInWithEmailPassword(email, password) {
  const data = await apiFetch("/auth/signin", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  return normalizeProfile(data?.user);
}

// --- Google sign-in (Google Identity Services + backend session cookie) -----

let gsiScriptPromise = null;

function loadGsiScript() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google sign-in is unavailable in this environment."));
  }
  if (window.google?.accounts?.id) return Promise.resolve();
  gsiScriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Could not load the Google sign-in script."));
    document.head.appendChild(script);
  });
  return gsiScriptPromise;
}

function requestGoogleCredential(clientId) {
  return new Promise((resolve, reject) => {
    loadGsiScript()
      .then(() => {
        const overlay = document.createElement("div");
        overlay.setAttribute("role", "presentation");
        Object.assign(overlay.style, {
          position: "fixed",
          inset: "0",
          background: "rgba(15, 23, 42, 0.6)",
          zIndex: "9999",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        });

        const panel = document.createElement("div");
        Object.assign(panel.style, {
          background: "#ffffff",
          borderRadius: "16px",
          padding: "28px 26px",
          width: "min(340px, calc(100vw - 48px))",
          textAlign: "center",
          fontFamily: "inherit",
          boxShadow: "0 24px 60px rgba(15, 23, 42, 0.25)",
        });

        const title = document.createElement("h3");
        title.textContent = "Sign in with Google";
        Object.assign(title.style, { margin: "0 0 6px", fontSize: "17px" });

        const note = document.createElement("p");
        note.textContent = "Choose the Google account you want to use with HydroAI.";
        Object.assign(note.style, {
          margin: "0 0 18px",
          fontSize: "13px",
          color: "#475569",
        });

        const buttonHost = document.createElement("div");
        buttonHost.style.display = "flex";
        buttonHost.style.justifyContent = "center";

        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = "Cancel";
        Object.assign(cancel.style, {
          marginTop: "18px",
          border: "1px solid #cbd5e1",
          background: "transparent",
          borderRadius: "10px",
          padding: "8px 18px",
          fontSize: "13px",
          cursor: "pointer",
        });

        panel.append(title, note, buttonHost, cancel);
        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        const cleanup = () => overlay.remove();
        cancel.addEventListener("click", () => {
          cleanup();
          reject(new Error("Google sign-in was cancelled."));
        });

        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            cleanup();
            if (response?.credential) {
              resolve(response.credential);
            } else {
              reject(new Error("Google sign-in did not return a credential."));
            }
          },
          auto_select: false,
          cancel_on_tap_outside: false,
          use_fedcm_for_prompt: false,
          use_fedcm_for_button: false,
        });
        window.google.accounts.id.renderButton(buttonHost, {
          theme: "outline",
          size: "large",
          width: 280,
          text: "continue_with",
        });
        let isTopWindow = false;
        try {
          isTopWindow = window.self === window.top;
        } catch {
          isTopWindow = false;
        }
        if (isTopWindow) {
          window.google.accounts.id.prompt();
        }
      })
      .catch(reject);
  });
}

export async function signInWithGoogleRole(preferredRole = "customer") {
  let clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
  if (!clientId) {
    try {
      const config = await apiFetch("/auth/google/config");
      clientId = String(config?.client_id || "").trim();
    } catch {
      clientId = "";
    }
  }
  if (!clientId) {
    throw new Error(
      "Google sign-in is not configured. Set HYDROAI_GOOGLE_CLIENT_ID on the server and register this site's origin as an authorized JavaScript origin for that OAuth client."
    );
  }
  const credential = await requestGoogleCredential(clientId);
  const data = await apiFetch("/auth/google", {
    method: "POST",
    body: JSON.stringify({ credential, role: preferredRole }),
  });
  return normalizeProfile(data?.user);
}

// --- Public settings --------------------------------------------------------

export async function fetchPublicSettingsFromFirestore() {
  return (await apiFetch("/public-settings")) || {};
}

// --- Provider profiles ------------------------------------------------------

export async function fetchPublicDrillingProviders() {
  const data = await apiFetch("/providers");
  return Array.isArray(data?.providers) ? data.providers : [];
}

export async function fetchMyProviderProfile() {
  try {
    const data = await apiFetch("/providers/me");
    return data?.profile || null;
  } catch (err) {
    if (err.status === 403) return null;
    throw err;
  }
}

export async function createMyProviderProfile(_uid, payload) {
  const data = await apiFetch("/providers/profile", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data?.profile || null;
}

// --- Quote requests ---------------------------------------------------------

export async function fetchUserQuotesFromFirestore() {
  const items = await apiFetch("/quotes");
  return Array.isArray(items) ? items : [];
}

export async function createQuoteRequestInFirestore(_user, payload) {
  return apiFetch("/quotes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateQuoteStatusInFirestore(quoteId, nextStatus, extra = {}) {
  return apiFetch(`/quotes/${encodeURIComponent(quoteId)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status: nextStatus, ...extra }),
  });
}

export async function submitDrillingFieldLog(quoteId, payload) {
  return apiFetch(`/quotes/${encodeURIComponent(quoteId)}/field-logs`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// --- Evidence registry -------------------------------------------------------

export async function fetchEvidenceSummaryFromFirestore() {
  const data = await apiFetch("/api/evidence/summary");
  return data?.evidence_registry || {};
}

export async function fetchBoreholeEvidenceFromFirestore(boreholeId) {
  const cleanId = String(boreholeId ?? "").trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) return [];
  try {
    const data = await apiFetch(`/api/boreholes/${encodeURIComponent(cleanId)}/evidence`);
    return Array.isArray(data?.evidence) ? data.evidence : [];
  } catch (err) {
    if (err.status === 404) return [];
    throw err;
  }
}

export async function fetchEvidenceRegistryCatalogFromFirestore() {
  const data = await apiFetch("/api/evidence/registry");
  return {
    evidence: Array.isArray(data?.evidence) ? data.evidence : [],
    boreholes: Array.isArray(data?.boreholes) ? data.boreholes : [],
  };
}

// --- Admin portal -----------------------------------------------------------

export async function fetchAdminOverviewFromFirestore() {
  return apiFetch("/admin-api/overview");
}

export async function fetchAdminModelFromFirestore(modelName, searchTerm = "", activeFilters = {}) {
  const params = new URLSearchParams();
  const search = String(searchTerm || "").trim();
  if (search) params.set("search", search);
  const firstFilter = Object.entries(activeFilters || {}).find(([, v]) => v);
  if (firstFilter) {
    params.set("filter_key", String(firstFilter[0]));
    params.set("filter_val", String(firstFilter[1]));
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return apiFetch(`/admin-api/models/${encodeURIComponent(modelName)}${suffix}`);
}

export async function createAdminRecordInFirestore(modelName, values) {
  const data = await apiFetch(`/admin-api/models/${encodeURIComponent(modelName)}`, {
    method: "POST",
    body: JSON.stringify({ data: values }),
  });
  return data?.item;
}

export async function updateAdminRecordInFirestore(modelName, pkValue, values) {
  const data = await apiFetch(
    `/admin-api/models/${encodeURIComponent(modelName)}/${encodeURIComponent(pkValue)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ data: values }),
    }
  );
  return data?.item;
}

export async function deleteAdminRecordInFirestore(modelName, pkValue) {
  await apiFetch(
    `/admin-api/models/${encodeURIComponent(modelName)}/${encodeURIComponent(pkValue)}`,
    { method: "DELETE" }
  );
  return true;
}

export async function runAdminBulkActionInFirestore(modelName, action, ids) {
  const data = await apiFetch(`/admin-api/models/${encodeURIComponent(modelName)}/bulk`, {
    method: "POST",
    body: JSON.stringify({
      action,
      ids: (Array.isArray(ids) ? ids : []).map((id) => String(id)),
    }),
  });
  return Number(data?.updated || 0);
}

export async function seedSampleHydrogeologyInFirestore() {
  return apiFetch("/admin-api/seed-evidence", { method: "POST" });
}
