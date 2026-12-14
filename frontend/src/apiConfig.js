export function getApiBaseUrl() {
  const envAuthUrl = (import.meta.env.VITE_AUTH_API_URL || "").trim();
  if (envAuthUrl) {
    return envAuthUrl.replace(/\/$/, "");
  }
  const envApiUrl = (import.meta.env.VITE_API_URL || "").trim();
  if (envApiUrl) {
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
  if (envApiUrl) {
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
