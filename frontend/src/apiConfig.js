export function getApiBaseUrl() {
  if (import.meta.env.VITE_AUTH_API_URL) {
    return import.meta.env.VITE_AUTH_API_URL.replace(/\/$/, "");
  }
  if (import.meta.env.VITE_API_URL) {
    return new URL(import.meta.env.VITE_API_URL).origin;
  }
  if (typeof window !== "undefined") {
    if (window.location.port === "5173") {
      return `${window.location.protocol}//${window.location.hostname}:8000`;
    }
    return window.location.origin;
  }
  return "http://localhost:8000";
}

export function getAnalyzeApiUrl() {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  return `${getApiBaseUrl()}/analyze-site`;
}
