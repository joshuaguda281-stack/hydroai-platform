export function getApiBaseUrl() {
  const envAuthUrl = (import.meta.env.VITE_AUTH_API_URL || "").trim();
  if (envAuthUrl && !envAuthUrl.includes("localhost:8000") && !envAuthUrl.includes("127.0.0.1:8000")) {
    return envAuthUrl.replace(/\/$/, "");
  }
  const envApiUrl = (import.meta.env.VITE_API_URL || "").trim();
  if (envApiUrl && !envApiUrl.includes("localhost:8000") && !envApiUrl.includes("127.0.0.1:8000")) {
    try {
      return new URL(envApiUrl).origin;
    } catch {
      // Ignore malformed URL and fall back to same-origin
    }
  }
  if (typeof window !== "undefined") {
    if (window.location.port === "5173") {
      return `${window.location.protocol}//${window.location.hostname}:3000`;
    }
    return window.location.origin;
  }
  return "";
}

export function getAnalyzeApiUrl() {
  const envApiUrl = (import.meta.env.VITE_API_URL || "").trim();
  if (envApiUrl && !envApiUrl.includes("localhost:8000") && !envApiUrl.includes("127.0.0.1:8000")) {
    return envApiUrl;
  }
  const base = getApiBaseUrl();
  return base ? `${base}/analyze-site` : "/analyze-site";
}

export function getSpatialLayersUrl() {
  const base = getApiBaseUrl();
  return base ? `${base}/spatial-layers` : "/spatial-layers";
}

export function getGeolocateIpUrl() {
  const base = getApiBaseUrl();
  return base ? `${base}/geolocate-ip` : "/geolocate-ip";
}
